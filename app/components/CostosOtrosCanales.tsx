'use client';

import { useEffect, useState } from 'react';
import { leerFaltantes, marcarCargado, normalizar, POR_NOMBRE } from '@/lib/costosFaltantes';

// Costos que faltan en Local, Mayorista e Internacional (productos vendidos en 30 días sin costo). Esos canales no tienen
// pantalla propia: el costo se carga acá por nombre y queda en la pestaña costos_tienda (POST /api/tienda/costos), que
// es de donde lo toman la caja del local, el Excel mayorista y la tienda internacional cuando no tienen otro costo.
// Lo usan /rentabilidad-tienda/costos y /rentabilidad-meli/costos.
type Fila = { nombre: string; canales: string[]; ventas: number };
const entrada = 'rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-600';

function FilaFaltante({ f, onGuardado }: { f: Fila; onGuardado: () => void }) {
  const [valor, setValor] = useState('');
  const [estado, setEstado] = useState<'guardando' | 'error' | null>(null);
  const numero = Number(valor.replace(/\./g, '').replace(',', '.'));
  const vale = valor.trim() !== '' && numero > 0;

  async function guardar() {
    if (!vale) return;
    setEstado('guardando');
    const r = await fetch('/api/tienda/costos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ producto: f.nombre, costo: numero, desde: '' }),
    }).then((x) => x.json()).catch((e) => ({ error: String(e) }));
    if (r.error) return setEstado('error');
    marcarCargado(f.nombre);
    onGuardado();
  }

  return (
    <li className="py-2.5 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm truncate" title={f.nombre}>{f.nombre}</div>
        <div className="text-xs text-amber-300 truncate">
          {f.canales.join(' · ')} · {f.ventas} {f.ventas === 1 ? 'venta' : 'ventas'} en 30 días
        </div>
      </div>
      <span className="text-slate-500 text-sm">$</span>
      <input value={valor} onChange={(e) => { setValor(e.target.value); setEstado(null); }} onKeyDown={(e) => e.key === 'Enter' && guardar()}
        inputMode="decimal" placeholder="Sin costo" aria-label={`Costo de ${f.nombre}`}
        className={`${entrada} w-28 text-right tabular-nums ${valor ? '' : 'border-amber-700/60'}`} />
      <button onClick={guardar} disabled={!vale || estado === 'guardando'}
        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 px-3 py-1.5 text-sm text-white shrink-0 w-[4.5rem]">
        {estado === 'guardando' ? '…' : 'Guardar'}
      </button>
      {estado === 'error' && <span className="text-xs text-rose-400">Error</span>}
    </li>
  );
}

export default function CostosOtrosCanales() {
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [errores, setErrores] = useState<string[]>([]);
  const [cargados, setCargados] = useState(0);

  useEffect(() => {
    let vivo = true;
    leerFaltantes()
      .then((f) => {
        if (!vivo) return;
        const m = new Map<string, Fila>();
        for (const c of f.canales.filter((x) => POR_NOMBRE.includes(x.id))) {
          for (const i of c.items) {
            const k = normalizar(i.nombre);
            const fila = m.get(k) ?? { nombre: i.nombre, canales: [], ventas: 0 };
            fila.canales.push(c.nombre);
            fila.ventas += i.ventas;
            m.set(k, fila);
          }
        }
        setFilas([...m.values()].sort((a, b) => b.ventas - a.ventas || a.nombre.localeCompare(b.nombre)));
        setErrores(f.canales.filter((x) => POR_NOMBRE.includes(x.id) && x.error).map((x) => x.nombre));
      })
      .catch(() => vivo && setFilas([]));
    return () => {
      vivo = false;
    };
  }, []);

  // La sección aparece después de leer: si se llegó con #otros-canales (desde el aviso), bajar hasta ella.
  const hay = !!filas?.length;
  useEffect(() => {
    if (hay && location.hash === '#otros-canales') document.getElementById('otros-canales')?.scrollIntoView({ block: 'start' });
  }, [hay]);

  if (!filas || (!filas.length && !cargados && !errores.length)) return null;
  return (
    <section id="otros-canales" className="bg-slate-900 rounded-2xl border border-amber-700/40 p-4 sm:p-5 scroll-mt-48">
      <h2 className="text-sm font-semibold text-slate-200">
        Faltan en Local, Mayorista e Internacional{filas.length ? ` (${filas.length})` : ''}
      </h2>
      <p className="text-xs text-slate-500 mt-0.5 mb-3">
        Productos vendidos en los últimos 30 días que quedaron sin costo: cuentan costo $0 y el margen sale inflado. Poné el costo
        por unidad sin IVA; vale para todas las ventas con ese mismo nombre. El Local lo toma en unos 15 minutos; Mayorista e
        Internacional, dentro de la hora.
      </p>
      {filas.length ? (
        <ul className="divide-y divide-slate-800">
          {filas.map((f) => (
            <FilaFaltante key={f.nombre} f={f} onGuardado={() => { setFilas((l) => (l ?? []).filter((x) => x !== f)); setCargados((n) => n + 1); }} />
          ))}
        </ul>
      ) : (
        !errores.length && <p className="text-sm text-emerald-400">✅ Cargados. No falta ningún costo en estos canales.</p>
      )}
      {errores.length > 0 && <p className="text-xs text-rose-400 mt-2">No se pudo leer: {errores.join(', ')}.</p>}
    </section>
  );
}
