// API Route — servidor Next.js
// POST /api/upload  { records: [...], fileName }
// Inserta o actualiza lotes de órdenes Dropi en GCP PostgreSQL 17

import { NextResponse } from 'next/server';
import { upsertDropiOrders } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const { records, fileName } = await request.json();

    if (!records?.length) {
      return NextResponse.json({ error: 'No records provided' }, { status: 400 });
    }

    const gananciaRows = records.filter((r) => Number(r.ganancia || 0) > 0);
    console.log(
      `[NODIA OPS API] Recibidos ${records.length} records. Filas con ganancia > 0:`,
      gananciaRows.length
    );

    const { inserted, errors } = await upsertDropiOrders(records, { batchSize: 100 });

    if (errors.length > 0 && inserted === 0) {
      return NextResponse.json(
        { error: errors[0].error || 'Error guardando en GCP PostgreSQL', total: records.length, inserted, errors, fileName },
        { status: 500 }
      );
    }

    return NextResponse.json({
      total: records.length,
      inserted,
      errors,
      fileName,
    });
  } catch (err) {
    console.error('[NODIA OPS API] Upload Error:', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
