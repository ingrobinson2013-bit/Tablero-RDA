"use client";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useData } from '@/context/DataContext';
import {
  DEFAULT_BANDIT_ARMS,
  buildLiveTriage,
  computeClosedLoopAttribution,
  computePrepayDecision,
  evaluateThompsonBandit,
  predictRouteRisk,
  trainHierarchicalBayes,
} from '@/lib/salvaordenEngine';

const fmt = (v) =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(Math.round(Number(v || 0)));

const pct = (v) => `${(Number(v || 0) * 100).toFixed(1).replace('.', ',')}%`;

const REAL_CITY_PRESETS = [
  { id: 'tauramena', label: 'Tauramena (Real MCP)', city: 'TAURAMENA', carrier: 'ENVIA', price: 69900, fCod: 15357.5, fPre: 12212, pDev: 0.35 },
  { id: 'mariquita', label: 'Mariquita (Real MCP)', city: 'MARIQUITA', carrier: 'ENVIA', price: 69900, fCod: 17755.5, fPre: 14610, pDev: 0.20 },
  { id: 'barranquilla', label: 'Barranquilla (Real MCP)', city: 'BARRANQUILLA', carrier: 'ENVIA', price: 69900, fCod: 17755.5, fPre: 14610, pDev: 0.25 },
  { id: 'zipaquira', label: 'Zipaquirá (Real MCP)', city: 'ZIPAQUIRA', carrier: 'ENVIA', price: 69900, fCod: 13920, fPre: 10774, pDev: 0.20 },
  { id: 'duo', label: 'Pack Dúo · 2 Bolsas', city: 'MARIQUITA', carrier: 'ENVIA', price: 124900, fCod: 20231, fPre: 14610, pDev: 0.25 },
];

