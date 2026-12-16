// API Route — servidor Next.js
// POST / DELETE /api/update-novedad
// Actualiza historial_gestion/estado_gestion o elimina una orden en GCP PostgreSQL 17

import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const { id, historial_gestion, estado_gestion } = await request.json();

    if (!id) {
      return NextResponse.json({ error: 'Missing order ID' }, { status: 400 });
    }

    const { rows, rowCount } = await query(
      `UPDATE dropi_orders
       SET historial_gestion = $1,
           estado_gestion = $2
       WHERE id = $3
       RETURNING id, historial_gestion, estado_gestion`,
      [String(historial_gestion ?? ''), String(estado_gestion ?? ''), String(id).trim()]
    );

    if (rowCount === 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('[UPDATE NOVEDAD API] Exception:', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const { id } = await request.json();

    if (!id) {
      return NextResponse.json({ error: 'Missing order ID' }, { status: 400 });
    }

    const { rows, rowCount } = await query(
      `DELETE FROM dropi_orders WHERE id = $1 RETURNING id`,
      [String(id).trim()]
    );

    if (rowCount === 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error('[DELETE ORDER API] Exception:', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
