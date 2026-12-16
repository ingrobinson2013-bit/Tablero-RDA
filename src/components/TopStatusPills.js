"use client";

import Link from 'next/link';
import { useMemo } from 'react';
import { useData } from '@/context/DataContext';

const normTxt = (s) =>
  String(s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

function fmtShortCop(v) {
  const num = Number(v || 0);
  if (num >= 1000000) return `$${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `$${Math.round(num / 1000)}k`;
  return `$${Math.round(num)}`;
}

export default function TopStatusPills() {
  const { loaded, loading, rawRows, metaData, metaAccount } = useData();

  const stats = useMemo(() => {
    const rows = Array.isArray(rawRows) ? rawRows : [];
    let rescateCount = 0;
    for (const r of rows) {
      const st = normTxt(r.estatus || r.status || '');
      const isClosed =
        st.includes('ENTREGADO') ||
        st.includes('DEVOLUCION') ||
        st.includes('DEVUELT') ||
        st === 'CANCELADO' ||
        st.includes('ANULAD') ||
        st.includes('RECHAZAD');
      if (isClosed) continue;
      if (
        st.includes('NOVEDAD') ||
        st.includes('OFICINA') ||
        st.includes('RECLAME') ||
        st.includes('SIN MOVIMIENTO')
      ) {
        rescateCount += 1;
      }
    }
    return { totalOrders: rows.length, rescateCount };
  }, [rawRows]);

  // Meta status
  let metaDot = 'bg-slate-400';
  let metaLabel = 'Sin conectar';
  if (metaAccount) {
    if (metaAccount.status === 1 && Number(metaData?.spend || 0) > 0) {
      metaDot = 'bg-emerald-500';
      metaLabel = `Activa · ${fmtShortCop(metaData.spend)}`;
    } else if (metaAccount.status && metaAccount.status !== 1) {
      metaDot = 'bg-amber-500';
      const stShort = metaAccount.statusLabel === 'PAGO PENDIENTE' ? 'Pausada' : metaAccount.statusLabel;
      metaLabel = `${metaAccount.name} · ${stShort}`;
    } else {
      metaDot = 'bg-emerald-500';
      metaLabel = `${metaAccount.name} · Sin gasto`;
    }
  }

  // DB status
  let dbDot = 'bg-slate-400';
  let dbLabel = 'En espera';
  if (loading) {
    dbDot = 'bg-amber-500 animate-pulse';
    dbLabel = 'Cargando...';
  } else if (loaded) {
    dbDot = 'bg-emerald-500';
    dbLabel = `${stats.totalOrders} órdenes`;
  }

  // Logistics status
  let logDot = 'bg-slate-400';
  let logLabel = 'En espera';
  if (loaded) {
    if (stats.rescateCount > 0) {
      logDot = 'bg-rose-500 animate-pulse';
      logLabel = `${stats.rescateCount} en rescate`;
    } else {
      logDot = 'bg-emerald-500';
      logLabel = 'Al día';
    }
  }

  return (
    <div className="hidden lg:flex items-center gap-6 pr-6 border-r border-outline-variant">
      <Link href="/meta-ads" className="flex flex-col items-end hover:opacity-80 transition">
        <span className="text-[9px] font-label-mono uppercase text-outline">Meta API</span>
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${metaDot}`}></span>
          <span className="text-xs font-bold">{metaLabel}</span>
        </div>
      </Link>
      <Link href="/dashboard" className="flex flex-col items-end hover:opacity-80 transition">
        <span className="text-[9px] font-label-mono uppercase text-outline">GCP PG17</span>
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${dbDot}`}></span>
          <span className="text-xs font-bold">{dbLabel}</span>
        </div>
      </Link>
      <Link href="/crm" className="flex flex-col items-end hover:opacity-80 transition">
        <span className="text-[9px] font-label-mono uppercase text-outline">Logística</span>
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${logDot}`}></span>
          <span className="text-xs font-bold">{logLabel}</span>
        </div>
      </Link>
    </div>
  );
}
