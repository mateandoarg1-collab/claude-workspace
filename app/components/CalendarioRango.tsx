'use client';

import { useEffect, useRef, useState } from 'react';

// Calendario de rango (Juampi, 3-dic-2026): se abre, primer clic = desde, segundo clic = hasta, y aplica solo.
// Para un solo día: clic dos veces en el mismo día. Fechas YYYY-MM-DD.

const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const mesDe = (d: string) => d.slice(0, 7);
const sumarMes = (m: string, n: number) => {
  const d = new Date(`${m}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

export default function CalendarioRango({ desde, hasta, activo, min = '2026-01-01', max, onChange }: {
  desde: string; hasta: string; activo: boolean; min?: string; max: string; onChange: (desde: string, hasta: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [mes, setMes] = useState(mesDe(hasta || max));
  const [inicio, setInicio] = useState<string | null>(null); // primer clic, esperando el segundo
  const [sobre, setSobre] = useState<string | null>(null);
  const [aLaIzq, setALaIzq] = useState(false); // si no hay lugar a la izquierda del botón, el calendario se abre hacia la derecha
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) { setAbierto(false); setInicio(null); } };
    document.addEventListener('mousedown', cerrar);
    return () => document.removeEventListener('mousedown', cerrar);
  }, [abierto]);

  function elegir(d: string) {
    if (!inicio) { setInicio(d); return; }
    const [a, b] = inicio <= d ? [inicio, d] : [d, inicio];
    setInicio(null);
    setAbierto(false);
    onChange(a, b);
  }

  // Grilla del mes, semanas de lunes a domingo.
  const primero = new Date(`${mes}-01T12:00:00Z`);
  const vacios = (primero.getUTCDay() + 6) % 7;
  const ultimo = new Date(Date.UTC(primero.getUTCFullYear(), primero.getUTCMonth() + 1, 0)).getUTCDate();
  const celdas: (string | null)[] = [...Array(vacios).fill(null), ...Array.from({ length: ultimo }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)];
  const nombreMes = primero.toLocaleDateString('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  // Lo que se pinta: mientras elige, del primer clic al día bajo el mouse; si no, el rango actual.
  const [selA, selB] = inicio ? [inicio, sobre ?? inicio].sort() : activo ? [desde, hasta] : ['', ''];

  return (
    <div className="relative" ref={caja}>
      <button
        onClick={(e) => { setALaIzq(e.currentTarget.getBoundingClientRect().right < 300); setAbierto(!abierto); setInicio(null); setMes(mesDe(hasta || max)); }}
        className={`px-3 py-1.5 text-sm rounded-md transition-colors ${activo ? 'bg-emerald-600 text-white' : 'border border-slate-800 text-slate-300 hover:text-white'}`}
      >
        📅 {activo ? (desde === hasta ? ddmm(desde) : `${ddmm(desde)} – ${ddmm(hasta)}`) : 'Elegir fechas'}
      </button>
      {abierto && (
        <div className={`absolute ${aLaIzq ? 'left-0' : 'right-0'} z-30 mt-2 w-72 rounded-xl border border-slate-800 bg-slate-900 p-3 shadow-xl`}>
          <div className="flex items-center justify-between mb-2">
            <button className="px-2 py-1 rounded text-slate-400 hover:text-white disabled:opacity-30" disabled={mes <= mesDe(min)} onClick={() => setMes(sumarMes(mes, -1))}>‹</button>
            <span className="text-sm font-medium">{nombreMes[0].toUpperCase() + nombreMes.slice(1)}</span>
            <button className="px-2 py-1 rounded text-slate-400 hover:text-white disabled:opacity-30" disabled={mes >= mesDe(max)} onClick={() => setMes(sumarMes(mes, 1))}>›</button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] text-slate-500 mb-1">{DIAS.map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm" onMouseLeave={() => setSobre(null)}>
            {celdas.map((d, i) => {
              if (!d) return <span key={i} />;
              const fuera = d < min || d > max;
              const extremo = d === selA || d === selB;
              const dentro = selA && d > selA && d < selB;
              return (
                <button key={d} disabled={fuera} onClick={() => elegir(d)} onMouseEnter={() => setSobre(d)}
                  className={`h-8 rounded-md tabular-nums ${fuera ? 'text-slate-700' : extremo ? 'bg-emerald-600 text-white' : dentro ? 'bg-emerald-500/20 text-emerald-200' : 'text-slate-200 hover:bg-slate-800'}`}>
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {inicio ? `Desde ${ddmm(inicio)}: tocá el último día (o el mismo para un solo día).` : 'Tocá el primer día y después el último.'}
          </p>
        </div>
      )}
    </div>
  );
}
