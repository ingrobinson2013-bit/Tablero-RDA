"use client";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useData } from '@/context/DataContext';

const fmt = (v) =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(Math.round(Number(v || 0)));

const normTxt = (s) =>
  String(s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

function normPhone10(p) {
  const digits = String(p || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function isTestText(name, notes, address) {
  const hay = `${name || ''} ${notes || ''} ${address || ''}`;
  return /\b(test|prueba|asdf|demo)\b/i.test(hay);
}

function parseYmd(dateStr) {
  const s = String(dateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

function daysSince(dateStr) {
  const d = parseYmd(dateStr);
  if (!d) return null;
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const diff = Math.round((todayMid.getTime() - d.getTime()) / 86400000);
  return Math.max(0, diff);
}

function dayDiffSigned(fromStr, toStr) {
  const a = parseYmd(fromStr);
  const b = parseYmd(toStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

const KANBAN_COLUMNS = [
  {
    id: 'NUEVOS',
    title: 'Nuevos & Leads',
    subtitle: 'BioLab por confirmar',
    dot: 'bg-amber-400',
    border: 'border-amber-500/30',
    leftBorder: 'border-l-amber-400',
    badge: 'bg-amber-500/15 text-amber-300',
  },
  {
    id: 'BODEGA',
    title: 'Bodega / Pendiente',
    subtitle: 'Alistando despacho',
    dot: 'bg-violet-400',
    border: 'border-violet-500/30',
    leftBorder: 'border-l-violet-400',
    badge: 'bg-violet-500/15 text-violet-300',
  },
  {
    id: 'TRANSITO',
    title: 'En Tránsito / Reparto',
    subtitle: 'Camino al cliente',
    dot: 'bg-sky-400',
    border: 'border-sky-500/30',
    leftBorder: 'border-l-sky-400',
    badge: 'bg-sky-500/15 text-sky-300',
  },
  {
    id: 'RESCATE',
    title: 'Novedad / Oficina / CAS',
    subtitle: 'Rescate urgente',
    dot: 'bg-rose-500',
    border: 'border-rose-500/40',
    leftBorder: 'border-l-rose-500',
    badge: 'bg-rose-500/15 text-rose-300',
  },
  {
    id: 'ENTREGADO',
    title: 'Entregados',
    subtitle: 'Dinero seguro',
    dot: 'bg-emerald-400',
    border: 'border-emerald-500/30',
    leftBorder: 'border-l-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'PERDIDO',
    title: 'Devuelto / Cancelado',
    subtitle: 'Cerrados sin entrega',
    dot: 'bg-slate-500',
    border: 'border-slate-700',
    leftBorder: 'border-l-slate-500',
    badge: 'bg-slate-800 text-slate-300',
  },
];

const COL_MAP = Object.fromEntries(KANBAN_COLUMNS.map((c) => [c.id, c]));

const CRM_TAGS = [
  { id: 'Prepago', label: '💳 Prepago', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  { id: 'Confirmado WA', label: '✅ Confirmado WA', cls: 'bg-teal-500/20 text-teal-300 border-teal-500/40' },
  { id: 'Urgente', label: '🔥 Urgente', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  { id: 'Revisar Dir.', label: '⚠️ Revisar Dir.', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  { id: 'Llamado', label: '📞 Llamado', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  { id: 'Ticket CAS', label: '🎫 Ticket CAS', cls: 'bg-pink-500/20 text-pink-300 border-pink-500/40' },
  { id: 'Cliente VIP', label: '⭐ Cliente VIP', cls: 'bg-violet-500/20 text-violet-300 border-violet-500/40' },
  { id: 'Contraentrega', label: '💵 COD', cls: 'bg-slate-700/60 text-slate-200 border-slate-600' },
];

const WA_TEMPLATES = [
  { id: 'confirm', label: '✅ Confirmar dirección' },
  { id: 'prepay', label: '💳 Oferta Prepago (-$3.500)' },
  { id: 'tracking', label: '🚚 Seguimiento en camino' },
  { id: 'rescue', label: '🚨 Rescate Novedad/Oficina' },
];

function tagStyle(tagId) {
  const found = CRM_TAGS.find((t) => t.id.toLowerCase() === String(tagId || '').toLowerCase());
  return found ? found.cls : 'bg-slate-800 text-slate-300 border-slate-700';
}

function parseTags(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function inferColumnFromOrder(row) {
  const estGestion = String(row.estado_gestion || '').trim();
  if (estGestion.startsWith('KANBAN:')) {
    const col = estGestion.replace('KANBAN:', '').trim();
    if (COL_MAP[col]) return col;
  }

  const st = normTxt(row.estatus || row.status || '');
  if (st.includes('ENTREGADO')) return 'ENTREGADO';
  if (st.includes('DEVOLUCION') || st.includes('DEVUELT') || st === 'CANCELADO' || st.includes('RECHAZAD') || st.includes('ANULAD')) {
    return 'PERDIDO';
  }
  if (st.includes('NOVEDAD') || st.includes('OFICINA') || st.includes('RECLAME') || st.includes('SIN MOVIMIENTO')) {
    return 'RESCATE';
  }
  if (st === 'PENDIENTE' || st.includes('BODEGA ORIGEN') || st.includes('GUIA') || st.includes('PREPARADO') || st.includes('CONFIRMADO')) {
    return 'BODEGA';
  }
  return 'TRANSITO';
}

function inferColumnFromBiolab(meta, defaultCol = 'NUEVOS') {
  const est = String(meta?.estado_gestion || '').trim();
  if (est.startsWith('KANBAN:')) {
    const col = est.replace('KANBAN:', '').trim();
    if (COL_MAP[col]) return col;
  }
  return defaultCol;
}

function buildTemplateText(card, templateId) {
  const firstName = String(card?.name || 'Cliente').trim().split(/\s+/)[0];
  const city = card?.city || 'tu ciudad';
  const carrier = card?.carrier || 'la transportadora';
  const guide = card?.guide ? ` (guía ${card.guide})` : '';
  const total = fmt(card?.total || 0);
  const prepagoVal = fmt(Math.max(0, Number(card?.total || 69900) - 3500));

  switch (templateId) {
    case 'rescue':
      return `Hola ${firstName} 🐾 Te escribimos de *AVIPET BioLab®*: tu pedido con ${carrier}${guide} reporta *${card?.status || 'novedad de entrega'}* en ${city}. ¿Nos confirmas punto/horario hoy mismo para evitar que regrese a bodega?`;
    case 'tracking':
      return `Hola ${firstName} 🐾 ¡Buenas noticias de *AVIPET BioLab®*! Tu pedido con ${carrier}${guide} va en camino (${card?.status || 'en tránsito'}) hacia ${city}. Valor contra entrega: ${total}.`;
    case 'prepay':
      return `Hola ${firstName} 🐾 ¡Gracias por tu pedido en *AVIPET BioLab®* hacia ${city}! Tenemos disponible un *bono de $3.500 COP por pago anticipado* (te queda en *${prepagoVal}*) para despacharlo prioritario hoy sin recaudo. ¿Te comparto el link de pago o Nequi/Bancolombia?`;
    case 'confirm':
    default:
      return `Hola ${firstName} 🐾 ¡Gracias por tu pedido en *AVIPET BioLab®*! Estamos alistando tu despacho hacia ${city}${card?.address ? ` (${card.address})` : ''}. ¿Nos confirmas que tu dirección y datos están correctos para sacarlo hoy?`;
  }
}

function buildWaHref(phone, message) {
  const p10 = normPhone10(phone);
  if (!p10) return '';
  const waPhone = p10.length === 10 && p10.startsWith('3') ? '57' + p10 : p10;
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message || '')}`;
}

function defaultTemplateForColumn(colId) {
  if (colId === 'RESCATE') return 'rescue';
  if (colId === 'TRANSITO') return 'tracking';
  return 'confirm';
}

export default function CrmKanbanPage() {
  const { rawRows, syncingDropi, syncFromDropiMCP, updateOrderCrm } = useData();
  const [biolabRaw, setBiolabRaw] = useState({ orders: [], leads: [] });
  const [biolabMeta, setBiolabMeta] = useState({});
  const [loadingBiolab, setLoadingBiolab] = useState(true);

  const [viewMode, setViewMode] = useState('active'); // 'active' (4 cols) | 'all' (6 cols) | 'table'
  const [sortBy, setSortBy] = useState('urgency'); // 'urgency' | 'recent' | 'value'
  const [showSynced, setShowSynced] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [carrierFilter, setCarrierFilter] = useState('ALL');

  const [dragCardKey, setDragCardKey] = useState(null);
  const [editingCard, setEditingCard] = useState(null);
  const [noteInput, setNoteInput] = useState('');
  const [waTpl, setWaTpl] = useState('confirm');
  const [waCustomMsg, setWaCustomMsg] = useState('');
  const [savingId, setSavingId] = useState('');
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3800);
  }, []);

  const loadBiolab = useCallback(async () => {
    setLoadingBiolab(true);
    try {
      const res = await fetch('/api/salvaorden/biolab', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setBiolabRaw({
          orders: (data.orders || []).slice(0, 30),
          leads: (data.abandoned_checkouts || []).slice(0, 20),
        });
        setBiolabMeta(data.crmMeta || {});
      }
    } catch {
      // silent fallback
    } finally {
      setLoadingBiolab(false);
    }
  }, []);

  useEffect(() => {
    loadBiolab();
  }, [loadBiolab]);

  const openModal = useCallback((card) => {
    setEditingCard(card);
    setNoteInput('');
    const tpl = defaultTemplateForColumn(card.column);
    setWaTpl(tpl);
    setWaCustomMsg(buildTemplateText(card, tpl));
  }, []);

  const copyChip = useCallback(
    async (text, label) => {
      try {
        await navigator.clipboard.writeText(String(text));
        showToast(`📋 ${label} copiado: ${text}`);
      } catch {
        showToast(`${label}: ${text}`);
      }
    },
    [showToast]
  );

  // Unificar órdenes Dropi (GCP PG17) + Pedidos/Leads BioLab con deduplicación y aging
  const { allCards, syncedCount, archivedCount } = useMemo(() => {
    const dropiCards = (rawRows || []).map((row) => {
      const id = String(row.id || '');
      const col = inferColumnFromOrder(row);
      const savedTags = parseTags(row.tags);
      const tipoEnvio = normTxt(row['tipo de envio'] || '');
      const autoTags = [...savedTags];
      if (!autoTags.length) {
        if (tipoEnvio.includes('SIN RECAUDO')) autoTags.push('Prepago');
        else autoTags.push('Contraentrega');
      }
      const dateStr = String(row.fecha || row['fecha de reporte'] || '').slice(0, 10);
      const name = String(row['nombre cliente'] || 'Cliente');
      const address = String(row.direccion || '').trim();
      const notes = String(row.historial_gestion || row.observación || '').trim();
      return {
        uid: `dropi-${id}`,
        id,
        source: 'dropi',
        column: col,
        name,
        phone: String(row.telefono || ''),
        phone10: normPhone10(row.telefono),
        city: String(row['ciudad destino'] || 'N/A'),
        address,
        carrier: String(row.transportadora || 'Sin courier'),
        guide: String(row['número guia'] || ''),
        total: Number(row['total de la orden'] || 0),
        status: String(row.estatus || ''),
        date: dateStr,
        ageDays: daysSince(dateStr),
        tags: autoTags,
        notes,
        estado_gestion: String(row.estado_gestion || ''),
        matchedDropiId: null,
        archived: false,
        isTest: isTestText(name, notes, address),
      };
    });

    // Índice de teléfonos en Dropi (priorizando órdenes más recientes)
    const dropiByPhone = new Map();
    const sortedDropiForMatch = [...dropiCards].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    for (const d of sortedDropiForMatch) {
      if (d.phone10 && d.phone10.length >= 9 && !dropiByPhone.has(d.phone10)) {
        dropiByPhone.set(d.phone10, d);
      }
    }

    const bioOrderPhones = new Set();
    const bioOrders = (biolabRaw.orders || []).map((o) => {
      const id = String(o.order_code || '');
      const p10 = normPhone10(o.customer_phone);
      if (p10) bioOrderPhones.add(p10);

      const dateStr = o.created_at ? String(o.created_at).slice(0, 10) : '';
      const meta = biolabMeta[id];
      const name = o.customer_name || 'Cliente BioLab';
      const address = [o.address, o.neighborhood].filter(Boolean).join(' - ');
      const notes = meta?.historial_gestion ? String(meta.historial_gestion) : '';
      const isTest = isTestText(name, notes, address);

      const dropiMatch = p10 ? dropiByPhone.get(p10) : null;
      const diff = dropiMatch && dateStr && dropiMatch.date ? dayDiffSigned(dateStr, dropiMatch.date) : 0;
      const isSynced = Boolean(dropiMatch && (diff === null || diff >= -2));

      const hasSavedMeta = Boolean(meta);
      const tags = hasSavedMeta && meta.tags !== undefined ? parseTags(meta.tags) : ['Contraentrega'];
      const archived = hasSavedMeta && meta.archived !== undefined ? Boolean(meta.archived) : isTest;

      return {
        uid: `biolab_order-${id}`,
        id,
        source: 'biolab_order',
        column: inferColumnFromBiolab(meta, 'NUEVOS'),
        name,
        phone: o.customer_phone || '',
        phone10: p10,
        city: o.city || 'Sin ciudad',
        address,
        carrier: 'BioLab Web',
        guide: dropiMatch?.guide || '',
        total: Number(o.total_cop || 69900),
        status: 'PEDIDO WEB',
        date: dateStr,
        ageDays: daysSince(dateStr),
        tags,
        notes,
        estado_gestion: meta?.estado_gestion || '',
        matchedDropiId: isSynced ? dropiMatch.id : null,
        archived,
        isTest,
        rawBiolab: o,
      };
    });

    const bioLeads = (biolabRaw.leads || []).map((l, idx) => {
      const id = `LEAD-${l.customer_phone || idx}`;
      const p10 = normPhone10(l.customer_phone);
      const dateStr = l.created_at ? String(l.created_at).slice(0, 10) : '';
      const meta = biolabMeta[id];
      const name = l.customer_name || 'Lead Carrito';
      const address = String(l.address || '');
      const notes = meta?.historial_gestion ? String(meta.historial_gestion) : '';
      const isTest = isTestText(name, notes, address);

      const dropiMatch = p10 ? dropiByPhone.get(p10) : null;
      const diff = dropiMatch && dateStr && dropiMatch.date ? dayDiffSigned(dateStr, dropiMatch.date) : 0;
      const isSynced = Boolean(
        (dropiMatch && (diff === null || diff >= -2)) || (p10 && bioOrderPhones.has(p10))
      );

      const hasSavedMeta = Boolean(meta);
      const tags = hasSavedMeta && meta.tags !== undefined ? parseTags(meta.tags) : ['Urgente'];
      const archived = hasSavedMeta && meta.archived !== undefined ? Boolean(meta.archived) : isTest;

      return {
        uid: `biolab_lead-${id}`,
        id,
        source: 'biolab_lead',
        column: inferColumnFromBiolab(meta, 'NUEVOS'),
        name,
        phone: l.customer_phone || '',
        phone10: p10,
        city: l.city || 'Sin ciudad',
        address: address || 'Falta confirmar dirección',
        carrier: 'Carrito',
        guide: dropiMatch?.guide || '',
        total: l.bundle_id === '3_bolsas' ? 169900 : l.bundle_id === '2_bolsas' ? 124900 : 69900,
        status: 'CARRITO ABANDONADO',
        date: dateStr,
        ageDays: daysSince(dateStr),
        tags,
        notes,
        estado_gestion: meta?.estado_gestion || '',
        matchedDropiId: dropiMatch ? dropiMatch.id : p10 && bioOrderPhones.has(p10) ? 'BIO-WEB' : null,
        archived,
        isTest,
        rawBiolab: l,
      };
    });

    const combined = [...bioOrders, ...bioLeads, ...dropiCards];
    const sCount = combined.filter((c) => Boolean(c.matchedDropiId)).length;
    const aCount = combined.filter((c) => c.archived).length;

    return { allCards: combined, syncedCount: sCount, archivedCount: aCount };
  }, [rawRows, biolabRaw, biolabMeta]);

  const visibleBaseCards = useMemo(() => {
    return allCards.filter((c) => {
      if (!showSynced && c.matchedDropiId) return false;
      if (!showArchived && c.archived) return false;
      return true;
    });
  }, [allCards, showSynced, showArchived]);

  const kpis = useMemo(() => {
    const byCol = { NUEVOS: [], BODEGA: [], TRANSITO: [], RESCATE: [], ENTREGADO: [], PERDIDO: [] };
    for (const c of visibleBaseCards) {
      if (byCol[c.column]) byCol[c.column].push(c);
    }
    const sum = (arr) => arr.reduce((acc, x) => acc + (x.total || 0), 0);
    const closedTotal = byCol.ENTREGADO.length + byCol.PERDIDO.length;
    const deliveryRate = closedTotal > 0 ? Math.round((byCol.ENTREGADO.length / closedTotal) * 100) : 0;
    return {
      nuevosCount: byCol.NUEVOS.length,
      nuevosTotal: sum(byCol.NUEVOS),
      rescateCount: byCol.RESCATE.length,
      rescateTotal: sum(byCol.RESCATE),
      cursoCount: byCol.BODEGA.length + byCol.TRANSITO.length,
      cursoTotal: sum(byCol.BODEGA) + sum(byCol.TRANSITO),
      entregadoCount: byCol.ENTREGADO.length,
      entregadoTotal: sum(byCol.ENTREGADO),
      deliveryRate,
    };
  }, [visibleBaseCards]);

  const carriers = useMemo(() => {
    const set = new Set(visibleBaseCards.map((c) => c.carrier).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [visibleBaseCards]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = visibleBaseCards.filter((c) => {
      if (tagFilter !== 'ALL' && !c.tags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())) return false;
      if (carrierFilter !== 'ALL' && c.carrier !== carrierFilter) return false;
      if (q) {
        const hay = `${c.id} ${c.name} ${c.phone} ${c.city} ${c.address} ${c.guide} ${c.status} ${c.tags.join(' ')} ${c.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'value') {
      sorted.sort((a, b) => (b.total || 0) - (a.total || 0));
    } else if (sortBy === 'recent') {
      sorted.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    } else {
      // Urgencia: alertas / carritos / mayor antigüedad en activos; recientes en cerrados
      sorted.sort((a, b) => {
        const isClosedA = a.column === 'ENTREGADO' || a.column === 'PERDIDO';
        const isClosedB = b.column === 'ENTREGADO' || b.column === 'PERDIDO';
        if (isClosedA && isClosedB) return (b.date || '').localeCompare(a.date || '');
        const scoreA =
          (a.column === 'RESCATE' ? 100 : 0) +
          (a.source === 'biolab_lead' ? 40 : 0) +
          (a.tags.includes('Urgente') ? 20 : 0) +
          (a.ageDays || 0);
        const scoreB =
          (b.column === 'RESCATE' ? 100 : 0) +
          (b.source === 'biolab_lead' ? 40 : 0) +
          (b.tags.includes('Urgente') ? 20 : 0) +
          (b.ageDays || 0);
        return scoreB - scoreA || (b.date || '').localeCompare(a.date || '');
      });
    }
    return sorted;
  }, [visibleBaseCards, search, tagFilter, carrierFilter, sortBy]);

  const displayedColumns = useMemo(() => {
    if (viewMode === 'active') {
      return KANBAN_COLUMNS.filter((c) => c.id !== 'ENTREGADO' && c.id !== 'PERDIDO');
    }
    return KANBAN_COLUMNS;
  }, [viewMode]);

  const persistCardPatch = async (card, patch, toastMsg) => {
    setSavingId(card.id);
    try {
      const res = await fetch('/api/crm/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: card.id, source: card.source, ...patch }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error guardando en GCP PostgreSQL 17');

      if (card.source === 'dropi') {
        updateOrderCrm(card.id, patch);
      } else {
        setBiolabMeta((prev) => ({
          ...prev,
          [card.id]: {
            tags: patch.tags !== undefined ? patch.tags : prev[card.id]?.tags ?? card.tags.join(', '),
            estado_gestion:
              patch.estado_gestion !== undefined
                ? patch.estado_gestion
                : prev[card.id]?.estado_gestion ?? card.estado_gestion,
            historial_gestion:
              patch.historial_gestion !== undefined
                ? patch.historial_gestion
                : prev[card.id]?.historial_gestion ?? card.notes,
            archived: patch.archived !== undefined ? Boolean(patch.archived) : Boolean(prev[card.id]?.archived ?? card.archived),
          },
        }));
      }

      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast('⚠️ ' + err.message);
    } finally {
      setSavingId('');
    }
  };

  const handleMoveColumn = async (card, targetColId) => {
    if (card.column === targetColId) return;
    await persistCardPatch(
      card,
      { estado_gestion: `KANBAN:${targetColId}` },
      `✓ #${card.id} movido a ${COL_MAP[targetColId]?.title}`
    );
    if (editingCard?.uid === card.uid) {
      setEditingCard((prev) => (prev ? { ...prev, column: targetColId } : null));
    }
  };

  const handleToggleTag = async (card, tagId) => {
    const exists = card.tags.some((t) => t.toLowerCase() === tagId.toLowerCase());
    const nextTags = exists
      ? card.tags.filter((t) => t.toLowerCase() !== tagId.toLowerCase())
      : [...card.tags, tagId];
    const tagsStr = nextTags.join(', ');
    await persistCardPatch(card, { tags: tagsStr }, `🏷️ Etiqueta ${exists ? 'quitada' : 'agregada'}: ${tagId}`);
    if (editingCard?.uid === card.uid) {
      setEditingCard((prev) => (prev ? { ...prev, tags: nextTags } : null));
    }
  };

  const handleSaveNote = async () => {
    if (!editingCard || !noteInput.trim()) return;
    const stamp = new Date().toLocaleString('es-CO', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const merged = editingCard.notes
      ? `${editingCard.notes}\n[${stamp}] ${noteInput.trim()}`
      : `[${stamp}] ${noteInput.trim()}`;
    await persistCardPatch(editingCard, { historial_gestion: merged }, '📝 Nota guardada en GCP PostgreSQL 17');
    setEditingCard((prev) => (prev ? { ...prev, notes: merged } : null));
    setNoteInput('');
  };

  const handleToggleArchive = async (card, nextArchived) => {
    if (card.source === 'dropi') return;
    await persistCardPatch(
      card,
      { archived: nextArchived },
      nextArchived ? `🗄️ #${card.id} archivado` : `↩️ #${card.id} restaurado al tablero`
    );
    setEditingCard(null);
  };

  const handleSendTelegram = async (card) => {
    setSavingId(card.id);
    try {
      const event = card.source === 'biolab_lead' ? 'lead' : 'order';
      const payload = card.rawBiolab || {
        order_code: card.id,
        customer_name: card.name,
        customer_phone: card.phone,
        city: card.city,
        address: card.address,
        total_cop: card.total,
      };
      const res = await fetch('/api/salvaorden/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, payload }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error enviando a Telegram');
      showToast(`🤖 ${card.id} enviado a @SalvaOrdenMcpBot (Huella + Cotización)`);
    } catch (err) {
      showToast('⚠️ ' + err.message);
    } finally {
      setSavingId('');
    }
  };

  const onDropColumn = (colId) => {
    if (!dragCardKey) return;
    const card = allCards.find((c) => c.uid === dragCardKey);
    setDragCardKey(null);
    if (card) handleMoveColumn(card, colId);
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed bottom-24 right-6 z-50 bg-[#0F172A] border border-[#14B8A6] text-white px-4 py-3 rounded-xl shadow-2xl text-xs font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#14B8A6] animate-pulse" />
          {toast}
        </div>
      )}

      {/* HEADER CRM KANBAN */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#14B8A6]/15 text-[#14B8A6] border border-[#14B8A6]/30">
              CRM Kanban · Tiempo Real
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {filteredCards.length} tarjetas activas · Deduplicación inteligente
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Tablero Kanban de Pedidos, Leads &amp; Etiquetas
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Arrastra tarjetas entre etapas, etiqueta pedidos o leads BioLab y envía plantillas WhatsApp o Telegram. Todo persiste en GCP PostgreSQL 17.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => syncFromDropiMCP(85)}
            disabled={syncingDropi}
            className="px-3.5 py-2 rounded-xl bg-[#14B8A6] hover:bg-[#0d9488] text-slate-950 hover:text-white font-extrabold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
          >
            <span className={`material-symbols-outlined text-base ${syncingDropi ? 'animate-spin' : ''}`}>sync</span>
            {syncingDropi ? 'Sincronizando...' : 'Sync Dropi MCP'}
          </button>
          <button
            onClick={loadBiolab}
            disabled={loadingBiolab}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <span className="material-symbols-outlined text-base">refresh</span>
            Refrescar BioLab
          </button>
        </div>
      </div>

      {/* STRIP KPI ACCIONABLE */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          onClick={() => setViewMode('active')}
          className="text-left bg-[#0F172A] border border-amber-500/30 hover:border-amber-400 rounded-xl p-3.5 transition cursor-pointer"
        >
          <div className="text-[10px] font-mono uppercase text-amber-300 font-bold">⚡ Por Confirmar (BioLab)</div>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-xl font-black text-white">{kpis.nuevosCount}</span>
            <span className="text-xs font-mono font-bold text-amber-300">{fmt(kpis.nuevosTotal)}</span>
          </div>
        </button>

        <button
          onClick={() => setViewMode('active')}
          className={`text-left bg-[#0F172A] border rounded-xl p-3.5 transition cursor-pointer ${
            kpis.rescateCount > 0 ? 'border-rose-500/60 hover:border-rose-400' : 'border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="text-[10px] font-mono uppercase text-rose-400 font-bold">🚨 Rescate Urgente</div>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-xl font-black text-white">{kpis.rescateCount}</span>
            <span className="text-xs font-mono font-bold text-rose-300">{fmt(kpis.rescateTotal)}</span>
          </div>
        </button>

        <button
          onClick={() => setViewMode('active')}
          className="text-left bg-[#0F172A] border border-sky-500/30 hover:border-sky-400 rounded-xl p-3.5 transition cursor-pointer"
        >
          <div className="text-[10px] font-mono uppercase text-sky-300 font-bold">🚚 Bodega + En Tránsito</div>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-xl font-black text-white">{kpis.cursoCount}</span>
            <span className="text-xs font-mono font-bold text-sky-300">{fmt(kpis.cursoTotal)}</span>
          </div>
        </button>

        <button
          onClick={() => setViewMode('all')}
          className="text-left bg-[#0F172A] border border-emerald-500/30 hover:border-emerald-400 rounded-xl p-3.5 transition cursor-pointer"
        >
          <div className="text-[10px] font-mono uppercase text-emerald-300 font-bold">
            ✅ Entregados ({kpis.deliveryRate}%)
          </div>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-xl font-black text-white">{kpis.entregadoCount}</span>
            <span className="text-xs font-mono font-bold text-emerald-400">{fmt(kpis.entregadoTotal)}</span>
          </div>
        </button>
      </div>

      {/* BARRA DE CONTROLES + VISTAS + FILTROS */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center">
          <div className="relative flex-1">
            <span className="material-symbols-outlined text-slate-500 text-base absolute left-3 top-2.5">search</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, celular, ciudad, dirección, guía, notas o #ID..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-[#14B8A6] text-white rounded-xl pl-9 pr-4 py-2 text-xs focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selector de vista */}
            <div className="flex bg-slate-950 border border-slate-800 rounded-xl p-0.5 text-[11px] font-bold">
              <button
                onClick={() => setViewMode('active')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'active' ? 'bg-[#14B8A6] text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                🎯 Activos (4 cols)
              </button>
              <button
                onClick={() => setViewMode('all')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'all' ? 'bg-[#14B8A6] text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                📊 Completo (6 cols)
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'table' ? 'bg-[#14B8A6] text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                📋 Lista Rápida
              </button>
            </div>

            <select
              value={carrierFilter}
              onChange={(e) => setCarrierFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              {carriers.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL' ? '🚚 Transportadoras' : c}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <option value="urgency">🔥 Orden: Urgencia</option>
              <option value="recent">🕒 Orden: Más recientes</option>
              <option value="value">💰 Orden: Mayor valor</option>
            </select>
          </div>
        </div>

        {/* Píldoras de etiquetas + toggles de deduplicación/archivo */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setTagFilter('ALL')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                tagFilter === 'ALL'
                  ? 'bg-[#14B8A6] text-slate-950 border-[#14B8A6]'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Todas las etiquetas
            </button>
            {CRM_TAGS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTagFilter(tagFilter === t.id ? 'ALL' : t.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  tagFilter === t.id ? 'ring-2 ring-white ' + t.cls : t.cls + ' opacity-80 hover:opacity-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setShowSynced((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                showSynced
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
              title="Oculta pedidos/leads de BioLab que ya fueron montados en Dropi"
            >
              {showSynced ? `👁️ Mostrando ya en Dropi (${syncedCount})` : `✅ Ya en Dropi ocultos (${syncedCount})`}
            </button>
            <button
              onClick={() => setShowArchived((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                showArchived
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
              title="Mostrar/ocultar pruebas (test) y leads archivados"
            >
              {showArchived ? `👁️ Archivados/Test (${archivedCount})` : `🗄️ Archivados/Test (${archivedCount})`}
            </button>
          </div>
        </div>
      </div>

      {/* VISTA TABLA RÁPIDA vs KANBAN (4 COLS GRID o 6 COLS SCROLL) */}
      {viewMode === 'table' ? (
        <div className="bg-[#0F172A] border border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-3">ID / Edad</th>
                <th className="py-3 px-3">Cliente</th>
                <th className="py-3 px-3">Ciudad / Dir.</th>
                <th className="py-3 px-3">Etapa</th>
                <th className="py-3 px-3">Transportadora / Guía</th>
                <th className="py-3 px-3 text-right">Valor</th>
                <th className="py-3 px-3">Etiquetas</th>
                <th className="py-3 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredCards.slice(0, 120).map((card) => {
                const colMeta = COL_MAP[card.column];
                const waUrl = buildWaHref(card.phone, buildTemplateText(card, defaultTemplateForColumn(card.column)));
                return (
                  <tr
                    key={card.uid}
                    onClick={() => openModal(card)}
                    className="hover:bg-slate-900/70 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-3 font-mono">
                      <div className="font-bold text-[#14B8A6]">#{card.id}</div>
                      <div className="text-[10px] text-slate-400">
                        {card.ageDays !== null ? (card.ageDays === 0 ? 'Hoy' : `${card.ageDays}d`) : card.date}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-white">{card.name}</div>
                      <div className="text-[10px] text-slate-400">{card.phone || 'Sin cel'}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[200px]">
                      <div className="text-slate-200 truncate">{card.city}</div>
                      {card.address && <div className="text-[10px] text-slate-500 truncate">{card.address}</div>}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${colMeta?.badge || ''}`}>
                        {colMeta?.title}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-300">{card.carrier}</div>
                      <div className="text-[10px] text-slate-500 font-mono">{card.guide || card.status}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                      {fmt(card.total)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap gap-1 max-w-[170px]">
                        {card.tags.map((t) => (
                          <span key={t} className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${tagStyle(t)}`}>
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 text-[10px] font-bold"
                          >
                            WA
                          </a>
                        )}
                        {card.source !== 'dropi' && (
                          <button
                            onClick={() => handleSendTelegram(card)}
                            disabled={savingId === card.id}
                            className="px-2 py-1 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 text-[10px] font-bold cursor-pointer"
                          >
                            TG
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredCards.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-10 text-slate-500">
                    Sin tarjetas que coincidan con los filtros actuales.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className={
            viewMode === 'active'
              ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start'
              : 'flex gap-4 overflow-x-auto pb-4 items-start'
          }
        >
          {displayedColumns.map((col) => {
            const cards = filteredCards.filter((c) => c.column === col.id);
            const colTotal = cards.reduce((acc, c) => acc + (c.total || 0), 0);
            const isClosedCol = col.id === 'ENTREGADO' || col.id === 'PERDIDO';

            return (
              <div
                key={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDropColumn(col.id)}
                className={`${
                  viewMode === 'all' ? 'min-w-[295px] max-w-[305px] flex-shrink-0' : 'w-full'
                } bg-[#0F172A] border ${col.border} rounded-2xl flex flex-col max-h-[72vh]`}
              >
                {/* Column Header */}
                <div className="p-3.5 border-b border-slate-800/80 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${col.dot}`} />
                      <h2 className="text-xs font-extrabold text-white uppercase tracking-wide">{col.title}</h2>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {col.subtitle} · <strong className="text-slate-300">{fmt(colTotal)}</strong>
                    </p>
                  </div>
                  <span className={`text-xs font-mono font-black px-2 py-0.5 rounded-lg ${col.badge}`}>
                    {cards.length}
                  </span>
                </div>

                {/* Cards List */}
                <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
                  {cards.slice(0, 50).map((card) => {
                    const tplId = defaultTemplateForColumn(card.column);
                    const waUrl = buildWaHref(card.phone, buildTemplateText(card, tplId));
                    const isAgedUrgent = !isClosedCol && card.ageDays !== null && card.ageDays >= 3;
                    const lastNoteLine = card.notes ? card.notes.split('\n').filter(Boolean).pop() : '';

                    return (
                      <div
                        key={card.uid}
                        draggable
                        onDragStart={() => setDragCardKey(card.uid)}
                        onClick={() => openModal(card)}
                        className={`bg-slate-950/90 hover:bg-slate-900 border border-slate-800 border-l-4 ${col.leftBorder} hover:border-r-[#14B8A6]/50 hover:border-y-[#14B8A6]/50 rounded-xl p-3 space-y-1.5 cursor-pointer transition shadow-sm`}
                      >
                        {/* Top metadata */}
                        <div className="flex items-center justify-between gap-1 text-[10px]">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-mono font-bold text-[#14B8A6] truncate">#{card.id}</span>
                            {card.isTest && (
                              <span className="px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[9px]">
                                🧪 Test
                              </span>
                            )}
                            {card.matchedDropiId && (
                              <span className="px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[9px]">
                                ✅ #{card.matchedDropiId}
                              </span>
                            )}
                          </div>
                          <span
                            className={`font-mono px-1.5 py-0.5 rounded text-[9px] font-bold flex-shrink-0 ${
                              isAgedUrgent
                                ? 'bg-rose-500/20 text-rose-300'
                                : isClosedCol
                                ? 'text-slate-400'
                                : card.ageDays === 0
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {isClosedCol
                              ? card.date
                              : card.ageDays === null
                              ? card.date
                              : card.ageDays === 0
                              ? 'Hoy'
                              : isAgedUrgent
                              ? `🔴 ${card.ageDays}d`
                              : `${card.ageDays}d`}
                          </span>
                        </div>

                        {/* Customer + Copy Phone */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-extrabold text-white leading-snug truncate">{card.name}</div>
                          {card.phone && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                copyChip(card.phone, 'Celular');
                              }}
                              className="text-[10px] font-mono text-slate-400 hover:text-[#14B8A6] flex-shrink-0 cursor-pointer"
                              title="Copiar celular"
                            >
                              📞 {normPhone10(card.phone)}
                            </button>
                          )}
                        </div>

                        {/* City & Total */}
                        <div className="text-[11px] text-slate-300 flex items-center justify-between">
                          <span className="truncate">📍 {card.city}</span>
                          <span className="font-mono font-bold text-emerald-400 ml-2">{fmt(card.total)}</span>
                        </div>

                        {/* Carrier / Status / Guide */}
                        <div className="text-[10px] text-slate-400 flex items-center justify-between gap-1">
                          <span className="truncate">
                            🚚 {card.carrier} · <span className="text-slate-300">{card.status}</span>
                          </span>
                          {card.guide && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                copyChip(card.guide, 'Guía');
                              }}
                              className="font-mono text-[9px] text-sky-300 hover:text-white bg-sky-500/10 px-1.5 py-0.5 rounded flex-shrink-0 cursor-pointer"
                              title="Copiar número de guía"
                            >
                              📋 {card.guide.slice(-6)}
                            </button>
                          )}
                        </div>

                        {/* Inline Note preview */}
                        {lastNoteLine && (
                          <div className="text-[10px] text-amber-200/80 bg-amber-500/5 border border-amber-500/20 rounded-md px-2 py-1 truncate">
                            📝 {lastNoteLine}
                          </div>
                        )}

                        {/* Tags */}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {card.tags.map((t) => (
                            <span
                              key={t}
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md border ${tagStyle(t)}`}
                            >
                              {t}
                            </span>
                          ))}
                        </div>

                        {/* Quick Actions */}
                        <div className="flex gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex-1 py-1.5 px-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold text-center transition"
                            >
                              📲 WA
                            </a>
                          )}
                          {card.source !== 'dropi' ? (
                            <>
                              <button
                                onClick={() => handleSendTelegram(card)}
                                disabled={savingId === card.id}
                                className="flex-1 py-1.5 px-2 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/40 text-violet-200 text-[10px] font-bold transition cursor-pointer"
                              >
                                {savingId === card.id ? '...' : '🤖 Telegram'}
                              </button>
                              <button
                                onClick={() => handleToggleArchive(card, !card.archived)}
                                disabled={savingId === card.id}
                                className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] font-bold transition cursor-pointer"
                                title={card.archived ? 'Restaurar' : 'Archivar'}
                              >
                                {card.archived ? '↩️' : '🗄️'}
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={() => openModal(card)}
                              className="flex-1 py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] font-bold transition cursor-pointer"
                            >
                              🏷️ Gestionar
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {cards.length === 0 && (
                    <div className="text-[11px] text-slate-500 text-center py-8 border border-dashed border-slate-800 rounded-xl">
                      Sin pedidos en esta columna
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL DETALLE + ETIQUETAS + MOVER ETAPA + NOTAS + PLANTILLAS WHATSAPP */}
      {editingCard && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingCard(null)}
        >
          <div
            className="bg-[#0F172A] border border-slate-700 rounded-2xl max-w-xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-[#14B8A6]">#{editingCard.id}</span>
                  {editingCard.ageDays !== null && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {editingCard.ageDays === 0 ? 'Hoy' : `Hace ${editingCard.ageDays}d`}
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-extrabold text-white mt-0.5">{editingCard.name}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                  <button
                    onClick={() => copyChip(editingCard.phone, 'Celular')}
                    className="hover:text-[#14B8A6] cursor-pointer"
                  >
                    📱 {editingCard.phone || 'Sin teléfono'} 📋
                  </button>
                  <span>·</span>
                  <span>📍 {editingCard.city}</span>
                  <span>·</span>
                  <strong className="text-emerald-400">{fmt(editingCard.total)}</strong>
                </div>
              </div>
              <button
                onClick={() => setEditingCard(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span>
                  🚚 <strong>Transportadora:</strong> {editingCard.carrier}
                </span>
                {editingCard.guide && (
                  <button
                    onClick={() => copyChip(editingCard.guide, 'Guía')}
                    className="font-mono text-[11px] text-sky-300 hover:text-white bg-sky-500/10 px-2 py-0.5 rounded cursor-pointer"
                  >
                    Guía: {editingCard.guide} 📋
                  </button>
                )}
              </div>
              <div>
                📌 <strong>Estado:</strong> {editingCard.status}
              </div>
              {editingCard.address && (
                <div>
                  🏠 <strong>Dirección:</strong> {editingCard.address}
                </div>
              )}
            </div>

            {/* Mover columna con 1 clic (Dropi + BioLab) */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono uppercase text-slate-400">
                Etapa Kanban (guarda en GCP PostgreSQL 17)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {KANBAN_COLUMNS.map((c) => (
                  <button
                    key={c.id}
                    disabled={savingId === editingCard.id}
                    onClick={() => handleMoveColumn(editingCard, c.id)}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      editingCard.column === c.id
                        ? 'bg-[#14B8A6] text-slate-950 border-[#14B8A6]'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            </div>

            {/* Etiquetas de color (Dropi + BioLab) */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono uppercase text-slate-400">Etiquetas rápidas (1 clic)</label>
              <div className="flex flex-wrap gap-2">
                {CRM_TAGS.map((t) => {
                  const active = editingCard.tags.some((x) => x.toLowerCase() === t.id.toLowerCase());
                  return (
                    <button
                      key={t.id}
                      disabled={savingId === editingCard.id}
                      onClick={() => handleToggleTag(editingCard, t.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                        active ? 'ring-2 ring-white ' + t.cls : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notas (Dropi + BioLab) */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono uppercase text-slate-400">Historial / Notas de Gestión</label>
              {editingCard.notes && (
                <pre className="whitespace-pre-wrap text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-xl p-3 font-sans max-h-32 overflow-y-auto">
                  {editingCard.notes}
                </pre>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Ej: Cliente confirmó entrega mañana 2pm..."
                  className="flex-1 bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#14B8A6]"
                />
                <button
                  onClick={handleSaveNote}
                  disabled={savingId === editingCard.id || !noteInput.trim()}
                  className="px-4 py-2 rounded-xl bg-[#14B8A6] text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
                >
                  Guardar
                </button>
              </div>
            </div>

            {/* Plantillas inteligentes de WhatsApp */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <label className="text-[11px] font-mono uppercase text-slate-400">Plantilla WhatsApp (1 clic)</label>
              <div className="flex flex-wrap gap-1.5">
                {WA_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => {
                      setWaTpl(tpl.id);
                      setWaCustomMsg(buildTemplateText(editingCard, tpl.id));
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      waTpl === tpl.id
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={waCustomMsg}
                onChange={(e) => setWaCustomMsg(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-slate-200 rounded-xl p-2.5 text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>

            {editingCard.source !== 'dropi' && (
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleSendTelegram(editingCard)}
                  disabled={savingId === editingCard.id}
                  className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs cursor-pointer"
                >
                  🤖 Enviar a @SalvaOrdenMcpBot (Huella + Cotizar)
                </button>
                <button
                  onClick={() => handleToggleArchive(editingCard, !editingCard.archived)}
                  disabled={savingId === editingCard.id}
                  className="px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold text-xs cursor-pointer"
                >
                  {editingCard.archived ? '↩️ Restaurar al tablero' : '🗄️ Archivar / Descartar'}
                </button>
              </div>
            )}

            <div className="flex gap-2 pt-2 border-t border-slate-800">
              {buildWaHref(editingCard.phone, waCustomMsg) && (
                <a
                  href={buildWaHref(editingCard.phone, waCustomMsg)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center transition"
                >
                  📲 Enviar por WhatsApp Business
                </a>
              )}
              <button
                onClick={() => setEditingCard(null)}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
