// API Route — servidor Next.js
// GET /api/fetch
// Obtiene todos los registros desde GCP PostgreSQL 17 (tabla dropi_orders)

import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { rows } = await query(
      `SELECT *
       FROM dropi_orders
       ORDER BY fecha DESC NULLS LAST, uploaded_at DESC NULLS LAST
       LIMIT 100000`
    );

    let lastUpload = null;
    if (rows && rows.length > 0) {
      const latest = rows.reduce((acc, current) => {
        if (!current.uploaded_at) return acc;
        const currentObj = new Date(current.uploaded_at);
        return currentObj > acc ? currentObj : acc;
      }, new Date(0));
      if (latest.getTime() > 0) {
        lastUpload = latest.toISOString();
      }
    }

    return NextResponse.json({
      records: rows || [],
      lastUpload,
      source: 'gcp-postgres',
    });
  } catch (err) {
    console.error('[NODIA OPS API] Fetch Error:', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
