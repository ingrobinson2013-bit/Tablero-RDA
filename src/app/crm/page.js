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

const KANBAN_COLUMNS = [
  { id: 'NUEVOS', title: 'Nuevos & Leads', subtitle: 'BioLab por confirmar', dot: 'bg-amber-400', border: 'border-amber-500/30', badge: 'bg-amber-500/15 text-amber-300' },
  { id: 'BODEGA', title: 'Bodega / Pendiente', subtitle: 'Alistando despacho', dot: 'bg-violet-400', border: 'border-violet-500/30', badge: 'bg-violet-500/15 text-violet-300' },
  { id: 'TRANSITO', title: 'En Tránsito / Reparto', subtitle: 'Camino al cliente', dot: 'bg-sky-400', border: 'border-sky-500/30', badge: 'bg-sky-500/15 text-sky-300' },
  { id: 'RESCATE', title: 'Novedad / Oficina / CAS', subtitle: 'Rescate urgente', dot: 'bg-rose-500', border: 'border-rose-500/40', badge: 'bg-rose-500/15 text-rose-300' },
  { id: 'ENTREGADO', title: 'Entregados', subtitle: 'Dinero seguro', dot: 'bg-emerald-400', border: 'border-emerald-500/30', badge: 'bg-emerald-500/15 text-emerald-300' },
  { id: 'PERDIDO', title: 'Devuelto / Cancelado', subtitle: 'Cerrados sin entrega', dot: 'bg-slate-500', border: 'border-slate-700', badge: 'bg-slate-800 text-slate-300' },
];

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
    if (KANBAN_COLUMNS.some((c) => c.id === col)) return col;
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

function buildWaUrl(card) {
  const digits = String(card.phone || '').replace(/\D/g, '');
  if (!digits) return '';
  const waPhone = digits.startsWith('57') && digits.length >= 12 ? digits : digits.length === 10 && digits.startsWith('3') ? '57' + digits : digits;
  const firstName = String(card.name || 'Cliente').trim().split(/\s+/)[0];
  let text = `Hola ${firstName} 🐾 Te escribimos de *AVIPET BioLab®* por tu pedido hacia ${card.city || 'tu ciudad'}.`;
  if (card.column === 'RESCATE') {
    text = `Hola ${firstName} 🐾 Te escribimos de *AVIPET BioLab®*: tu pedido con ${card.carrier || 'la transportadora'}${card.guide ? ' (guía ' + card.guide + ')' : ''} reporta *${card.status}* en ${card.city}. ¿Nos ayudas a confirmarlo hoy para evitar devolución?`;
  } else if (card.column === 'TRANSITO') {
    text = `Hola ${firstName} 🐾 ¡Buenas noticias de *AVIPET BioLab®*! Tu pedido con ${card.carrier || 'la transportadora'}${card.guide ? ' (guía ' + card.guide + ')' : ''} va en camino (${card.status}) hacia ${card.city}. Total: ${fmt(card.total)}.`;
  } else if (card.column === 'BODEGA' || card.column === 'NUEVOS') {
    text = `Hola ${firstName} 🐾 ¡Gracias por tu pedido en *AVIPET BioLab®*! Estamos alistando tu despacho hacia ${card.city}. ¿Nos confirmas que tu dirección está completa? Si prefieres pago anticipado te damos un bono especial de descuento.`;
  }
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
}

