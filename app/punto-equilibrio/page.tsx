'use client';

import { useEffect, useMemo, useState } from 'react';
import AppHeader from '../components/AppHeader';

// Punto de equilibrio de cada local (Juampi, 18-dic-2026). Ventas, margen y medios de pago reales de la caja
// (/api/punto-equilibrio) contra los costos fijos mensuales del local, que se editan acá. Ver la API para las fuentes.

type Suc = 'guemes' | 'palermo';
type Fijo = { concepto: string; monto: number; nota: string };
type Dia = {
  dia: string; suc: Suc; n: number; venta: number; cmv: number; comision: number; iva: number; iibb: number; debcred: number;
  financiera: number; ganancia: number; tarjeta: number; transf: number; efectivo: number; unidades: number;
};
type Periodo = 'mes' | 'mesant' | '30d' | 'todo';

const NOMBRE: Record<Suc, string> = { guemes: 'Güemes (Mar del Plata)', palermo: 'Palermo' };
const PERIODOS: [Periodo, string][] = [['mes', 'Este mes'], ['mesant', 'Mes anterior'], ['30d', 'Últimos 30 días'], ['todo', 'Todo']];
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const menosDias = (n: number) => new Date(Date.now() - 3 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
const $ = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('es-AR')}`;
const pct = (x: number, dec = 1) => `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: dec })}%`;
const dec1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const soloNum = (t: string) => Number(t.replace(/\D/g, '')) || 0;

function sumar(ds: Dia[]) {
  const t = { n: 0, venta: 0, cmv: 0, comision: 0, iva: 0, iibb: 0, debcred: 0, financiera: 0, ganancia: 0, tarjeta: 0, transf: 0, efectivo: 0, unidades: 0, dias: ds.length };
  for (const d of ds) for (const k of Object.keys(t) as (keyof typeof t)[]) if (k !== 'dias') t[k] += d[k];
  return t;
}

export default function PuntoEquilibrio() {
  const [suc, setSuc] = useState<Suc>('guemes');
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [error, setError] = useState('');
  const [fijos, setFijos] = useState<Record<Suc, Fijo[]> | null>(null);
  const [guardado, setGuardado] = useState<Record<Suc, boolean>>({ guemes: true, palermo: true });
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [diasPorLocal, setDiasPorLocal] = useState<Record<Suc, number>>({ guemes: 30, palermo: 26 }); // Güemes abre también los domingos
  const diasAbiertos = diasPorLocal[suc];
  const [mix, setMix] = useState<{ tarjeta: number; transf: number } | null>(null); // null = el mix real del período

  useEffect(() => {
    fetch('/api/punto-equilibrio').then((r) => r.json()).then((j) => (j.error ? setError(j.error) : setDias(j.dias))).catch((e) => setError(String(e)));
    fetch('/api/punto-equilibrio?fijos=1', { cache: 'no-store' }).then((r) => r.json())
      .then((j) => { if (j.error) setError(j.error); else { setFijos(j.fijos); setGuardado(j.guardado); } }).catch((e) => setError(String(e)));
  }, []);

  const c = useMemo(() => {
    if (!dias) return null;
    const hoy = hoyAR(), mes = hoy.slice(0, 7);
    const ant = new Date(`${mes}-01T12:00:00Z`); ant.setUTCMonth(ant.getUTCMonth() - 1);
    const mesAnt = ant.toISOString().slice(0, 7);
    const enPeriodo = (d: Dia) => (periodo === 'mes' ? d.dia.startsWith(mes) : periodo === 'mesant' ? d.dia.startsWith(mesAnt) : periodo === '30d' ? d.dia > menosDias(30) : true);
    const propios = dias.filter((d) => d.suc === suc);
    const sel = propios.filter(enPeriodo);
    const t = sumar(sel);
    // Lo que cuesta cobrar con tarjeta y por transferencia sale de los dos locales juntos (últimos 60 días): con pocas
    // ventas con tarjeta en un local, su propia tasa salta mucho.
    const base = sumar(dias.filter((d) => d.dia > menosDias(60)));
    const tasaTarjeta = base.tarjeta ? (base.comision + base.iva + base.iibb + base.debcred) / base.tarjeta : 0.32;
    const tasaTransf = base.transf ? base.financiera / base.transf : 0.0325;
    const cobrado = t.tarjeta + t.transf + t.efectivo;
    const real = cobrado ? { tarjeta: t.tarjeta / cobrado, transf: t.transf / cobrado } : { tarjeta: 0.35, transf: 0.45 };
    const otro = sumar(dias.filter((d) => d.suc !== suc && d.dia > menosDias(30)));
    const cobOtro = otro.tarjeta + otro.transf + otro.efectivo;
    const mixOtro = cobOtro ? { tarjeta: otro.tarjeta / cobOtro, transf: otro.transf / cobOtro } : null;
    const mesActual = sumar(propios.filter((d) => d.dia.startsWith(mes)));
    return { t, sel, real, mixOtro, tasaTarjeta, tasaTransf, cmvPct: t.venta ? t.cmv / t.venta : 0, mesActual, ultimos: propios.slice(-31) };
  }, [dias, suc, periodo]);

  const lista = fijos?.[suc] ?? [];
  const totalFijos = lista.reduce((s, f) => s + f.monto, 0);
  const m = mix ?? c?.real ?? { tarjeta: 0, transf: 0 };
  const efectivo = Math.max(0, 1 - m.tarjeta - m.transf);
  const margen = c && c.t.venta ? 1 - c.cmvPct - m.tarjeta * c.tasaTarjeta - m.transf * c.tasaTransf : 0;
  const margenReal = c && c.t.venta ? c.t.ganancia / c.t.venta : 0;
  const ticket = c && c.t.n ? c.t.venta / c.t.n : 0;
  const pe = margen > 0 ? totalFijos / margen : 0;
  const peDia = diasAbiertos ? pe / diasAbiertos : 0;
  const ticketsMes = ticket ? pe / ticket : 0;
  const ventaDiaReal = c && c.t.dias ? c.t.venta / c.t.dias : 0;
  const cubierto = c && totalFijos ? c.mesActual.ganancia / totalFijos : 0;
  const maxDia = Math.max(peDia, ...(c?.ultimos.map((d) => d.venta) ?? [0]), 1);

  const editar = (i: number, cambio: Partial<Fijo>) => {
    if (!fijos) return;
    setFijos({ ...fijos, [suc]: lista.map((f, j) => (j === i ? { ...f, ...cambio } : f)) });
    setSucio(true);
  };
  const quitar = (i: number) => { if (fijos) { setFijos({ ...fijos, [suc]: lista.filter((_, j) => j !== i) }); setSucio(true); } };
  const agregar = () => { if (fijos) { setFijos({ ...fijos, [suc]: [...lista, { concepto: '', monto: 0, nota: '' }] }); setSucio(true); } };
  async function guardar() {
    setGuardando(true);
    const r = await fetch('/api/punto-equilibrio', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sucursal: suc, fijos: lista }) })
      .then((x) => x.json()).catch((e) => ({ error: String(e) }));
    setGuardando(false);
    if (r.error) return alert(r.error);
    setSucio(false);
    setGuardado({ ...guardado, [suc]: true });
  }
  const cambiarSuc = (s: Suc) => {
    if (sucio && !confirm('Hay cambios en los costos fijos sin guardar. ¿Cambiar de local igual?')) return;
    setSuc(s); setMix(null); setSucio(false);
  };
  const moverMix = (k: 'tarjeta' | 'transf', v: number) => {
    const o = k === 'tarjeta' ? 'transf' : 'tarjeta';
    setMix({ ...m, [k]: v, [o]: Math.min(m[o], 1 - v) } as { tarjeta: number; transf: number });
  };

  const caja = 'bg-slate-900 rounded-2xl border border-slate-800';
  const pill = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm border ${on ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-slate-800 text-slate-300 hover:text-white'}`;
  const campo = 'rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-sm';
  const listo = !!c && !!fijos;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader title="Punto de equilibrio" subtitle="Cuánto tiene que vender cada local para cubrir sus costos fijos" width="4xl" />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['guemes', 'palermo'] as Suc[]).map((s) => <button key={s} className={pill(suc === s)} onClick={() => cambiarSuc(s)}>{NOMBRE[s]}</button>)}
          <span className="flex-1" />
          <select className={campo} value={periodo} onChange={(e) => { setPeriodo(e.target.value as Periodo); setMix(null); }}>
            {PERIODOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </div>

        {error && <p className="text-sm text-rose-400">{error}</p>}
        {!listo && !error && <p className="text-sm text-slate-500">Cargando…</p>}
        {listo && !c.t.n && <p className="text-sm text-amber-400">No hay ventas de {NOMBRE[suc]} en ese período: elegí otro.</p>}

        {listo && c.t.n > 0 && (
          <>
            <section className={`${caja} p-4 sm:p-6`}>
              <p className="text-xs uppercase text-slate-500">Punto de equilibrio</p>
              {totalFijos ? (
                <>
                  <p className="text-3xl sm:text-4xl font-bold tabular-nums mt-1">{$(pe)} <span className="text-base font-normal text-slate-400">de venta por mes</span></p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-sm">
                    <div><p className="text-slate-500">Venta por día</p><p className="text-lg font-semibold tabular-nums">{$(peDia)}</p></div>
                    <div><p className="text-slate-500">Tickets por día</p><p className="text-lg font-semibold tabular-nums">{dec1(diasAbiertos ? ticketsMes / diasAbiertos : 0)}</p></div>
                    <div><p className="text-slate-500">Tickets por mes</p><p className="text-lg font-semibold tabular-nums">{Math.ceil(ticketsMes).toLocaleString('es-AR')}</p></div>
                    <div><p className="text-slate-500">Unidades por mes</p><p className="text-lg font-semibold tabular-nums">{Math.ceil(ticketsMes * (c.t.unidades / c.t.n)).toLocaleString('es-AR')}</p></div>
                  </div>
                  <p className={`text-sm mt-4 ${ventaDiaReal >= peDia ? 'text-emerald-300' : 'text-rose-400'}`}>
                    En el período vendió {$(ventaDiaReal)} por día abierto ({dec1(c.t.n / c.t.dias)} tickets): {ventaDiaReal >= peDia ? `${dec1(ventaDiaReal / peDia)} veces el equilibrio` : `le faltan ${$(peDia - ventaDiaReal)} por día`}.
                  </p>
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-slate-500 mb-1">
                      <span>Fijos de este mes cubiertos con la ganancia hasta hoy</span>
                      <span className="tabular-nums">{$(c.mesActual.ganancia)} de {$(totalFijos)} · {pct(cubierto, 0)}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-950 overflow-hidden"><div className={`h-full rounded-full ${cubierto >= 1 ? 'bg-emerald-400' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, cubierto * 100)}%` }} /></div>
                  </div>
                </>
              ) : <p className="text-sm text-amber-400 mt-2">Cargá los costos fijos de {NOMBRE[suc]} abajo para ver el punto de equilibrio.</p>}
              <p className="text-xs text-slate-500 mt-3">
                Fijos {$(totalFijos)} ÷ margen {pct(margen)} · ticket medio {$(ticket)} ·{' '}
                <label>días abiertos por mes <input className={`${campo} w-14 text-center py-0.5`} inputMode="numeric" value={diasAbiertos || ''} onChange={(e) => setDiasPorLocal({ ...diasPorLocal, [suc]: Math.min(31, soloNum(e.target.value)) })} /></label>
              </p>
            </section>

            <section className={`${caja} p-4 sm:p-6`}>
              <h3 className="font-semibold mb-3">Lo que pasó en la caja <span className="text-sm font-normal text-slate-500">· {c.t.n} ventas en {c.t.dias} {c.t.dias === 1 ? 'día' : 'días'}</span></h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div><p className="text-slate-500">Venta</p><p className="text-lg font-semibold tabular-nums">{$(c.t.venta)}</p></div>
                <div><p className="text-slate-500">Ticket medio</p><p className="text-lg font-semibold tabular-nums">{$(ticket)}</p></div>
                <div><p className="text-slate-500">Unidades por ticket</p><p className="text-lg font-semibold tabular-nums">{(c.t.unidades / c.t.n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}</p></div>
                <div><p className="text-slate-500">Margen real</p><p className="text-lg font-semibold tabular-nums text-emerald-300">{pct(margenReal)}</p></div>
              </div>
              <ul className="mt-4 text-sm divide-y divide-slate-800">
                {([['Costo de producto y bolsa', c.t.cmv], ['IVA de lo cobrado con tarjeta', c.t.iva], ['Comisión de Mercado Pago', c.t.comision], ['IIBB', c.t.iibb], ['Imp. débitos y créditos', c.t.debcred], ['Financiera (transferencias)', c.t.financiera]] as [string, number][]).map(([n, v]) => (
                  <li key={n} className="flex justify-between py-1.5"><span className="text-slate-300">{n}</span><span className="tabular-nums text-slate-400">−{$(v)} · {pct(v / c.t.venta)}</span></li>
                ))}
                <li className="flex justify-between py-1.5 font-semibold"><span>Ganancia antes de fijos</span><span className="tabular-nums">{$(c.t.ganancia)} · {pct(margenReal)}</span></li>
              </ul>
              <p className="text-xs text-slate-500 mt-2">Todo sobre la venta con IVA, igual que Rentabilidad → Local. No resta flete de mercadería al local, cambios ni posventa.</p>
            </section>

            <section className={`${caja} p-4 sm:p-6`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                <h3 className="font-semibold">Medios de pago del escenario</h3>
                <span className="text-sm">Margen: <span className="font-semibold tabular-nums text-emerald-300">{pct(margen)}</span></span>
              </div>
              <p className="text-xs text-slate-500 mb-3">
                Cobrar con tarjeta cuesta {pct(c.tasaTarjeta)} de lo cobrado (IVA, Mercado Pago, IIBB, deb/cred); por transferencia {pct(c.tasaTransf, 2)}; en efectivo nada. Mové el mix para ver cómo cambia el equilibrio.
              </p>
              {([['tarjeta', 'Tarjeta / QR'], ['transf', 'Transferencia']] as ['tarjeta' | 'transf', string][]).map(([k, n]) => (
                <label key={k} className="grid grid-cols-[7rem_1fr_3.5rem] items-center gap-3 text-sm py-1">
                  <span className="text-slate-300">{n}</span>
                  <input type="range" min={0} max={100} value={Math.round(m[k] * 100)} onChange={(e) => moverMix(k, Number(e.target.value) / 100)} className="accent-emerald-500" />
                  <span className="text-right tabular-nums">{pct(m[k], 0)}</span>
                </label>
              ))}
              <div className="grid grid-cols-[7rem_1fr_3.5rem] items-center gap-3 text-sm py-1"><span className="text-slate-300">Efectivo</span><span /><span className="text-right tabular-nums">{pct(efectivo, 0)}</span></div>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={pill(!mix)} onClick={() => setMix(null)}>Mix real del período</button>
                {c.mixOtro && <button className={pill(false)} onClick={() => setMix(c.mixOtro)}>Mix de {suc === 'guemes' ? 'Palermo' : 'Güemes'} (30 días)</button>}
              </div>
              {!mix && c.real.tarjeta < 0.15 && <p className="text-xs text-amber-400 mt-3">Casi no hubo cobros con tarjeta en este período. Si empieza a usarse más, el margen baja: probá con el mix del otro local.</p>}
            </section>

            <section className={`${caja} p-4 sm:p-6`}>
              <h3 className="font-semibold mb-1">Venta por día</h3>
              <p className="text-xs text-slate-500 mb-3">La línea es la venta diaria de equilibrio ({$(peDia)}). Verde: la pasó. Rojo: no llegó.</p>
              <div className="relative h-40 flex items-end gap-1">
                {c.ultimos.map((d) => (
                  <div key={d.dia} title={`${d.dia.slice(8)}/${d.dia.slice(5, 7)}: ${$(d.venta)} · ${d.n} ventas`} className={`flex-1 min-w-0 rounded-t ${d.venta >= peDia ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`} style={{ height: `${(d.venta / maxDia) * 100}%` }} />
                ))}
                {peDia > 0 && <div className="absolute inset-x-0 border-t border-dashed border-slate-300" style={{ bottom: `${(peDia / maxDia) * 100}%` }} />}
              </div>
              <div className="flex justify-between text-xs text-slate-500 mt-1"><span>{c.ultimos[0]?.dia.slice(8)}/{c.ultimos[0]?.dia.slice(5, 7)}</span><span>{c.ultimos.at(-1)?.dia.slice(8)}/{c.ultimos.at(-1)?.dia.slice(5, 7)}</span></div>
            </section>
          </>
        )}

        {fijos && (
          <section className={`${caja} p-4 sm:p-6`}>
            <div className="flex items-baseline justify-between gap-3 mb-3">
              <h3 className="font-semibold">Costos fijos por mes · {NOMBRE[suc]}</h3>
              <span className="tabular-nums font-semibold">{$(totalFijos)}</span>
            </div>
            {!guardado[suc] && lista.length > 0 && <p className="text-xs text-amber-400 mb-3">Son los valores de arranque (planilla de Ariel + factura del alquiler). Corregilos y tocá Guardar.</p>}
            <div className="space-y-2">
              {lista.map((f, i) => (
                <div key={i} className="grid grid-cols-[1fr_7.5rem_2rem] sm:grid-cols-[13rem_8rem_1fr_2rem] gap-2 items-center">
                  <input className={campo} placeholder="Concepto" value={f.concepto} onChange={(e) => editar(i, { concepto: e.target.value })} />
                  <input className={`${campo} text-right tabular-nums ${f.monto ? '' : 'border-amber-500/60'}`} inputMode="numeric" placeholder="$ por mes" value={f.monto ? f.monto.toLocaleString('es-AR') : ''} onChange={(e) => editar(i, { monto: soloNum(e.target.value) })} />
                  <input className={`${campo} hidden sm:block text-slate-400`} placeholder="Nota" value={f.nota} onChange={(e) => editar(i, { nota: e.target.value })} />
                  <button className="text-slate-500 hover:text-rose-400" aria-label={`Quitar ${f.concepto}`} onClick={() => quitar(i)}>✕</button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <button className={pill(false)} onClick={agregar}>+ Agregar costo</button>
              <button className="rounded-lg px-4 py-1.5 text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40" disabled={guardando || (!sucio && guardado[suc])} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
              {sucio && <span className="text-xs text-amber-400">Cambios sin guardar</span>}
            </div>
            {margen > 0 && ticket > 0 && (
              <p className="text-xs text-slate-500 mt-3">
                Cada $1.000.000 más de fijos pide {$(1e6 / margen)} más de venta por mes: {dec1(1e6 / margen / ticket)} tickets, {dec1(diasAbiertos ? 1e6 / margen / ticket / diasAbiertos : 0)} por día.
                Los montos van sin IVA cuando la factura es A (el IVA se recupera).
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
