'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { leerFaltantes, POR_NOMBRE, type CanalFaltantes, type Faltantes } from '@/lib/costosFaltantes';

// Botón «Cargar costos» de las páginas de rentabilidad, con el aviso «Faltan X costos» de TODOS los canales (Juampi,
// 31-dic-2026). El número queda siempre en el botón; el cartel se puede cerrar y vuelve al otro día o cuando cambia
// la cantidad. Cada canal del cartel lleva a donde se cargan sus costos.
const K_CERRADO = 'costosAvisoCerrado';
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const donde = (c: CanalFaltantes) =>
  c.id === 'meli' ? '/rentabilidad-meli/costos' : POR_NOMBRE.includes(c.id) ? '/rentabilidad-tienda/costos#otros-canales' : '/rentabilidad-tienda/costos';

export default function BotonCostos({ href }: { href: string }) {
  const [f, setF] = useState<Faltantes | null>(null);
  const [cerrado, setCerrado] = useState(false);

  useEffect(() => {
    let vivo = true;
    leerFaltantes()
      .then((x) => {
        if (!vivo) return;
        setF(x);
        try { setCerrado(localStorage.getItem(K_CERRADO) === `${hoyAR()}|${x.total}`); } catch { /* modo privado */ }
      })
      .catch(() => { /* si falla, queda el botón solo */ });
    return () => {
      vivo = false;
    };
  }, []);

  const total = f?.total ?? 0;
  const con = (f?.canales ?? []).filter((c) => c.faltan > 0);
  const cerrar = () => {
    setCerrado(true);
    try { localStorage.setItem(K_CERRADO, `${hoyAR()}|${total}`); } catch { /* modo privado */ }
  };
  const frase = total === 1 ? 'Falta 1 costo' : `Faltan ${total} costos`;

  return (
    <div className="relative">
      <Link href={total > 0 && !con.some((c) => !POR_NOMBRE.includes(c.id)) ? '/rentabilidad-tienda/costos#otros-canales' : href}
        title={total > 0 ? `${frase}: ${con.map((c) => `${c.nombre} ${c.faltan}`).join(' · ')}` : undefined}
        className={`relative inline-flex items-center text-sm rounded-lg border bg-slate-900 px-3 py-1.5 text-slate-200 hover:border-emerald-600 hover:text-emerald-300 ${total > 0 ? 'border-amber-600/70' : 'border-slate-800'}`}>
        Cargar costos
        {total > 0 && (
          <span aria-label={frase}
            className="absolute -top-2 -right-2 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold leading-none ring-2 ring-slate-950">
            {total}
          </span>
        )}
      </Link>
      {total > 0 && !cerrado && (
        <div role="status"
          className="fixed inset-x-4 bottom-4 z-40 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-3 sm:w-80 rounded-xl border border-amber-600/60 bg-slate-900 shadow-2xl shadow-black/60 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-200">⚠️ {frase}</p>
              <p className="text-xs text-slate-400 mt-0.5">Esas ventas cuentan costo $0 y el margen sale inflado.</p>
            </div>
            <button onClick={cerrar} aria-label="Cerrar el aviso" className="-mt-1 -mr-1 px-1.5 text-lg leading-none text-slate-500 hover:text-slate-200">×</button>
          </div>
          <ul className="mt-2.5 divide-y divide-slate-800 border-t border-slate-800">
            {con.map((c) => (
              <li key={c.id}>
                <Link href={donde(c)} className="group flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-100 group-hover:text-emerald-300">{c.nombre}</div>
                    <div className="text-xs text-slate-500 truncate">{c.items.slice(0, 4).map((i) => i.nombre).join(', ')}</div>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-amber-300">{c.faltan}</span>
                  <span className="text-slate-500 group-hover:text-emerald-300">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