export default function CrmKanbanPage() {
  const { rawRows, syncingDropi, syncFromDropiMCP, updateOrderCrm } = useData();
  const [biolabItems, setBiolabItems] = useState([]);
  const [loadingBiolab, setLoadingBiolab] = useState(true);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [carrierFilter, setCarrierFilter] = useState('ALL');
  const [dragCardId, setDragCardId] = useState(null);
  const [editingCard, setEditingCard] = useState(null);
  const [noteInput, setNoteInput] = useState('');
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
        const orders = (data.orders || []).slice(0, 20).map((o) => ({
          id: o.order_code,
          source: 'biolab_order',
          column: 'NUEVOS',
          name: o.customer_name || 'Cliente BioLab',
          phone: o.customer_phone || '',
          city: o.city || 'Sin ciudad',
          carrier: 'BioLab Web',
          guide: '',
          total: Number(o.total_cop || 69900),
          status: 'PEDIDO WEB',
          date: o.created_at ? o.created_at.slice(0, 10) : '',
          tags: ['Contraentrega'],
          notes: o.address ? `${o.address}${o.neighborhood ? ' - ' + o.neighborhood : ''}` : '',
          rawBiolab: o,
        }));
        const leads = (data.abandoned_checkouts || []).slice(0, 15).map((l, idx) => ({
          id: `LEAD-${l.customer_phone || idx}`,
          source: 'biolab_lead',
          column: 'NUEVOS',
          name: l.customer_name || 'Lead Carrito',
          phone: l.customer_phone || '',
          city: l.city || 'Sin ciudad',
          carrier: 'Carrito',
          guide: '',
          total: l.bundle_id === '3_bolsas' ? 169900 : l.bundle_id === '2_bolsas' ? 124900 : 69900,
          status: 'CARRITO ABANDONADO',
          date: l.created_at ? l.created_at.slice(0, 10) : '',
          tags: ['Urgente'],
          notes: l.address || 'Falta confirmar dirección',
          rawBiolab: l,
        }));
        setBiolabItems([...orders, ...leads]);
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

  // Unificar órdenes Dropi (Supabase) + Pedidos/Leads BioLab en tarjetas Kanban
  const allCards = useMemo(() => {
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
      return {
        id,
        source: 'dropi',
        column: col,
        name: String(row['nombre cliente'] || 'Cliente'),
        phone: String(row.telefono || ''),
        city: String(row['ciudad destino'] || 'N/A'),
        carrier: String(row.transportadora || 'Sin courier'),
        guide: String(row['número guia'] || ''),
        total: Number(row['total de la orden'] || 0),
        status: String(row.estatus || ''),
        date: String(row.fecha || row['fecha de reporte'] || '').slice(0, 10),
        tags: autoTags,
        notes: String(row.historial_gestion || row.observación || ''),
        estado_gestion: String(row.estado_gestion || ''),
      };
    });

    // Ocultar pedidos BioLab cuyo celular ya tenga una orden Dropi creada hoy/reciente? No, los dejamos visibles con badge para trazabilidad completa
    return [...biolabItems, ...dropiCards];
  }, [rawRows, biolabItems]);

  const carriers = useMemo(() => {
    const set = new Set(allCards.map((c) => c.carrier).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [allCards]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCards.filter((c) => {
      if (tagFilter !== 'ALL' && !c.tags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())) return false;
      if (carrierFilter !== 'ALL' && c.carrier !== carrierFilter) return false;
      if (q) {
        const hay = `${c.id} ${c.name} ${c.phone} ${c.city} ${c.guide} ${c.status} ${c.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allCards, search, tagFilter, carrierFilter]);

  const persistDropiPatch = async (cardId, patch, toastMsg) => {
    setSavingId(cardId);
    try {
      const res = await fetch('/api/crm/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cardId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error guardando en Supabase');
      updateOrderCrm(cardId, patch);
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast('⚠️ ' + err.message);
    } finally {
      setSavingId('');
    }
  };

  const handleMoveColumn = async (card, targetColId) => {
    if (card.source !== 'dropi') {
      showToast('ℹ️ Envía este pedido BioLab a Telegram para montarlo en Dropi y moverlo en el Kanban.');
      return;
    }
    if (card.column === targetColId) return;
    await persistDropiPatch(
      card.id,
      { estado_gestion: `KANBAN:${targetColId}` },
      `✓ #${card.id} movido a ${KANBAN_COLUMNS.find((c) => c.id === targetColId)?.title}`
    );
    if (editingCard?.id === card.id) {
      setEditingCard((prev) => (prev ? { ...prev, column: targetColId } : null));
    }
  };

  const handleToggleTag = async (card, tagId) => {
    if (card.source !== 'dropi') {
      showToast('ℹ️ Las etiquetas se guardan en Supabase para órdenes Dropi.');
      return;
    }
    const exists = card.tags.some((t) => t.toLowerCase() === tagId.toLowerCase());
    const nextTags = exists
      ? card.tags.filter((t) => t.toLowerCase() !== tagId.toLowerCase())
      : [...card.tags, tagId];
    const tagsStr = nextTags.join(', ');
    await persistDropiPatch(card.id, { tags: tagsStr }, `🏷️ Etiqueta ${exists ? 'quitada' : 'agregada'}: ${tagId}`);
    if (editingCard?.id === card.id) {
      setEditingCard((prev) => (prev ? { ...prev, tags: nextTags } : null));
    }
  };

  const handleSaveNote = async () => {
    if (!editingCard || editingCard.source !== 'dropi' || !noteInput.trim()) return;
    const stamp = new Date().toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const merged = editingCard.notes ? `${editingCard.notes}\n[${stamp}] ${noteInput.trim()}` : `[${stamp}] ${noteInput.trim()}`;
    await persistDropiPatch(editingCard.id, { historial_gestion: merged }, '📝 Nota guardada en Supabase');
    setEditingCard((prev) => (prev ? { ...prev, notes: merged } : null));
    setNoteInput('');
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
    if (!dragCardId) return;
    const card = allCards.find((c) => c.id === dragCardId);
    setDragCardId(null);
    if (card) handleMoveColumn(card, colId);
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div className="fixed bottom-24 right-6 z-50 bg-[#0F172A] border border-[#14B8A6] text-white px-4 py-3 rounded-xl shadow-2xl text-xs font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#14B8A6] animate-pulse" />
          {toast}
        </div>
      )}

      {/* HEADER CRM KANBAN */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#14B8A6]/15 text-[#14B8A6] border border-[#14B8A6]/30">
              CRM Kanban · Tiempo Real
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {filteredCards.length} tarjetas visibles
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Tablero Kanban de Pedidos, Leads &amp; Etiquetas
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Arrastra tarjetas entre etapas (o toca una tarjeta para etiquetar, dejar notas y enviar por WhatsApp / Telegram). Todo se guarda en tu Supabase.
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

      {/* BARRA DE FILTROS + ETIQUETAS */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <span className="material-symbols-outlined text-slate-500 text-base absolute left-3 top-2.5">search</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, celular, ciudad, guía o #ID..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-[#14B8A6] text-white rounded-xl pl-9 pr-4 py-2 text-xs focus:outline-none"
            />
          </div>
          <select
            value={carrierFilter}
            onChange={(e) => setCarrierFilter(e.target.value)}
            className="bg-slate-950 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
          >
            {carriers.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? '🚚 Todas las transportadoras' : c}
              </option>
            ))}
          </select>
        </div>

        {/* Píldoras de filtro por etiqueta */}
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
      </div>

      {/* TABLERO KANBAN HORIZONTAL */}
      <div className="flex gap-4 overflow-x-auto pb-4 items-start">
        {KANBAN_COLUMNS.map((col) => {
          const cards = filteredCards.filter((c) => c.column === col.id);
          const colTotal = cards.reduce((acc, c) => acc + (c.total || 0), 0);

          return (
            <div
              key={col.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDropColumn(col.id)}
              className={`min-w-[300px] max-w-[310px] flex-shrink-0 bg-[#0F172A] border ${col.border} rounded-2xl flex flex-col max-h-[70vh]`}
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
                {cards.slice(0, 40).map((card) => {
                  const waUrl = buildWaUrl(card);
                  return (
                    <div
                      key={`${card.source}-${card.id}`}
                      draggable={card.source === 'dropi'}
                      onDragStart={() => setDragCardId(card.id)}
                      onClick={() => {
                        setEditingCard(card);
                        setNoteInput('');
                      }}
                      className="bg-slate-950/90 hover:bg-slate-900 border border-slate-800 hover:border-[#14B8A6]/50 rounded-xl p-3 space-y-2 cursor-pointer transition shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-mono font-bold text-[#14B8A6] truncate">#{card.id}</span>
                        <span className="text-slate-400 font-mono">{card.date}</span>
                      </div>

                      <div className="text-xs font-extrabold text-white leading-snug">
                        {card.name}
                      </div>
                      <div className="text-[11px] text-slate-300 flex items-center justify-between">
                        <span className="truncate">📍 {card.city}</span>
                        <span className="font-mono font-bold text-emerald-400 ml-2">{fmt(card.total)}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        🚚 {card.carrier} · <span className="text-slate-300">{card.status}</span>
                      </div>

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
                          <button
                            onClick={() => handleSendTelegram(card)}
                            disabled={savingId === card.id}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/40 text-violet-200 text-[10px] font-bold transition cursor-pointer"
                          >
                            {savingId === card.id ? '...' : '🤖 Telegram'}
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              setEditingCard(card);
                              setNoteInput('');
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] font-bold transition cursor-pointer"
                          >
                            🏷️ Etiquetar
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

      {/* MODAL DETALLE + ETIQUETAS + MOVER ETAPA + NOTAS */}
      {editingCard && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingCard(null)}
        >
          <div
            className="bg-[#0F172A] border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <span className="text-xs font-mono font-bold text-[#14B8A6]">#{editingCard.id}</span>
                <h3 className="text-lg font-extrabold text-white">{editingCard.name}</h3>
                <p className="text-xs text-slate-400">
                  📱 {editingCard.phone || 'Sin teléfono'} · 📍 {editingCard.city} · {fmt(editingCard.total)}
                </p>
              </div>
              <button
                onClick={() => setEditingCard(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 space-y-1">
              <div>🚚 <strong>Transportadora:</strong> {editingCard.carrier} {editingCard.guide ? `· Guía ${editingCard.guide}` : ''}</div>
              <div>📌 <strong>Estado Dropi:</strong> {editingCard.status}</div>
            </div>

            {editingCard.source === 'dropi' ? (
              <>
                {/* Mover columna con 1 clic */}
                <div className="space-y-2">
                  <label className="text-[11px] font-mono uppercase text-slate-400">Etapa Kanban (guarda en Supabase)</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {KANBAN_COLUMNS.filter((c) => c.id !== 'NUEVOS').map((c) => (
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

                {/* Etiquetas de color */}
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

                {/* Notas */}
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
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                  Este registro proviene en vivo de <strong>biolab.avipetapp.com</strong>. Envíalo a Telegram para consultar su <strong>Huella Dropi + Cotización</strong> y montarlo en <strong>PENDIENTE</strong>.
                </p>
                <button
                  onClick={() => handleSendTelegram(editingCard)}
                  disabled={savingId === editingCard.id}
                  className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs cursor-pointer"
                >
                  🤖 Enviar a @SalvaOrdenMcpBot (Huella + Cotizar)
                </button>
              </div>
            )}

            <div className="flex gap-2 pt-2 border-t border-slate-800">
              {buildWaUrl(editingCard) && (
                <a
                  href={buildWaUrl(editingCard)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center transition"
                >
                  📲 Abrir WhatsApp Business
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
