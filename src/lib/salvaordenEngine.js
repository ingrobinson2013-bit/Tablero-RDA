// ============================================================
// NODIA OPS™ — SalvaOrden IA Engine (Clean Domain Layer)
// 1. Hierarchical Empirical Bayes (Beta-Binomial Shrinkage + LOO Brier Score)
// 2. Neuro-Symbolic Prepay Optimizer (1-freight return rule + argmax E[pi])
// 3. Contextual Bandit (Thompson Sampling via Marsaglia-Tsang Gamma)
// 4. Closed-Loop Attribution (Meta Ads API <-> Real Dropi Deliveries)
// 5. Operational Live Triage (Novedad / Oficina / Reparto / CAS / Bodega)
// ============================================================

const normTxt = (s) =>
  String(s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export function wilsonInterval(k, n, z = 1.96) {
  if (!n || n <= 0) return { low: 0, high: 1 };
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
  };
}

function classifyOutcome(rawStatus) {
  const s = normTxt(rawStatus);
  if (s === 'ENTREGADO' || s.includes('ENTREGADO')) return 'DELIVERED';
  if (
    s.includes('DEVOLUCION') ||
    s.includes('DEVUELT') ||
    s === 'CANCELADO' ||
    s.includes('ANULAD') ||
    s.includes('RECHAZAD')
  ) {
    return 'FAILED';
  }
  return 'ACTIVE';
}

function getField(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
  }
  return '';
}

function parseNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const cleaned = String(v || '')
    .replace(/[^0-9.,-]/g, '')
    .replace(/\.(?=\d{3})/g, '')
    .replace(/,/g, '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

// 1. Hierarchical Empirical Bayes (Beta-Binomial Shrinkage + LOO Brier Calibration)
export function trainHierarchicalBayes(rawRows = []) {
  const priorAlpha = 7; // Colombia COD benchmark 70% (Beta(7, 3))
  const priorBeta = 3;
  const mCarrier = 6;
  const mCity = 5;

  const finalized = [];
  const carrierAgg = {};
  const routeAgg = {};
  let totalOrders = 0;
  let activeOrders = 0;
  let deliveredCount = 0;
  let failedCount = 0;
  let deliveredRevenue = 0;
  let totalGross = 0;

  for (const row of rawRows || []) {
    totalOrders++;
    const status = String(getField(row, ['estatus', 'status']) || '');
    const outcome = classifyOutcome(status);
    const total = parseNum(getField(row, ['total de la orden', 'total_orden', 'total']));
    const flete = parseNum(getField(row, ['precio flete', 'precio_flete']));
    const carrier = normTxt(getField(row, ['transportadora', 'shipping_company']) || 'SIN COURIER');
    const city = normTxt(getField(row, ['ciudad destino', 'ciudad_destino', 'city']) || 'SIN CIUDAD');

    if (outcome === 'ACTIVE') {
      activeOrders++;
      totalGross += total;
      continue;
    }

    const y = outcome === 'DELIVERED' ? 1 : 0;
    if (y === 1) {
      deliveredCount++;
      deliveredRevenue += total;
    } else {
      failedCount++;
    }
    totalGross += total;

    finalized.push({ y, carrier, city, total, flete });

    if (!carrierAgg[carrier]) {
      carrierAgg[carrier] = { carrier, n: 0, k: 0, freightSum: 0, freightN: 0 };
    }
    carrierAgg[carrier].n++;
    carrierAgg[carrier].k += y;
    if (flete > 0) {
      carrierAgg[carrier].freightSum += flete;
      carrierAgg[carrier].freightN++;
    }

    const rKey = `${city}||${carrier}`;
    if (!routeAgg[rKey]) {
      routeAgg[rKey] = { city, carrier, n: 0, k: 0, freightSum: 0, freightN: 0 };
    }
    routeAgg[rKey].n++;
    routeAgg[rKey].k += y;
    if (flete > 0) {
      routeAgg[rKey].freightSum += flete;
      routeAgg[rKey].freightN++;
    }
  }

  const nFin = finalized.length;
  const rawGlobalRate = nFin > 0 ? deliveredCount / nFin : 0.7;
  const postAlpha = priorAlpha + deliveredCount;
  const postBeta = priorBeta + failedCount;
  const bayesGlobalRate = postAlpha / (postAlpha + postBeta);
  const globalWilson = wilsonInterval(deliveredCount, nFin);

  // Carrier posterior rates (shrunk towards global Bayes posterior)
  const carrierPosteriorMap = {};
  const carrierStats = Object.values(carrierAgg)
    .map((c) => {
      const alphaC = mCarrier * bayesGlobalRate + c.k;
      const betaC = mCarrier * (1 - bayesGlobalRate) + (c.n - c.k);
      const bayesRate = alphaC / (alphaC + betaC);
      carrierPosteriorMap[c.carrier] = bayesRate;
      const w = wilsonInterval(c.k, c.n);
      return {
        carrier: c.carrier,
        n: c.n,
        delivered: c.k,
        failed: c.n - c.k,
        rawRate: c.n > 0 ? c.k / c.n : 0,
        bayesRate,
        pDev: 1 - bayesRate,
        avgFreight: c.freightN > 0 ? c.freightSum / c.freightN : 0,
        wilsonLow: w.low,
        wilsonHigh: w.high,
      };
    })
    .sort((a, b) => b.n - a.n);

  // Route (City x Carrier) hierarchical posterior rates
  const routeStats = Object.values(routeAgg)
    .map((r) => {
      const parentRate = carrierPosteriorMap[r.carrier] ?? bayesGlobalRate;
      const alphaR = mCity * parentRate + r.k;
      const betaR = mCity * (1 - parentRate) + (r.n - r.k);
      const bayesRate = alphaR / (alphaR + betaR);
      const pDev = 1 - bayesRate;
      const w = wilsonInterval(r.k, r.n);
      let riskBand = 'BAJO';
      if (pDev >= 0.35) riskBand = 'ALTO';
      else if (pDev >= 0.22) riskBand = 'MEDIO';
      return {
        city: r.city,
        carrier: r.carrier,
        n: r.n,
        delivered: r.k,
        failed: r.n - r.k,
        rawRate: r.n > 0 ? r.k / r.n : 0,
        bayesRate,
        pDev,
        riskBand,
        avgFreight: r.freightN > 0 ? r.freightSum / r.freightN : 0,
        wilsonLow: w.low,
        wilsonHigh: w.high,
      };
    })
    .sort((a, b) => b.pDev - a.pDev || b.n - a.n);

  // Leave-One-Out Brier Score (scientific calibration check)
  let brierModel = 0;
  let brierNaive = 0;
  if (nFin >= 2) {
    for (const obs of finalized) {
      const gRateLoo = (priorAlpha + (deliveredCount - obs.y)) / (priorAlpha + priorBeta + (nFin - 1));
      const cObj = carrierAgg[obs.carrier];
      const cRateLoo = (mCarrier * gRateLoo + (cObj.k - obs.y)) / (mCarrier + (cObj.n - 1));
      const rObj = routeAgg[`${obs.city}||${obs.carrier}`];
      const rRateLoo = (mCity * cRateLoo + (rObj.k - obs.y)) / (mCity + (rObj.n - 1));
      brierModel += (obs.y - rRateLoo) ** 2;
      brierNaive += (obs.y - gRateLoo) ** 2;
    }
    brierModel /= nFin;
    brierNaive /= nFin;
  }

  return {
    totalOrders,
    activeOrders,
    finalizedOrders: nFin,
    deliveredCount,
    failedCount,
    deliveredRevenue,
    totalGross,
    rawGlobalRate,
    bayesGlobalRate,
    posteriorParams: { alpha: postAlpha, beta: postBeta },
    globalWilson,
    brierScoreModel: brierModel,
    brierScoreBaseline: brierNaive,
    carrierStats,
    routeStats,
  };
}

// Lookup calibrated P_dev for any (city, carrier)
export function predictRouteRisk(model, city, carrier = 'ENVIA') {
  if (!model) return { pDev: 0.25, bayesRate: 0.75, source: 'Prior Colombia', sampleN: 0 };
  const cNorm = normTxt(city);
  const kNorm = normTxt(carrier);
  const exact = model.routeStats.find((r) => r.city === cNorm && r.carrier === kNorm);
  if (exact) {
    return {
      pDev: exact.pDev,
      bayesRate: exact.bayesRate,
      source: `Bayes Ruta (${exact.city} · ${exact.carrier}, n=${exact.n})`,
      sampleN: exact.n,
      riskBand: exact.riskBand,
    };
  }
  const byCity = model.routeStats.find((r) => r.city === cNorm);
  if (byCity) {
    return {
      pDev: byCity.pDev,
      bayesRate: byCity.bayesRate,
      source: `Bayes Ciudad (${byCity.city}, n=${byCity.n})`,
      sampleN: byCity.n,
      riskBand: byCity.riskBand,
    };
  }
  const byCarrier = model.carrierStats.find((c) => c.carrier === kNorm);
  if (byCarrier) {
    return {
      pDev: byCarrier.pDev,
      bayesRate: byCarrier.bayesRate,
      source: `Bayes Courier (${byCarrier.carrier}, n=${byCarrier.n})`,
      sampleN: byCarrier.n,
      riskBand: byCarrier.pDev >= 0.35 ? 'ALTO' : byCarrier.pDev >= 0.22 ? 'MEDIO' : 'BAJO',
    };
  }
  const pDev = 1 - model.bayesGlobalRate;
  return {
    pDev,
    bayesRate: model.bayesGlobalRate,
    source: `Posterior Global Beta(${model.posteriorParams.alpha},${model.posteriorParams.beta})`,
    sampleN: model.finalizedOrders,
    riskBand: pDev >= 0.35 ? 'ALTO' : pDev >= 0.22 ? 'MEDIO' : 'BAJO',
  };
}

// 2. Neuro-Symbolic Prepay Optimizer (1-freight return rule + argmax E[pi])
export function computePrepayDecision({
  price = 69900,
  cost = 17000,
  fCod = 17755.5,
  fPre = 14610,
  fDev = null,
  pDev = 0.30,
  sharePct = 0.50,
  carrier = 'ENVIA',
  city = 'COLOMBIA',
}) {
  const effectiveFDev = fDev != null && fDev > 0 ? fDev : fCod;
  const saveRecaudo = Math.max(0, fCod - fPre);
  const avoidedReturn = pDev * effectiveFDev;
  const dMax = saveRecaudo + avoidedReturn;
  const rawOffer = dMax * sharePct;
  const offer = Math.min(Math.round(price * 0.30), Math.max(2000, Math.round(rawOffer / 500) * 500));
  const finalPrice = Math.max(10000, price - offer);

  const epiCod = (1 - pDev) * (price - cost - fCod) - pDev * effectiveFDev;
  const epiPre = 0.97 * (finalPrice - cost - fPre) - 0.03 * fPre;
  const epiAbono = 0.90 * (price - cost - fCod);
  const epiReject = 0;

  const actions = [
    { id: 'cod', label: 'COD Directo', epi: epiCod, desc: 'Envío contra entrega normal' },
    { id: 'prepay', label: 'Pago Anticipado (SIN RECAUDO)', epi: epiPre, desc: `Bono −$${Math.round(offer).toLocaleString('es-CO')} → paga $${Math.round(finalPrice).toLocaleString('es-CO')}` },
    { id: 'abono', label: 'Abono 1 Flete', epi: epiAbono, desc: `Cliente abona $${Math.round(fCod).toLocaleString('es-CO')} antes de despachar` },
    { id: 'reject', label: 'Rechazar Pedido', epi: epiReject, desc: 'No despachar (ganancia $0)' },
  ].sort((a, b) => b.epi - a.epi);

  const waMessage =
    `Hola [NOMBRE] 🐾 ¡Gracias por tu pedido en *AVIPET BioLab®*! ` +
    `Ya reservamos tu unidad para despachar hoy con *${carrier}* hacia *${city}*. ` +
    `Si prefieres pago anticipado (Nequi/Bancolombia), la transportadora nos baja la comisión de recaudo y te regalamos ese ahorro:\n` +
    `• Contra entrega: $${Math.round(price).toLocaleString('es-CO')} COP\n` +
    `• Bono pago anticipado: −$${Math.round(offer).toLocaleString('es-CO')} COP\n` +
    `• *Total con despacho prioritario: $${Math.round(finalPrice).toLocaleString('es-CO')} COP*\n` +
    `¿Te envío los datos de pago o lo dejamos contra entrega?`;

  return {
    saveRecaudo,
    avoidedReturn,
    dMax,
    offer,
    finalPrice,
    bestAction: actions[0],
    actions,
    deltaPreVsCod: epiPre - epiCod,
    waMessage,
  };
}

// 3. Contextual Bandit (Thompson Sampling via Marsaglia-Tsang Gamma sampler)
function randNormal() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function sampleGamma(shape) {
  if (shape < 1) {
    return sampleGamma(shape + 1) * Math.pow(Math.random(), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  while (true) {
    const x = randNormal();
    const v = Math.pow(1 + c * x, 3);
    if (v <= 0) continue;
    const u = Math.random();
    if (u < 1 - 0.0331 * Math.pow(x, 4)) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function sampleBeta(alpha, beta) {
  const x = sampleGamma(Math.max(0.1, alpha));
  const y = sampleGamma(Math.max(0.1, beta));
  return x / (x + y);
}

export const DEFAULT_BANDIT_ARMS = [
  { id: 'cod_only', label: 'Brazo A · COD Directo (0%)', sharePct: 0.0, alpha: 8, beta: 4, trials: 0, wins: 0 },
  { id: 'bono_40', label: 'Brazo B · Bono 40% D_max', sharePct: 0.40, alpha: 3, beta: 7, trials: 0, wins: 0 },
  { id: 'bono_50', label: 'Brazo C · Bono 50% D_max', sharePct: 0.50, alpha: 4, beta: 6, trials: 0, wins: 0 },
  { id: 'bono_70', label: 'Brazo D · Bono 70% D_max', sharePct: 0.70, alpha: 5, beta: 5, trials: 0, wins: 0 },
];

export function evaluateThompsonBandit(arms = DEFAULT_BANDIT_ARMS, ctx = {}) {
  const { price = 69900, cost = 17000, fCod = 17755.5, fPre = 14610, pDev = 0.30 } = ctx;
  const dMax = Math.max(0, fCod - fPre) + pDev * fCod;
  const epiCod = (1 - pDev) * (price - cost - fCod) - pDev * fCod;

  const winCounts = {};
  arms.forEach((a) => {
    winCounts[a.id] = 0;
  });

  const draws = 400;
  for (let i = 0; i < draws; i++) {
    let bestId = arms[0].id;
    let bestVal = -Infinity;
    for (const a of arms) {
      const conv = sampleBeta(a.alpha, a.beta);
      let expectedReward;
      if (a.sharePct === 0) {
        expectedReward = conv * (price - cost - fCod) - (1 - conv) * fCod;
      } else {
        const disc = Math.min(Math.round(price * 0.30), Math.max(2000, Math.round((dMax * a.sharePct) / 500) * 500));
        const preProfit = 0.97 * (price - disc - cost - fPre) - 0.03 * fPre;
        expectedReward = conv * preProfit + (1 - conv) * epiCod;
      }
      if (expectedReward > bestVal) {
        bestVal = expectedReward;
        bestId = a.id;
      }
    }
    winCounts[bestId]++;
  }

  const evaluated = arms.map((a) => {
    const meanConv = a.alpha / (a.alpha + a.beta);
    const disc =
      a.sharePct === 0
        ? 0
        : Math.min(Math.round(price * 0.30), Math.max(2000, Math.round((dMax * a.sharePct) / 500) * 500));
    const preProfit = 0.97 * (price - disc - cost - fPre) - 0.03 * fPre;
    const expectedProfit =
      a.sharePct === 0
        ? meanConv * (price - cost - fCod) - (1 - meanConv) * fCod
        : meanConv * preProfit + (1 - meanConv) * epiCod;

    return {
      ...a,
      discountCop: disc,
      meanConversion: meanConv,
      expectedProfit,
      winProb: winCounts[a.id] / draws,
    };
  });

  const recommended = [...evaluated].sort((a, b) => b.winProb - a.winProb)[0];
  return { arms: evaluated, recommended };
}

// 4. Closed-Loop Attribution (Meta Ads API <-> Real Dropi Deliveries)
export function computeClosedLoopAttribution(model, metaData) {
  const spend = Number(metaData?.spend || 0);
  const metaPurchases = Number(metaData?.purchases || 0);
  const metaRoas = Number(metaData?.roas || 0);
  const metaCac = Number(metaData?.cac || (metaPurchases > 0 ? spend / metaPurchases : 0));

  const delivered = model?.deliveredCount || 0;
  const failed = model?.failedCount || 0;
  const finalized = model?.finalizedOrders || 0;
  const deliveredRev = model?.deliveredRevenue || 0;
  const deliveryRate = finalized > 0 ? delivered / finalized : 0;

  const realRoas = spend > 0 ? deliveredRev / spend : 0;
  const realCac = delivered > 0 ? spend / delivered : 0;
  const wastedAdSpend = spend > 0 && finalized > 0 ? spend * (1 - deliveryRate) : 0;

  // Impact projections (Conservador +3.9pp, Base +8.6pp, Optimista +15.1pp)
  const monthlyVol = Math.max(30, model?.totalOrders || 40);
  const avgNetPerDelivered = 35000;
  const scenarios = [
    { name: 'Conservador', liftPp: 0.039 },
    { name: 'Base (SalvaOrden)', liftPp: 0.0862 },
    { name: 'Optimista', liftPp: 0.1507 },
  ].map((s) => {
    const newRate = Math.min(0.95, (deliveryRate || 0.7) + s.liftPp);
    const extraOnCurrent = monthlyVol * s.liftPp;
    const extraOn1000 = 1000 * s.liftPp;
    return {
      ...s,
      newRate,
      extraOnCurrent,
      extraProfitCurrent: extraOnCurrent * avgNetPerDelivered,
      extraOn1000,
    };
  });

  return {
    spend,
    metaPurchases,
    metaRoas,
    metaCac,
    realRoas,
    realCac,
    roasGap: metaRoas > 0 ? metaRoas - realRoas : 0,
    wastedAdSpend,
    deliveryRate,
    delivered,
    failed,
    finalized,
    deliveredRev,
    scenarios,
  };
}

// 5. Operational Live Triage from Supabase dropi_orders
export function buildLiveTriage(rawRows = []) {
  const nowMs = Date.now();
  const buckets = {
    novedad: [],
    oficina: [],
    reparto: [],
    cas: [],
    bodega: [],
    ruta: [],
  };

  for (const row of rawRows || []) {
    const stRaw = String(getField(row, ['estatus', 'status']) || '');
    if (classifyOutcome(stRaw) !== 'ACTIVE') continue;

    const st = normTxt(stRaw);
    const id = String(getField(row, ['id', 'order_id']) || '?');
    const name = String(getField(row, ['nombre cliente', 'nombre_cliente', 'customer_name']) || 'Cliente');
    const firstName = name.trim().split(/\s+/)[0] || 'Cliente';
    const phone = String(getField(row, ['telefono', 'customer_phone']) || '').replace(/\D/g, '');
    const waPhone = phone.startsWith('57') && phone.length >= 12 ? phone : phone.length === 10 && phone.startsWith('3') ? '57' + phone : phone;
    const city = String(getField(row, ['ciudad destino', 'ciudad_destino', 'city']) || 'N/A');
    const carrier = String(getField(row, ['transportadora', 'shipping_company']) || 'Transportadora');
    const guide = String(getField(row, ['número guia', 'numero_guia', 'tracking_code']) || '');
    const total = parseNum(getField(row, ['total de la orden', 'total_orden', 'total']));
    const rawDate = String(getField(row, ['fecha de ultimo movimiento', 'fecha_ultimo_movimiento', 'fecha', 'fecha de reporte']) || '');
    const parsedMs = rawDate ? Date.parse(rawDate.split(' ')[0]) : nowMs;
    const ageDays = Number.isFinite(parsedMs) ? Math.max(0, Math.floor((nowMs - parsedMs) / 86400000)) : 0;

    let waMsg = `Hola ${firstName} 🐾 Te compartimos el seguimiento de tu pedido AVIPET BioLab con ${carrier}${guide ? ' (guía ' + guide + ')' : ''}: actualmente está ${stRaw} hacia ${city}.`;
    let bucket = 'ruta';
    let rule = 'Monitorear tránsito';

    if (st.includes('NOVEDAD')) {
      bucket = 'novedad';
      rule = 'Resolver novedad HOY por WhatsApp';
      waMsg = `Hola ${firstName} 🐾 Te escribimos de AVIPET BioLab por tu pedido con ${carrier}${guide ? ' (guía ' + guide + ')' : ''}. La transportadora reportó una novedad. ¿Nos confirmas tu dirección exacta y horario para reprogramar hoy?`;
    } else if (st.includes('OFICINA') || st.includes('RECLAME')) {
      bucket = 'oficina';
      rule = 'NO abrir CAS · Avisar retiro en oficina';
      waMsg = `Hola ${firstName} 🐾 Tu pedido de AVIPET BioLab ya llegó a la oficina de ${carrier} en ${city}${guide ? ' (guía ' + guide + ')' : ''}. Puedes reclamarlo con tu cédula ($${Math.round(total).toLocaleString('es-CO')} COP). ¿Cuándo alcanzas a pasar para que no se devuelva?`;
    } else if (st.includes('REPARTO')) {
      bucket = 'reparto';
      rule = 'Avisar efectivo listo HOY';
      waMsg = `Hola ${firstName} 🐾 ¡Buenas noticias! Tu pedido de AVIPET BioLab con ${carrier}${guide ? ' (guía ' + guide + ')' : ''} sale HOY a entrega en ${city}. Por favor ten a la mano $${Math.round(total).toLocaleString('es-CO')} COP o deja a alguien encargado.`;
    } else if (st.includes('SIN MOVIMIENTO') && ageDays >= 4) {
      bucket = 'cas';
      rule = 'Abrir ticket CAS en Dropi (≥4d)';
    } else if (st.includes('BODEGA ORIGEN') || st === 'PENDIENTE' || st.includes('GUIA')) {
      bucket = 'bodega';
      rule = 'En nuestra bodega (NO abrir CAS)';
      waMsg = `Hola ${firstName} 🐾 Estamos alistando tu pedido de AVIPET BioLab para despachar con ${carrier} hacia ${city}. ¿Nos confirmas que tu dirección está completa? Si prefieres pago anticipado te damos un bono especial.`;
    }

    buckets[bucket].push({
      id,
      name,
      phone,
      city,
      carrier,
      guide,
      total,
      status: stRaw,
      ageDays,
      rule,
      waUrl: waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}` : '',
    });
  }

  return buckets;
}
