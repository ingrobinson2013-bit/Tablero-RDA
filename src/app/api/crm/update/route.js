// API Route — servidor Next.js
// POST /api/crm/update
// Persiste cambios del CRM Kanban (columna estado_gestion, etiquetas tags, notas historial_gestion) en Supabase dropi_orders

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

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ ok: false, error: 'Nada para actualizar' }, { status: 400 });
    }

    const supabase = getServiceClient();
    const { error } = await supabase
      .from('dropi_orders')
      .update(patch)
      .eq('id', id);

    if (error) {
      // Si historial_gestion/estado_gestion no existen como columna, reintentar solo con tags
      if (patch.tags !== undefined && Object.keys(patch).length > 1) {
        const retry = await supabase.from('dropi_orders').update({ tags: patch.tags }).eq('id', id);
        if (!retry.error) {
          return NextResponse.json({ ok: true, id, patch: { tags: patch.tags }, partial: true });
        }
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, id, patch });
  } catch (err) {
    console.error('[NODIA OPS] /api/crm/update error:', err);
    return NextResponse.json({ ok: false, error: err.message || 'Error guardando CRM' }, { status: 500 });
  }
}
