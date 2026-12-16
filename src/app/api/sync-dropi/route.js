// API Route — servidor Next.js
// POST /api/sync-dropi
// Sincroniza en vivo órdenes desde Dropi MCP (vía n8n) → Supabase dropi_orders
// Preserva historial_gestion, estado_gestion y campos financieros detallados existentes.

import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service env vars not set');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getWeekKey(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr.split('T')[0] + 'T12:00:00Z');
  if (isNaN(d.getTime())) return null;
  const tmp = new Date(d);
  tmp.setUTCDate(tmp.getUTCDate() + 3 - ((tmp.getUTCDay() + 6) % 7));
  const week1 = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 4));
  const weekNum = 1 + Math.round(((tmp - week1) / 86400000 - 3 + ((week1.getUTCDay() + 6) % 7)) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

function estimateQuantity(total) {
  const t = Number(total || 0);
  if (t >= 155000) return 3;
  if (t >= 110000) return 2;
  return 1;
}

export async function POST(request) {
  try {
    let days = 85;
    try {
      const body = await request.json();
      if (body?.days) days = Math.min(89, Math.max(7, Number(body.days)));
    } catch {
      // default days=85
    }

    const n8nUrl = process.env.N8N_DROPI_SYNC_URL || 'https://n8n.avipetapp.com/webhook/dropi-sync-orders';
    const secret = process.env.N8N_BIOLAB_WEBHOOK_SECRET || 'biolab-salvaorden-2026';

    const n8nRes = await fetch(n8nUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Biolab-Secret': secret,
      },
      body: JSON.stringify({ days }),
      cache: 'no-store',
    });

    if (!n8nRes.ok) {
      const errTxt = await n8nRes.text();
      return NextResponse.json(
        { ok: false, error: `n8n Dropi Sync HTTP ${n8nRes.status}: ${errTxt.slice(0, 200)}` },
        { status: 502 }
      );
    }

    const payload = await n8nRes.json();
    const mcpOrders = Array.isArray(payload?.orders) ? payload.orders : [];

    if (!mcpOrders.length) {
      return NextResponse.json({ ok: true, synced: 0, newOrders: 0, updatedOrders: 0, syncedAt: new Date().toISOString() });
    }

    const supabase = getServiceClient();
    const ids = mcpOrders.map((o) => String(o.order_id || o.id || '').trim()).filter(Boolean);

    // Leer filas existentes para no pisar datos financieros detallados ni comentarios de gestión
    const { data: existingRows, error: fetchErr } = await supabase
      .from('dropi_orders')
      .select('id, ganancia, precio_flete, precio_proveedor, precio_proveedor_x_cantidad, producto, sku, departamento_destino, direccion, novedad, historial_gestion, estado_gestion')
      .in('id', ids);

    if (fetchErr) {
      return NextResponse.json({ ok: false, error: fetchErr.message }, { status: 500 });
    }

    const existingMap = {};
    for (const row of existingRows || []) {
      existingMap[String(row.id)] = row;
    }

    const nowIso = new Date().toISOString();
    let newOrders = 0;
    let updatedOrders = 0;

    const records = mcpOrders
      .map((o) => {
        const id = String(o.order_id || o.id || '').trim();
        if (!id) return null;

        const prev = existingMap[id];
        if (prev) updatedOrders++;
        else newOrders++;

        const createdRaw = String(o.created_at || '');
        const fecha = createdRaw ? createdRaw.split('T')[0] : nowIso.split('T')[0];
        const hora = createdRaw && createdRaw.includes('T') ? createdRaw.split('T')[1].slice(0, 8) : '';
        const total = Number(o.total || 0);
        const qty = estimateQuantity(total);
        const defaultFlete = String(o.rate_type || '').toUpperCase().includes('SIN') ? 14610 : 17756;
        const defaultCogs = 17000 * qty;
        const estGanancia = Math.max(0, total - defaultCogs - defaultFlete);

        const base = {
          id,
          fecha_reporte: fecha,
          fecha,
          hora,
          week_key: getWeekKey(fecha),
          nombre_cliente: String(o.customer_name || ''),
          telefono: String(o.customer_phone || ''),
          numero_guia: String(o.tracking_code || ''),
          estatus: String(o.status || ''),
          tipo_envio: String(o.rate_type || 'CON RECAUDO'),
          ciudad_destino: String(o.city || ''),
          transportadora: String(o.shipping_company || ''),
          total_orden: total,
          uploaded_at: nowIso,
          upload_batch: `dropi-mcp-sync-${nowIso.slice(0, 10)}`,
        };

        if (prev) {
          // Mantener columnas enriquecidas del histórico si existen
          return {
            ...base,
            departamento_destino: prev.departamento_destino || '',
            direccion: prev.direccion || '',
            producto: prev.producto || 'AVIPET BioLab - Dermo & Gut Superboost',
            sku: prev.sku || 'BIO-DERMO-250G',
            precio_flete: Number(prev.precio_flete || 0) > 0 ? prev.precio_flete : defaultFlete,
            precio_proveedor: Number(prev.precio_proveedor || 0) > 0 ? prev.precio_proveedor : 17000,
            precio_proveedor_x_cantidad: Number(prev.precio_proveedor_x_cantidad || 0) > 0 ? prev.precio_proveedor_x_cantidad : defaultCogs,
            ganancia: Number(prev.ganancia || 0) > 0 ? prev.ganancia : estGanancia,
          };
        }

        return {
          ...base,
          producto_id: '2311549',
          sku: 'BIO-DERMO-250G',
          producto: 'AVIPET BioLab - Dermo & Gut Superboost',
          cantidad: qty,
          precio_proveedor: 17000,
          precio_proveedor_x_cantidad: defaultCogs,
          precio_flete: defaultFlete,
          ganancia: estGanancia,
          tienda: 'AVIPET BioLab',
        };
      })
      .filter(Boolean);

    const { error: upsertErr } = await supabase
      .from('dropi_orders')
      .upsert(records, { onConflict: 'id', ignoreDuplicates: false });

    if (upsertErr) {
      return NextResponse.json({ ok: false, error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      synced: records.length,
      newOrders,
      updatedOrders,
      syncedAt: nowIso,
    });
  } catch (err) {
    console.error('[NODIA OPS] /api/sync-dropi error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error sincronizando Dropi MCP' }, { status: 500 });
  }
}
