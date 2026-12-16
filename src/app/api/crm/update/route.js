// API Route — servidor Next.js
// POST /api/crm/update
// Persiste cambios del CRM Kanban (estado_gestion, tags, historial_gestion) en GCP PostgreSQL 17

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

    const patch = {};
    if (body.tags !== undefined) patch.tags = String(body.tags || '').trim();
    if (body.estado_gestion !== undefined) patch.estado_gestion = String(body.estado_gestion || '').trim();
    if (body.historial_gestion !== undefined) patch.historial_gestion = String(body.historial_gestion || '').trim();

    const entries = Object.entries(patch);
    if (entries.length === 0) {
      return NextResponse.json({ ok: false, error: 'Nada para actualizar' }, { status: 400 });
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

    return NextResponse.json({ ok: true, id, patch, record: rows[0] });
  } catch (err) {
    console.error('[NODIA OPS] /api/crm/update error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error guardando CRM' }, { status: 500 });
  }
}
