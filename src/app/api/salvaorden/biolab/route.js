// API Route — servidor Next.js
// GET /api/salvaorden/biolab
// Lee en vivo pedidos nuevos y carritos abandonados (leads) de biolab.avipetapp.com
// y los enriquece con estado Kanban/etiquetas/notas/archivo desde GCP PostgreSQL 17.

import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const baseUrl = process.env.BIOLAB_PANEL_URL || 'https://biolab.avipetapp.com/biolab/pedidos';
    const pin = process.env.BIOLAB_PANEL_PIN || '2026';
    const url = `${baseUrl}?pin=${encodeURIComponent(pin)}&format=json`;

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: `BioLab HTTP ${res.status}` }, { status: 502 });
    }
    const data = await res.json();

    const crmMeta = {};
    try {
      const { rows } = await query(
        'SELECT id, tags, estado_gestion, historial_gestion, archived FROM crm_lead_cards'
      );
      for (const r of rows || []) {
        crmMeta[String(r.id)] = {
          tags: r.tags || '',
          estado_gestion: r.estado_gestion || '',
          historial_gestion: r.historial_gestion || '',
          archived: Boolean(r.archived),
        };
      }
    } catch (dbErr) {
      console.warn('[NODIA OPS] crm_lead_cards fallback:', dbErr.message);
    }

    return NextResponse.json({
      ok: true,
      today_orders: data.today_orders || 0,
      total_orders: data.total_orders || 0,
      orders: Array.isArray(data.orders) ? data.orders.slice(0, 40) : [],
      today_abandoned_checkouts: data.today_abandoned_checkouts || 0,
      total_abandoned_checkouts: data.total_abandoned_checkouts || 0,
      abandoned_checkouts: Array.isArray(data.abandoned_checkouts) ? data.abandoned_checkouts.slice(0, 40) : [],
      crmMeta,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[NODIA OPS] /api/salvaorden/biolab error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error leyendo BioLab' }, { status: 500 });
  }
}
