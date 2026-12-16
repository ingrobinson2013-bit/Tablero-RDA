// API Route — servidor Next.js
// POST /api/crm/update
// Persiste cambios del CRM Kanban (estado_gestion, tags, historial_gestion, archived)
// en GCP PostgreSQL 17 tanto para dropi_orders como para BioLab/Leads (crm_lead_cards).

import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Falta id de orden' }, { status: 400 });
    }

    const source = String(body?.source || '').trim();
    const isBiolabCard =
      source === 'biolab_order' ||
      source === 'biolab_lead' ||
      id.startsWith('BIO-') ||
      id.startsWith('LEAD-');

    const hasTags = body.tags !== undefined;
    const hasEstado = body.estado_gestion !== undefined;
    const hasHistorial = body.historial_gestion !== undefined;
    const hasArchived = body.archived !== undefined;

    if (!hasTags && !hasEstado && !hasHistorial && !hasArchived) {
      return NextResponse.json({ ok: false, error: 'Nada para actualizar' }, { status: 400 });
    }

    const patch = {};
    if (hasTags) patch.tags = String(body.tags || '').trim();
    if (hasEstado) patch.estado_gestion = String(body.estado_gestion || '').trim();
    if (hasHistorial) patch.historial_gestion = String(body.historial_gestion || '').trim();
    if (hasArchived) patch.archived = Boolean(body.archived);

    if (isBiolabCard) {
      const { rows } = await query(
        `INSERT INTO crm_lead_cards (id, tags, estado_gestion, historial_gestion, archived, updated_at)
         VALUES (
           $1,
           CASE WHEN $2 THEN $3 ELSE '' END,
           CASE WHEN $4 THEN $5 ELSE '' END,
           CASE WHEN $6 THEN $7 ELSE '' END,
           CASE WHEN $8 THEN $9 ELSE FALSE END,
           now()
         )
         ON CONFLICT (id) DO UPDATE SET
           tags = CASE WHEN $2 THEN $3 ELSE crm_lead_cards.tags END,
           estado_gestion = CASE WHEN $4 THEN $5 ELSE crm_lead_cards.estado_gestion END,
           historial_gestion = CASE WHEN $6 THEN $7 ELSE crm_lead_cards.historial_gestion END,
           archived = CASE WHEN $8 THEN $9 ELSE crm_lead_cards.archived END,
           updated_at = now()
         RETURNING id, tags, estado_gestion, historial_gestion, archived`,
        [
          id,
          hasTags,
          patch.tags ?? '',
          hasEstado,
          patch.estado_gestion ?? '',
          hasHistorial,
          patch.historial_gestion ?? '',
          hasArchived,
          Boolean(patch.archived),
        ]
      );

      return NextResponse.json({ ok: true, id, target: 'crm_lead_cards', patch, record: rows[0] });
    }

    const dropiPatch = {};
    if (hasTags) dropiPatch.tags = patch.tags;
    if (hasEstado) dropiPatch.estado_gestion = patch.estado_gestion;
    if (hasHistorial) dropiPatch.historial_gestion = patch.historial_gestion;

    const entries = Object.entries(dropiPatch);
    if (entries.length === 0) {
      return NextResponse.json({ ok: false, error: 'Nada para actualizar en dropi_orders' }, { status: 400 });
    }

    const setClauses = entries.map(([col], idx) => `"${col}" = $${idx + 1}`);
    const params = entries.map(([, val]) => val);
    params.push(id);

    const { rows, rowCount } = await query(
      `UPDATE dropi_orders
       SET ${setClauses.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, tags, estado_gestion, historial_gestion`,
      params
    );

    if (rowCount === 0) {
      return NextResponse.json({ ok: false, error: 'Orden no encontrada' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id, target: 'dropi_orders', patch: dropiPatch, record: rows[0] });
  } catch (err) {
    console.error('[NODIA OPS] /api/crm/update error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error guardando CRM' }, { status: 500 });
  }
}
