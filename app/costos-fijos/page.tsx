'use client';

import { useEffect, useState } from 'react';
import AppHeader from '../components/AppHeader';

// Costos fijos (Juampi, 4-dic-2026): embudo del mes. Ganancia variable de cada canal (la misma del Profit de
// /canales) → menos sueldos → menos otros fijos → resultado neto. Ver lib/costosFijos.ts.

type Grupo = { grupo: string; personas: number; total: number };
type Otro = { nombre: string; canal: string; mensual: number; monto: number; parcial: boolean; enSueldos: boolean };
type Fijos = {
  mes: string; total: number; totalSueldos: number; totalAlquileres: number; totalOtros: number; alquileres: Otro[]; otros: Otro[]; planillas: string[]; error?: string;
  sueldos: { titulo: string; grupos: Grupo[]; diferencial: number; mes: string; estimado: boolean; link: string } | null;
};
// eslint-friendly: respuesta de las APIs de rentabilidad (tienda/meli traen total; local/mayorista, ganancia y margen)
type Resp = { total?: { ganancia: number; venta: number }; ganancia?: number; margen?: number | null } | null;
type Canal = { id: string; nombre: string; url: (d: string, h: string) => string; leer: (j: Resp) => { ganancia: number; venta: number } | null };

const CANALES: Canal[] = [
  { id: 'tienda', nombre: 'Tienda online', url: (d, h) => `/api/tienda/rentabilidad?canal=online&desde=${d}&hasta=${h}`, leer: (j) => j?.total ? { ganancia: j.total.ganancia, venta: j.total.venta } : null },
  { id: 'meli', nombre: 'Mercado Libre', url: (d, h) => `/api/ml/rentabilidad?desde=${d}&hasta=${h}`, leer: (j) => j?.total ? { ganancia: j.total.ganancia, venta: j.total.venta } : null },
  { id: 'local', nombre: 'Local', url: (d, h) => `/api/rentabilidad/canal?canal=local&desde=${d}&hasta=${h}`, leer: (j) => j && typeof j.ganancia === 'number' ? { ganancia: j.ganancia, venta: j.margen ? j.ganancia / j.margen : 0 } : null },
  { id: 'mayorista', nombre: 'Mayorista', url: (d, h) => `/api/rentabilidad/canal?canal=mayorista&desde=${d}&hasta=${h}`, leer: (j) => j && typeof j.ganancia === 'number' ? { ganancia: j.ganancia, venta: j.margen ? j.ganancia / j.margen : 0 } : null },
];

