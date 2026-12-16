// API Route — servidor Next.js
// POST /api/salvaorden/telegram
// Proxy seguro hacia n8n SalvaOrden PRO (Huella Dropi + Cotización real + Telegram 1-Clic)

import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const event = body?.event === 'lead' ? 'lead' : 'order';
    const payload = body?.payload || {};

    const n8nUrl = process.env.N8N_BIOLAB_WEBHOOK_URL || 'https://n8n.avipetapp.com/webhook/biolab-evento';
    const secret = process.env.N8N_BIOLAB_WEBHOOK_SECRET || 'biolab-salvaorden-2026';

    const res = await fetch(n8nUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Biolab-Secret': secret,
      },
      body: JSON.stringify({ ...payload, event }),
      cache: 'no-store',
    });

    const text = await res.text();
    let parsed = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      return NextResponse.json({ ok: false, status: res.status, error: parsed }, { status: 502 });
    }

    return NextResponse.json({ ok: true, status: res.status, n8n: parsed });
  } catch (err) {
    console.error('[NODIA OPS] /api/salvaorden/telegram error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error enviando a Telegram n8n' }, { status: 500 });
  }
}