function checkAddressQuality(addr = '', neigh = '') {
  const full = `${addr} ${neigh}`.trim();
  const hasNomen = /(calle|cll?|carrera|cra?|kr|av|avenida|diag|dg|transv?|tv|mz|manzana|casa|apto|torre|vereda|km|barrio|br|#|nro|no\.)/i.test(full);
  const hasDigits = /\d/.test(full);
  const looksTest = /\b(test|prueba|asdf|xxx|1234)\b/i.test(full);
  if (looksTest) return { ok: false, level: 'danger', label: 'Dirección de prueba' };
  if (full.length < 10 || (!hasNomen && !hasDigits)) return { ok: false, level: 'warn', label: 'Dirección incompleta' };
  return { ok: true, level: 'ok', label: 'Dirección válida' };
}

export default function SalvaOrdenPage() {
  const { rawRows, metaData, syncingDropi, syncFromDropiMCP, lastDropiSync } = useData();
  const [activeTab, setActiveTab] = useState('biolab');
  const [toast, setToast] = useState('');

  // BioLab live orders & leads state
  const [biolab, setBiolab] = useState({ loading: true, error: null, orders: [], leads: [], todayOrders: 0, todayLeads: 0 });
  const [sendingKey, setSendingKey] = useState('');

  // Prepay optimizer state
  const [price, setPrice] = useState(69900);
  const [cost, setCost] = useState(17000);
  const [fCod, setFCod] = useState(17755.5);
  const [fPre, setFPre] = useState(14610);
  const [pDev, setPDev] = useState(0.30);
  const [sharePct, setSharePct] = useState(0.50);
  const [selectedCity, setSelectedCity] = useState('MARIQUITA');
  const [selectedCarrier, setSelectedCarrier] = useState('ENVIA');

  // Thompson Sampling Bandit state (persisted locally)
  const [banditArms, setBanditArms] = useState(DEFAULT_BANDIT_ARMS);
  const [banditTick, setBanditTick] = useState(0);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4200);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('nodia_salvaorden_bandit_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === 4) setBanditArms(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const fetchBiolabLive = useCallback(async () => {
    setBiolab((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await fetch('/api/salvaorden/biolab', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo leer BioLab');
      setBiolab({
        loading: false,
        error: null,
        orders: data.orders || [],
        leads: data.abandoned_checkouts || [],
        todayOrders: data.today_orders || 0,
        todayLeads: data.today_abandoned_checkouts || 0,
      });
    } catch (err) {
      setBiolab((s) => ({ ...s, loading: false, error: err.message }));
    }
  }, []);

  useEffect(() => {
    fetchBiolabLive();
  }, [fetchBiolabLive]);

  // Domain ML computations (pure, memoized)
  const bayesModel = useMemo(() => trainHierarchicalBayes(rawRows || []), [rawRows]);
  const attribution = useMemo(() => computeClosedLoopAttribution(bayesModel, metaData), [bayesModel, metaData]);
  const triage = useMemo(() => buildLiveTriage(rawRows || []), [rawRows]);

  const decision = useMemo(
    () =>
      computePrepayDecision({
        price,
        cost,
        fCod,
        fPre,
        pDev,
        sharePct,
        carrier: selectedCarrier,
        city: selectedCity,
      }),
    [price, cost, fCod, fPre, pDev, sharePct, selectedCarrier, selectedCity]
  );

  const banditEval = useMemo(
    () => evaluateThompsonBandit(banditArms, { price, cost, fCod, fPre, pDev }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [banditArms, price, cost, fCod, fPre, pDev, banditTick]
  );

  const handleApplyPreset = (preset) => {
    setPrice(preset.price);
    setCost(preset.price >= 110000 ? 34000 : 17000);
    setFCod(preset.fCod);
    setFPre(preset.fPre);
    setSelectedCity(preset.city);
    setSelectedCarrier(preset.carrier);
    const routePred = predictRouteRisk(bayesModel, preset.city, preset.carrier);
    setPDev(routePred.sampleN >= 2 ? Number(routePred.pDev.toFixed(2)) : preset.pDev);
    showToast(`Cargado ${preset.label} · Riesgo Bayes: ${pct(routePred.pDev)}`);
  };

  const handleBanditOutcome = (armId, won) => {
    const next = banditArms.map((a) =>
      a.id === armId
        ? {
            ...a,
            alpha: a.alpha + (won ? 1 : 0),
            beta: a.beta + (won ? 0 : 1),
            trials: (a.trials || 0) + 1,
            wins: (a.wins || 0) + (won ? 1 : 0),
          }
        : a
    );
    setBanditArms(next);
    try {
      localStorage.setItem('nodia_salvaorden_bandit_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
    showToast(won ? '✅ Conversión registrada — Beta(α+1, β) actualizada' : '❌ Rechazo registrado — Beta(α, β+1) actualizada');
  };

  const handleResetBandit = () => {
    setBanditArms(DEFAULT_BANDIT_ARMS);
    try {
      localStorage.removeItem('nodia_salvaorden_bandit_v1');
    } catch {
      // ignore
    }
    showToast('🔄 Priors del Bandit restablecidos');
  };

  const handleSendToTelegram = async (eventType, itemObj, key) => {
    setSendingKey(key);
    try {
      const res = await fetch('/api/salvaorden/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: eventType, payload: itemObj }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error enviando a Telegram');
      showToast(
        eventType === 'lead'
          ? '🔍 Huella Dropi del lead enviada a tu Telegram (@SalvaOrdenMcpBot)'
          : `🤖 Cotización + Huella de ${itemObj.order_code} enviadas a @SalvaOrdenMcpBot`
      );
    } catch (err) {
      showToast('⚠️ ' + err.message);
    } finally {
      setSendingKey('');
    }
  };

  const handleSyncNow = async () => {
    const r = await syncFromDropiMCP(85);
    if (r?.ok) {
      showToast(`⚡ Dropi MCP sincronizado: ${r.synced} órdenes (${r.newOrders} nuevas, ${r.updatedOrders} actualizadas)`);
    } else {
      showToast('⚠️ ' + (r?.error || 'Error sincronizando Dropi MCP'));
    }
  };

  const totalTriageCount =
    triage.novedad.length + triage.oficina.length + triage.reparto.length + triage.cas.length + triage.bodega.length + triage.ruta.length;

  const tabs = [
    { id: 'biolab', label: `BioLab en Vivo (${biolab.orders.length})`, icon: 'bolt' },
    { id: 'prepay', label: 'Prepago + Bandit IA', icon: 'tune' },
    { id: 'bayes', label: 'Modelo Bayesiano', icon: 'psychology' },
    { id: 'attribution', label: 'Meta Ads ↔ Dropi', icon: 'hub' },
    { id: 'triage', label: `Triaje Guías (${totalTriageCount})`, icon: 'local_shipping' },
  ];

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed bottom-24 right-6 z-50 bg-[#0F172A] border border-[#14B8A6] text-white px-4 py-3 rounded-xl shadow-2xl text-xs font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#14B8A6] animate-pulse" />
          {toast}
        </div>
      )}

      {/* HEADER EJECUTIVO UNIFICADO */}
      <div className="bg-gradient-to-r from-[#0F172A] via-[#132238] to-[#0F172A] border border-slate-800 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-[#14B8A6]/15 text-[#14B8A6] border border-[#14B8A6]/30">
              SalvaOrden IA · Nivel Maestría
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase bg-violet-500/15 text-violet-300 border border-violet-500/30">
              Dropi MCP + n8n + BioLab + Meta Ads
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Centro de Inteligencia Logística &amp; Conversión Prepago
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Modelo Bayesiano Jerárquico entrenado en vivo con tu base de Dropi, Thompson Sampling para bonos de pago anticipado, atribución real Meta Ads ↔ entregas y despacho 1-clic por Telegram.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleSyncNow}
            disabled={syncingDropi}
            className="px-4 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0d9488] text-slate-950 hover:text-white font-extrabold text-xs flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            <span className={`material-symbols-outlined text-base ${syncingDropi ? 'animate-spin' : ''}`}>sync</span>
            {syncingDropi ? 'Sincronizando Dropi MCP...' : 'Sincronizar Dropi MCP ahora'}
          </button>
          <button
            onClick={fetchBiolabLive}
            disabled={biolab.loading}
            className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-bold text-xs flex items-center gap-2 transition cursor-pointer"
          >
            <span className="material-symbols-outlined text-base">refresh</span>
            Refrescar BioLab
          </button>
        </div>
      </div>

      {/* KPI STRIP SUPERIOR */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Entrega Real (Supabase)</div>
          <div className="text-2xl font-black text-white mt-1">{pct(bayesModel.rawGlobalRate)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {bayesModel.deliveredCount}/{bayesModel.finalizedOrders} cerradas · {bayesModel.activeOrders} vivas
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Posterior Bayesiano</div>
          <div className="text-2xl font-black text-[#14B8A6] mt-1">{pct(bayesModel.bayesGlobalRate)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Beta({bayesModel.posteriorParams.alpha}, {bayesModel.posteriorParams.beta}) · IC [{pct(bayesModel.globalWilson.low)}–{pct(bayesModel.globalWilson.high)}]
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Calibración (Brier LOO)</div>
          <div className="text-2xl font-black text-violet-300 mt-1">
            {bayesModel.finalizedOrders >= 2 ? bayesModel.brierScoreModel.toFixed(3) : 'N/A'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Base ingenua: {bayesModel.finalizedOrders >= 2 ? bayesModel.brierScoreBaseline.toFixed(3) : '—'} (menor = mejor)
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">BioLab Hoy (Live)</div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{biolab.todayOrders} pedidos</div>
          <div className="text-[11px] text-amber-300 mt-0.5">
            {biolab.todayLeads} leads hoy · {biolab.leads.length} en cola
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">ROAS Real Entregado</div>
          <div className="text-2xl font-black text-cyan-300 mt-1">
            {attribution.spend > 0 ? `${attribution.realRoas.toFixed(2)}x` : 'Sin gasto Meta'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {attribution.spend > 0 ? `Reportado Meta: ${attribution.metaRoas.toFixed(2)}x` : `Ingresos entregados: ${fmt(bayesModel.deliveredRevenue)}`}
          </div>
        </div>
      </div>

      {/* BARRA DE PESTAÑAS */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#14B8A6] text-slate-950 shadow-lg shadow-teal-950/40'
                : 'bg-[#0F172A] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
            }`}
          >
            <span className="material-symbols-outlined text-base">{t.icon}</span>
            {t.label}
          </button>
        ))}
        {lastDropiSync?.ok && (
          <span className="ml-auto self-center text-[11px] font-mono text-teal-400">
            Último sync MCP: {lastDropiSync.synced} órdenes
          </span>
        )}
      </div>

      {/* ============================================================ */}
      {/* TAB 1: BIOLAB EN VIVO (PEDIDOS NUEVOS + LEADS CON SCORE IA) */}
      {/* ============================================================ */}
      {activeTab === 'biolab' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Pedidos BioLab */}
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-white">🛒 Pedidos Nuevos — AVIPET BioLab®</h2>
                <p className="text-xs text-slate-400">
                  Evaluados en vivo con tu Modelo Bayesiano + envío 1-clic a Telegram para cotizar y montar en PENDIENTE.
                </p>
              </div>
              <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
                {biolab.orders.length} recientes
              </span>
            </div>

            {biolab.loading ? (
              <div className="text-xs text-slate-400 py-8 text-center">Cargando pedidos en vivo desde biolab.avipetapp.com...</div>
            ) : biolab.error ? (
              <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 p-3 rounded-xl">⚠️ {biolab.error}</div>
            ) : biolab.orders.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">Sin pedidos registrados aún.</div>
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {biolab.orders.slice(0, 15).map((o) => {
                  const risk = predictRouteRisk(bayesModel, o.city, 'ENVIA');
                  const addrCheck = checkAddressQuality(o.address, o.neighborhood);
                  const sendKey = `order-${o.order_code}`;
                  const badgeColor =
                    !addrCheck.ok || risk.riskBand === 'ALTO'
                      ? 'bg-red-500/15 text-red-300 border-red-500/30'
                      : risk.riskBand === 'MEDIO'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';

                  return (
                    <div key={o.order_code} className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-emerald-400 font-mono">#{o.order_code}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeColor}`}>
                          Riesgo Bayes: {pct(risk.pDev)} · {addrCheck.label}
                        </span>
                      </div>

                      <div className="text-sm font-bold text-white">
                        {o.customer_name} <span className="text-slate-400 font-mono text-xs">· {o.customer_phone}</span>
                      </div>
                      <div className="text-xs text-slate-300 space-y-0.5">
                        <div>📦 {o.bundle_title} — <strong className="text-emerald-400">{fmt(o.total_cop)}</strong></div>
                        <div>📍 {o.city} ({o.department}) · 🏠 {o.address}{o.neighborhood ? ` — ${o.neighborhood}` : ''}</div>
                        <div className="text-[11px] text-slate-400">
                          🧠 {risk.source} {o.utm_content ? `· 🎯 Anuncio: ${o.utm_content}` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={() => handleSendToTelegram('order', o, sendKey)}
                          disabled={sendingKey === sendKey}
                          className="flex-1 py-2 px-3 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/40 text-violet-200 font-bold text-xs transition cursor-pointer disabled:opacity-60"
                        >
                          {sendingKey === sendKey ? '⏳ Enviando...' : '🤖 Huella + Cotizar → Telegram'}
                        </button>
                        <button
                          onClick={() => {
                            setPrice(Number(o.total_cop || 69900));
                            setCost(Number(o.total_cop || 69900) >= 110000 ? 34000 : 17000);
                            setSelectedCity(String(o.city || 'COLOMBIA').toUpperCase());
                            setPDev(Number(risk.pDev.toFixed(2)));
                            setActiveTab('prepay');
                          }}
                          className="py-2 px-3 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-teal-300 font-bold text-xs transition cursor-pointer"
                        >
                          💸 Simular Prepago
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Leads / Carritos abandonados BioLab */}
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-white">⏳ Carritos Abandonados (Leads) — Huella Dropi</h2>
                <p className="text-xs text-slate-400">
                  Prioriza recuperación revisando la huella digital del comprador en Dropi MCP antes de insistir en COD.
                </p>
              </div>
              <span className="text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-lg">
                {biolab.leads.length} leads
              </span>
            </div>

            {biolab.loading ? (
              <div className="text-xs text-slate-400 py-8 text-center">Cargando leads en vivo...</div>
            ) : biolab.leads.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No hay carritos abandonados pendientes.</div>
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {biolab.leads.slice(0, 15).map((l, idx) => {
                  const sendKey = `lead-${l.customer_phone}-${idx}`;
                  const risk = predictRouteRisk(bayesModel, l.city || '', 'ENVIA');
                  return (
                    <div key={sendKey} className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          {l.customer_name || 'Lead sin nombre'}{' '}
                          <span className="text-emerald-400 font-mono text-xs">· {l.customer_phone}</span>
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          {l.bundle_id || '1_bolsa'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300">
                        📍 {l.city || 'Sin ciudad aún'}{l.department ? ` (${l.department})` : ''} · Riesgo Bayes zona: <strong>{pct(risk.pDev)}</strong>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => handleSendToTelegram('lead', l, sendKey)}
                          disabled={sendingKey === sendKey}
                          className="flex-1 py-2 px-3 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-400/40 text-cyan-200 font-bold text-xs transition cursor-pointer disabled:opacity-60"
                        >
                          {sendingKey === sendKey ? '⏳ Consultando...' : '🔍 Revisar Huella Dropi → Telegram'}
                        </button>
                        {l.whatsapp_recovery_url && (
                          <a
                            href={l.whatsapp_recovery_url}
                            target="_blank"
                            rel="noreferrer"
                            className="py-2 px-3 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition"
                          >
                            📲 WhatsApp
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: CONVERSOR PREPAGO NEURO-SIMBÓLICO + THOMPSON BANDIT   */}
      {/* ============================================================ */}
      {activeTab === 'prepay' && (
        <div className="space-y-6">
          {/* Presets de ciudades reales cotizadas por MCP */}
          <div className="flex flex-wrap gap-2">
            {REAL_CITY_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => handleApplyPreset(p)}
                className="px-3 py-1.5 rounded-lg bg-[#0F172A] border border-slate-700 hover:border-[#14B8A6] text-xs font-bold text-slate-200 transition cursor-pointer"
              >
                📍 {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Parámetros */}
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-base font-extrabold text-white">⚙️ Motor Neuro-Simbólico (Regla 1 Solo Flete en Dev.)</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Precio venta (COP)</span>
                  <input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Costo producto (COP)</span>
                  <input type="number" value={cost} onChange={(e) => setCost(Number(e.target.value))} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Flete CON RECAUDO</span>
                  <input type="number" step="0.5" value={fCod} onChange={(e) => setFCod(Number(e.target.value))} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Flete SIN RECAUDO</span>
                  <input type="number" step="0.5" value={fPre} onChange={(e) => setFPre(Number(e.target.value))} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono" />
                </label>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Probabilidad devolución (P_dev)</span>
                    <span className="font-mono font-bold text-amber-300">{pct(pDev)}</span>
                  </div>
                  <input type="range" min="0.05" max="0.70" step="0.01" value={pDev} onChange={(e) => setPDev(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">% del ahorro cedido al cliente</span>
                    <span className="font-mono font-bold text-[#14B8A6]">{pct(sharePct)}</span>
                  </div>
                  <input type="range" min="0.25" max="0.85" step="0.05" value={sharePct} onChange={(e) => setSharePct(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                </div>
              </div>

              {/* Comparador argmax E[pi] */}
              <div className="grid grid-cols-2 gap-2.5 pt-2">
                {decision.actions.map((a, idx) => (
                  <div
                    key={a.id}
                    className={`p-3 rounded-xl border ${
                      idx === 0
                        ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-white'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="text-[10px] font-mono uppercase text-slate-400">
                      {idx === 0 ? '★ argmax E[π]' : `#${idx + 1}`}
                    </div>
                    <div className="text-xs font-bold mt-0.5">{a.label}</div>
                    <div className="text-lg font-black font-mono mt-1">{fmt(a.epi)}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{a.desc}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Resultado instantáneo + WhatsApp */}
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-[10px] font-mono uppercase text-slate-400">Descuento máx. sin perder (D_max)</div>
                    <div className="text-2xl font-black text-white mt-1">{fmt(decision.dMax)}</div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Recaudo {fmt(decision.saveRecaudo)} + Riesgo evitado {fmt(decision.avoidedReturn)}
                    </div>
                  </div>
                  <div className="bg-[#14B8A6]/10 border border-[#14B8A6]/40 rounded-xl p-4">
                    <div className="text-[10px] font-mono uppercase text-[#14B8A6]">Bono Sugerido Prepago</div>
                    <div className="text-2xl font-black text-[#14B8A6] mt-1">−{fmt(decision.offer)}</div>
                    <div className="text-[11px] text-slate-200 mt-1">
                      Cliente paga <strong>{fmt(decision.finalPrice)}</strong> (Δ vs COD: {decision.deltaPreVsCod >= 0 ? '+' : ''}{fmt(decision.deltaPreVsCod)})
                    </div>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400">💬 WhatsApp listo para enviar</span>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(decision.waMessage);
                        showToast('📋 Mensaje WhatsApp copiado al portapapeles');
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
                    >
                      Copiar mensaje
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap text-xs text-slate-300 font-sans leading-relaxed">{decision.waMessage}</pre>
                </div>
              </div>
            </div>
          </div>

          {/* CONTEXTUAL BANDIT (THOMPSON SAMPLING — RL APLICADO) */}
          <div className="bg-[#0F172A] border border-violet-500/30 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-white">
                  🎰 Contextual Bandit — Thompson Sampling (Aprendizaje por Refuerzo Aplicado)
                </h2>
                <p className="text-xs text-slate-400">
                  Muestrea 400 veces Beta(α, β) por brazo y elige automáticamente la oferta que maximiza ganancia esperada real. Registra cada respuesta real para que el sistema aprenda.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setBanditTick((t) => t + 1)}
                  className="px-3 py-1.5 rounded-lg bg-violet-600/25 border border-violet-400/40 text-violet-200 text-xs font-bold cursor-pointer"
                >
                  🎲 Re-muestrear (400 draws)
                </button>
                <button
                  onClick={handleResetBandit}
                  className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Reiniciar
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {banditEval.arms.map((arm) => {
                const isBest = banditEval.recommended?.id === arm.id;
                return (
                  <div
                    key={arm.id}
                    className={`rounded-xl p-4 border space-y-2.5 ${
                      isBest
                        ? 'bg-violet-500/15 border-violet-400'
                        : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">{arm.label}</span>
                      {isBest && (
                        <span className="text-[10px] font-mono bg-violet-500 text-white px-2 py-0.5 rounded-full font-bold">
                          RECOMENDADO
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-300 space-y-1 font-mono">
                      <div>Bono: <strong>{arm.discountCop > 0 ? `−${fmt(arm.discountCop)}` : '$0'}</strong></div>
                      <div>Beta({arm.alpha}, {arm.beta}) · Conv: <strong>{pct(arm.meanConversion)}</strong></div>
                      <div>E[π] esperado: <strong className="text-[#14B8A6]">{fmt(arm.expectedProfit)}</strong></div>
                      <div>Prob. óptimo: <strong className="text-violet-300">{pct(arm.winProb)}</strong></div>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-violet-400" style={{ width: `${Math.round(arm.winProb * 100)}%` }} />
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => handleBanditOutcome(arm.id, true)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold cursor-pointer"
                      >
                        ✅ Aceptó
                      </button>
                      <button
                        onClick={() => handleBanditOutcome(arm.id, false)}
                        className="flex-1 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-300 text-[11px] font-bold cursor-pointer"
                      >
                        ❌ Rechazó
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: MODELO BAYESIANO JERÁRQUICO (CIUDAD × TRANSPORTADORA) */}
      {/* ============================================================ */}
      {activeTab === 'bayes' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {bayesModel.carrierStats.map((c) => (
              <div key={c.carrier} className="bg-[#0F172A] border border-slate-800 rounded-xl p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-white text-sm">{c.carrier}</span>
                  <span className="text-xs font-mono text-slate-400">n = {c.n} cerradas</span>
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="text-2xl font-black text-[#14B8A6]">{pct(c.bayesRate)}</span>
                  <span className="text-xs text-slate-400">cruda: {pct(c.rawRate)} ({c.delivered}/{c.n})</span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Wilson 95%: [{pct(c.wilsonLow)} – {pct(c.wilsonHigh)}] · Riesgo dev: {pct(c.pDev)}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-white">🧠 Matriz Jerárquica de Riesgo por Ciudad × Transportadora</h2>
              <p className="text-xs text-slate-400">
                Shrinkage empírico Beta-Binomial (Global → Transportadora → Ciudad) para evitar sobreajuste en muestras pequeñas. Ordenado de mayor a menor riesgo de devolución.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 pr-4">Ciudad</th>
                    <th className="py-2.5 pr-4">Transportadora</th>
                    <th className="py-2.5 pr-4">Cerradas</th>
                    <th className="py-2.5 pr-4">Entrega Cruda</th>
                    <th className="py-2.5 pr-4">Posterior Bayes</th>
                    <th className="py-2.5 pr-4">Riesgo P_dev</th>
                    <th className="py-2.5">Semáforo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {bayesModel.routeStats.slice(0, 30).map((r) => (
                    <tr key={`${r.city}-${r.carrier}`} className="hover:bg-white/5">
                      <td className="py-2.5 pr-4 font-bold text-white">{r.city}</td>
                      <td className="py-2.5 pr-4 text-slate-300">{r.carrier}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-300">{r.delivered}/{r.n}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-400">{pct(r.rawRate)}</td>
                      <td className="py-2.5 pr-4 font-mono font-bold text-[#14B8A6]">{pct(r.bayesRate)}</td>
                      <td className="py-2.5 pr-4 font-mono font-bold text-amber-300">{pct(r.pDev)}</td>
                      <td className="py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            r.riskBand === 'ALTO'
                              ? 'bg-red-500/15 text-red-300 border-red-500/30'
                              : r.riskBand === 'MEDIO'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          {r.riskBand}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {bayesModel.routeStats.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        Sin órdenes finalizadas aún. Pulsa «Sincronizar Dropi MCP ahora» para alimentar el modelo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: ATRIBUCIÓN REAL META ADS ↔ ENTREGAS DROPI             */}
      {/* ============================================================ */}
      {activeTab === 'attribution' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <div className="text-[10px] font-mono uppercase text-slate-400">Inversión Meta Ads</div>
              <div className="text-2xl font-black text-white mt-1">{fmt(attribution.spend)}</div>
              <div className="text-[11px] text-slate-400 mt-1">Compras Pixel Meta: {attribution.metaPurchases}</div>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <div className="text-[10px] font-mono uppercase text-slate-400">ROAS Meta vs ROAS Real</div>
              <div className="text-2xl font-black text-[#14B8A6] mt-1">
                {attribution.realRoas.toFixed(2)}x <span className="text-sm text-slate-400">/ {attribution.metaRoas.toFixed(2)}x</span>
              </div>
              <div className="text-[11px] text-amber-300 mt-1">
                Brecha devoluciones: −{attribution.roasGap.toFixed(2)}x
              </div>
            </div>
            <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4">
              <div className="text-[10px] font-mono uppercase text-slate-400">CAC Real por Paquete Entregado</div>
              <div className="text-2xl font-black text-white mt-1">{fmt(attribution.realCac)}</div>
              <div className="text-[11px] text-slate-400 mt-1">CAC nominal Meta: {fmt(attribution.metaCac)}</div>
            </div>
            <div className="bg-[#0F172A] border border-red-500/30 rounded-xl p-4">
              <div className="text-[10px] font-mono uppercase text-red-300">Fuga de Pauta en No Entregados</div>
              <div className="text-2xl font-black text-red-400 mt-1">{fmt(attribution.wastedAdSpend)}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                {attribution.failed}/{attribution.finalized} cerradas no entregadas ({pct(1 - attribution.deliveryRate)})
              </div>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-white">📈 Proyección de Impacto SalvaOrden (ΔE)</h2>
              <p className="text-xs text-slate-400">
                Impacto neto esperado al combinar Conversión Prepago + Validación de Dirección + Rescate de Guías Quietas sobre tu tasa real actual ({pct(attribution.deliveryRate)}).
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {attribution.scenarios.map((s) => (
                <div key={s.name} className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-mono uppercase text-[#14B8A6]">{s.name}</div>
                  <div className="text-2xl font-black text-white">{pct(s.newRate)}</div>
                  <div className="text-xs text-emerald-400 font-bold">+{(s.liftPp * 100).toFixed(1)} pp de entrega</div>
                  <div className="text-[11px] text-slate-400 pt-1">
                    En 1.000 pedidos/mes: <strong>+{s.extraOn1000.toFixed(1)} entregas extra</strong>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Utilidad recuperada hoy: <strong>+{fmt(s.extraProfitCurrent)}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 5: TRIAJE OPERATIVO DE GUÍAS VIVAS (SIN EXCELS)          */}
      {/* ============================================================ */}
      {activeTab === 'triage' && (
        <div className="space-y-4">
          {[
            { key: 'novedad', title: '🔴 Novedades Urgentes (Resolver HOY)', color: 'border-red-500/40' },
            { key: 'oficina', title: '🏢 Reclame en Oficina (NO abrir CAS — WhatsApp 1-clic)', color: 'border-amber-500/40' },
            { key: 'reparto', title: '🚚 En Reparto HOY (Avisar efectivo listo)', color: 'border-emerald-500/40' },
            { key: 'cas', title: '🚨 Sin Movimientos ≥4 días (Elegibles Ticket CAS)', color: 'border-rose-500/40' },
            { key: 'bodega', title: '🏭 En Bodega Origen / Pendiente (NO abrir CAS)', color: 'border-indigo-500/40' },
            { key: 'ruta', title: '📦 En Ruta / Bodega Destino', color: 'border-slate-700' },
          ].map((sec) => {
            const list = triage[sec.key] || [];
            if (!list.length) return null;
            return (
              <div key={sec.key} className={`bg-[#0F172A] border ${sec.color} rounded-2xl p-5 space-y-3`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-white">{sec.title}</h3>
                  <span className="text-xs font-mono text-slate-300">{list.length} guía(s)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {list.map((g) => (
                    <div key={g.id} className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between gap-2">
                      <div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-bold text-[#14B8A6]">#{g.id}</span>
                          <span className="text-[11px] text-slate-400">{g.carrier} · {g.ageDays}d</span>
                        </div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          {g.name} <span className="text-xs text-slate-400">({g.city})</span>
                        </div>
                        <div className="text-xs text-slate-300 mt-0.5">
                          {g.guide ? `Guía: ${g.guide} · ` : ''}{fmt(g.total)} · <span className="text-amber-300">{g.rule}</span>
                        </div>
                      </div>
                      {g.waUrl && (
                        <a
                          href={g.waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full py-2 px-3 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-bold text-xs text-center transition"
                        >
                          📲 Avisar por WhatsApp Business (1 clic)
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {totalTriageCount === 0 && (
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400">
              No hay guías activas en Supabase. Pulsa <strong>«Sincronizar Dropi MCP ahora»</strong> arriba para traer tus guías vivas al instante.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