const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const sumarMes = (m: string, n: number) => { const d = new Date(`${m}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const finDeMes = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
const nombreMes = (m: string) => { const t = new Date(`${m}-01T12:00:00Z`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' }); return t[0].toUpperCase() + t.slice(1); };
const $ = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('es-AR')}`;
const PRIMER_MES = '2026-10';

function Barra({ valor, max, color }: { valor: number; max: number; color: string }) {
  const w = max > 0 ? Math.min(100, (Math.abs(valor) / max) * 100) : 0;
  return <div className="h-2 rounded-full bg-slate-950 overflow-hidden"><div className={`h-full rounded-full ${color}`} style={{ width: `${w}%` }} /></div>;
}

export default function CostosFijos() {
  const actual = hoyAR().slice(0, 7);
  const [mes, setMes] = useState(sumarMes(actual, -1));
  const [fijos, setFijos] = useState<{ mes: string; data: Fijos | null }>({ mes: '', data: null });
  const [canales, setCanales] = useState<{ mes: string; data: Record<string, { ganancia: number; venta: number } | null | 'error'> }>({ mes: '', data: {} });
  const [recarga, setRecarga] = useState(0);
  const [link, setLink] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const m = mes;
    fetch(`/api/costos-fijos?mes=${m}&r=${recarga}`).then((r) => r.json()).then((j) => setFijos({ mes: m, data: j })).catch((e) => setFijos({ mes: m, data: { error: String(e) } as Fijos }));
    Promise.all(CANALES.map((c) => fetch(c.url(`${m}-01`, m === actual ? hoyAR() : finDeMes(m))).then((r) => r.json()).then((j) => c.leer(j) ?? 'error').catch(() => 'error' as const)))
      .then((vals) => setCanales({ mes: m, data: Object.fromEntries(CANALES.map((c, i) => [c.id, vals[i]])) }));
  }, [mes, recarga, actual]);

  const f = fijos.mes === mes ? fijos.data : null;
  const cs = canales.mes === mes ? canales.data : null;
  const filas = CANALES.map((c) => ({ ...c, v: cs?.[c.id] }));
  const listos = cs && filas.every((x) => x.v && x.v !== 'error');
  const gananciaVar = filas.reduce((s, x) => s + (x.v && x.v !== 'error' ? x.v.ganancia : 0), 0);
  const ventaTotal = filas.reduce((s, x) => s + (x.v && x.v !== 'error' ? x.v.venta : 0), 0);
  const resultado = gananciaVar - (f?.total ?? 0);
  const max = Math.max(gananciaVar, f?.total ?? 0, 1);
  const pct = (n: number) => (ventaTotal ? `${((n / ventaTotal) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%` : '');
  const enCurso = mes === actual;

  async function registrar() {
    setGuardando(true);
    const r = await fetch('/api/costos-fijos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mes, link }) })
      .then((x) => x.json()).catch((e) => ({ error: String(e) }));
    setGuardando(false);
    if (r.error) return alert(r.error);
    setLink('');
    setRecarga((n) => n + 1);
  }

  const caja = 'bg-slate-900 rounded-2xl border border-slate-800';
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader title="Costos fijos" subtitle="De la ganancia de los canales al resultado del mes" width="4xl" />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="flex items-center gap-2">
          <button className="rounded-lg border border-slate-800 px-3 py-1.5 text-slate-300 hover:text-white disabled:opacity-30" disabled={mes <= PRIMER_MES} onClick={() => setMes(sumarMes(mes, -1))}>‹</button>
          <h2 className="text-lg font-semibold min-w-44 text-center">{nombreMes(mes)}{enCurso ? ' (en curso)' : ''}</h2>
          <button className="rounded-lg border border-slate-800 px-3 py-1.5 text-slate-300 hover:text-white disabled:opacity-30" disabled={mes >= actual} onClick={() => setMes(sumarMes(mes, 1))}>›</button>
        </div>

        <section className={`${caja} p-4 sm:p-6 space-y-4`}>
          <div>
            <p className="text-xs uppercase text-slate-500 mb-2">Ganancia de cada canal (variable, después de pauta)</p>
            <div className="space-y-2">
              {filas.map((x) => (
                <div key={x.id} className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 text-sm">
                  <span className="text-slate-300">{x.nombre}</span>
                  {x.v && x.v !== 'error' ? <Barra valor={x.v.ganancia} max={max} color={x.v.ganancia < 0 ? 'bg-rose-500' : 'bg-emerald-500/70'} /> : <span />}
                  <span className="text-right tabular-nums">
                    {!cs ? '…' : x.v === 'error' || !x.v ? <span className="text-rose-400">no cargó</span> : $(x.v.ganancia)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 border-t border-slate-800 pt-3">
            <span className="font-semibold">Ganancia canales</span>
            <Barra valor={gananciaVar} max={max} color="bg-emerald-500" />
            <span className="text-right font-semibold tabular-nums">{listos ? $(gananciaVar) : '…'}<span className="block text-xs font-normal text-slate-500">{listos ? `${pct(gananciaVar)} de la venta` : ''}</span></span>
          </div>

          <div className="space-y-2 border-t border-slate-800 pt-3">
            <p className="text-xs uppercase text-slate-500">Menos costos fijos</p>
            <div className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 text-sm">
              <span className="text-slate-300">Sueldos</span>
              <Barra valor={f?.totalSueldos ?? 0} max={max} color="bg-amber-500/80" />
              <span className="text-right tabular-nums text-amber-300">{f ? `−${$(f.totalSueldos)}` : '…'}</span>
            </div>
            <div className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 text-sm">
              <span className="text-slate-300">Alquileres</span>
              <Barra valor={f?.totalAlquileres ?? 0} max={max} color="bg-amber-500/80" />
              <span className="text-right tabular-nums text-amber-300">{f ? `−${$(f.totalAlquileres)}` : '…'}</span>
            </div>
            <div className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 text-sm">
              <span className="text-slate-300">Otros fijos</span>
              <Barra valor={f?.totalOtros ?? 0} max={max} color="bg-amber-500/80" />
              <span className="text-right tabular-nums text-amber-300">{f ? `−${$(f.totalOtros)}` : '…'}</span>
            </div>
          </div>

          <div className="grid grid-cols-[7.5rem_1fr_auto] sm:grid-cols-[9rem_1fr_9rem] items-center gap-3 border-t-2 border-slate-700 pt-3">
            <span className="text-lg font-semibold">Resultado</span>
            <Barra valor={resultado} max={max} color={resultado < 0 ? 'bg-rose-500' : 'bg-emerald-400'} />
            <span className={`text-right text-lg font-bold tabular-nums ${resultado < 0 ? 'text-rose-400' : 'text-emerald-300'}`}>
              {listos && f ? $(resultado) : '…'}<span className="block text-xs font-normal text-slate-500">{listos && f ? `${pct(resultado)} de la venta` : ''}</span>
            </span>
          </div>
          {enCurso && <p className="text-xs text-amber-400">Mes en curso: la ganancia de los canales es hasta hoy y los fijos son del mes entero.</p>}
        </section>

        {f?.error && <p className="text-sm text-rose-400">{f.error}</p>}

        <section className={`${caja} p-4 sm:p-6`}>
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h3 className="font-semibold">Sueldos</h3>
            <span className="tabular-nums font-semibold">{f ? $(f.totalSueldos) : '…'}</span>
          </div>
          {f && !f.sueldos && <p className="text-sm text-amber-400">No hay planilla de sueldos cargada para este mes ni para los anteriores.</p>}
          {f?.sueldos && (
            <>
              {f.sueldos.estimado && (
                <p className="text-sm text-amber-400 mb-2">Estimado con la planilla de {nombreMes(f.sueldos.mes).toLowerCase()}: falta la de {nombreMes(mes).toLowerCase()}.</p>
              )}
              <ul className="divide-y divide-slate-800 text-sm">
                {f.sueldos.grupos.map((g) => (
                  <li key={g.grupo} className="flex justify-between py-2">
                    <span>{g.grupo} <span className="text-slate-500">· {g.personas} {g.personas === 1 ? 'persona' : 'personas'}</span></span>
                    <span className="tabular-nums">{$(g.total)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-500 mt-2">
                De la planilla «{f.sueldos.titulo}» (total a pagar + diferencial del aumento{f.sueldos.diferencial ? `, que suma ${$(f.sueldos.diferencial)}` : ''}).{' '}
                <a href={f.sueldos.link} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline">Abrir planilla</a>
              </p>
            </>
          )}
          {f && (!f.sueldos || f.sueldos.estimado) && (
            <div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
              <input className="flex-1 min-w-60 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2" placeholder={`Link de la planilla de sueldos de ${nombreMes(mes).toLowerCase()}`}
                value={link} onChange={(e) => setLink(e.target.value)} />
              <button className="rounded-lg px-3 py-2 font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40" disabled={!link || guardando} onClick={registrar}>
                {guardando ? '…' : 'Cargar'}
              </button>
            </div>
          )}
        </section>

        <section className={`${caja} p-4 sm:p-6`}>
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h3 className="font-semibold">Alquileres</h3>
            <span className="tabular-nums font-semibold">{f ? $(f.totalAlquileres) : '…'}</span>
          </div>
          <ul className="divide-y divide-slate-800 text-sm">
            {f?.alquileres.map((o) => (
              <li key={`${o.nombre}|${o.mensual}`} className="flex justify-between gap-3 py-2">
                <span>{o.nombre} <span className="text-slate-500">{o.parcial ? `· parte del mes (${$(o.mensual)}/mes)` : ''}</span></span>
                <span className="tabular-nums flex-shrink-0">{$(o.monto)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-2">Alquiler, expensas, servicios, ABL y AySA del local, los depósitos y el depto.</p>
        </section>

        <section className={`${caja} p-4 sm:p-6`}>
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h3 className="font-semibold">Otros fijos</h3>
            <span className="tabular-nums font-semibold">{f ? $(f.totalOtros) : '…'}</span>
          </div>
          <ul className="divide-y divide-slate-800 text-sm">
            {f?.otros.map((o) => (
              <li key={`${o.nombre}|${o.mensual}`} className={`flex justify-between gap-3 py-2 ${o.enSueldos ? 'text-slate-500 line-through' : ''}`}>
                <span>{o.nombre} <span className="text-slate-500">{o.parcial ? `· parte del mes (${$(o.mensual)}/mes)` : ''}{o.enSueldos ? ' · ya está en sueldos' : ''}</span></span>
                <span className="tabular-nums flex-shrink-0">{$(o.monto)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-2">
            Son los costos «fijo» que se cargan en <a href="/rentabilidad-tienda/costos" className="text-emerald-300 hover:underline">Rentabilidad Tienda → Costos</a> y{' '}
            <a href="/rentabilidad-meli/costos" className="text-emerald-300 hover:underline">Rentabilidad Meli → Costos</a>. Los sueldos que figuran ahí no se suman porque ya están en la planilla.
          </p>
        </section>

        <p className="text-xs text-slate-500">
          La ganancia de cada canal es la misma que el Profit de Canales: venta − costo de producto − comisiones − envíos − impuestos − pauta, sin costos fijos.
          Ninguna rentabilidad por canal resta sueldos ni los fijos de abajo, así que no se cuentan dos veces.
        </p>
      </main>
    </div>
  );
}
