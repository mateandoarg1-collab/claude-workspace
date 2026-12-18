'use client';

import { useEffect, useState } from 'react';
import AppHeader from '../../components/AppHeader';
import Pestanas from '../Pestanas';
import CalendarioRango from '../../components/CalendarioRango';

// Campañas activas de Meta con CPA máximo por campaña (ver lib/cpaCampanas.ts): pasadas 48 h de gasto,
// el anuncio que no convierte por debajo del CPA máx de su campaña se apaga solo.

type Dec = { id: string; nombre: string; gasto: number; compras: number; cpa: number | null; primerDia: string; motivo: string };
type Campana = {
  id: string; nombre: string; presupuestoDiario: number | null; gasto: number; compras: number; cpa: number | null;
  cpaMax: number | null; seApagarian: Dec[]; enEspera: Dec[]; anunciosActivos: number;
};
type Cuenta = { id: string; nombre: string };
type Anuncio = {
  id: string; nombre: string; conjunto: string; miniatura: string | null; esVideo: boolean; link: string | null;
  gasto: number; compras: number; valor: number; roas: number | null; cpa: number | null; impresiones: number; clics: number; ctr: number | null;
};
type Orden = 'compras' | 'roas' | 'ctr' | 'gasto' | 'cpa';
type Vista = { desde: string; hasta: string; orden: Orden };

const diaAR = (menos = 0) => new Date(Date.now() - 3 * 3600e3 - menos * 864e5).toISOString().slice(0, 10);
const mesPasado = () => { const d = new Date(`${diaAR().slice(0, 8)}01T12:00:00Z`); d.setUTCDate(0); const fin = d.toISOString().slice(0, 10); return [`${fin.slice(0, 8)}01`, fin]; };
const PERIODOS = [
  { id: 'hoy', label: 'Hoy', rango: () => [diaAR(), diaAR()] },
  { id: 'ayer', label: 'Ayer', rango: () => [diaAR(1), diaAR(1)] },
  { id: '7d', label: 'Últimos 7 días', rango: () => [diaAR(6), diaAR()] },
  { id: 'mes', label: 'Este mes', rango: () => [`${diaAR().slice(0, 8)}01`, diaAR()] },
  { id: 'mesant', label: 'Mes pasado', rango: mesPasado },
] as const;
const ORDENES: { id: Orden; label: string }[] = [
  { id: 'compras', label: 'Compras' }, { id: 'roas', label: 'ROAS' }, { id: 'ctr', label: 'CTR' }, { id: 'gasto', label: 'Gasto' }, { id: 'cpa', label: 'CPA (menor)' },
];
const pill = (on: boolean) => `px-3 py-1.5 text-sm rounded-md transition-colors ${on ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-100'}`;

function ordenar(l: Anuncio[], o: Orden) {
  const n = (x: number | null, vacio: number) => (x === null ? vacio : x);
  return [...l].sort((a, b) =>
    o === 'compras' ? b.compras - a.compras || n(b.roas, -1) - n(a.roas, -1)
    : o === 'roas' ? n(b.roas, -1) - n(a.roas, -1)
    : o === 'ctr' ? n(b.ctr, -1) - n(a.ctr, -1)
    : o === 'gasto' ? b.gasto - a.gasto
    : n(a.cpa, Infinity) - n(b.cpa, Infinity) || b.gasto - a.gasto);
}

function Anuncios({ cuenta, campana, vista }: { cuenta: string; campana: string; vista: Vista }) {
  const clave = `${cuenta}|${campana}|${vista.desde}|${vista.hasta}`;
  const [res, setRes] = useState<{ clave: string; anuncios: Anuncio[]; error: string }>({ clave: '', anuncios: [], error: '' });
  useEffect(() => {
    fetch(`/api/anuncios/campanas/anuncios?cuenta=${cuenta}&campana=${campana}&desde=${vista.desde}&hasta=${vista.hasta}`).then((r) => r.json())
      .then((j) => setRes({ clave, anuncios: j.anuncios ?? [], error: j.error ?? '' }))
      .catch((e) => setRes({ clave, anuncios: [], error: String(e) }));
  }, [clave, cuenta, campana, vista.desde, vista.hasta]);
  if (res.clave !== clave) return <p className="text-xs text-slate-400 py-2">Cargando anuncios…</p>;
  if (res.error) return <p className="text-xs text-rose-400 py-2">{res.error}</p>;
  if (!res.anuncios.length) return <p className="text-xs text-slate-500 py-2">No hay anuncios activos.</p>;
  const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })}%`);
  const resaltar = (o: Orden) => (vista.orden === o ? 'text-emerald-300 font-semibold' : '');
  return (
    <ul className="divide-y divide-slate-800 border-t border-slate-800">
      {ordenar(res.anuncios, vista.orden).map((a, i) => (
        <li key={a.id} className="flex items-center gap-3 py-2">
          <span className="w-5 text-center text-xs text-slate-500">{i + 1}</span>
          <a href={a.link ?? undefined} target="_blank" rel="noreferrer" title="Ver el anuncio"
            className="relative w-16 h-16 sm:w-20 sm:h-20 flex-shrink-0 rounded-lg overflow-hidden bg-slate-950 border border-slate-800 hover:ring-2 hover:ring-emerald-500">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {a.miniatura && <img src={a.miniatura} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />}
            <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[10px] text-white">{a.esVideo ? '▶ Video' : '🖼 Placa'}</span>
          </a>
          <div className="min-w-0 flex-1">
            <a href={a.link ?? undefined} target="_blank" rel="noreferrer" className="text-sm break-words hover:text-emerald-300">{a.nombre}</a>
            <p className="text-xs text-slate-500 truncate">{a.conjunto}</p>
          </div>
          <div className="grid grid-flow-col auto-cols-max gap-x-3 text-right text-xs tabular-nums flex-shrink-0">
            <div><p className="text-[10px] uppercase text-slate-500">Gasto</p><p className={resaltar('gasto')}>{$(a.gasto)}</p></div>
            <div><p className="text-[10px] uppercase text-slate-500">Compras</p><p className={resaltar('compras')}>{a.compras}</p></div>
            <div><p className="text-[10px] uppercase text-slate-500">ROAS</p><p className={resaltar('roas')}>{a.roas === null ? '—' : a.roas.toFixed(2)}</p></div>
            <div className={vista.orden === 'ctr' ? '' : 'hidden sm:block'}><p className="text-[10px] uppercase text-slate-500">CTR</p><p className={resaltar('ctr')}>{pct(a.ctr)}</p></div>
            <div className={vista.orden === 'cpa' ? '' : 'hidden sm:block'}><p className="text-[10px] uppercase text-slate-500">CPA</p><p className={resaltar('cpa')}>{a.cpa === null ? '—' : $(a.cpa)}</p></div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const $ = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const sel = 'rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100';

function Fila({ c, cuenta, alGuardar, vista }: { c: Campana; cuenta: string; alGuardar: () => void; vista: Vista }) {
  const [verAds, setVerAds] = useState(false);
  const [valor, setValor] = useState(c.cpaMax ? String(c.cpaMax) : '');
  const [guardando, setGuardando] = useState(false);

  async function guardar(nuevo: number | null) {
    if (nuevo) {
      if (!confirm(
        `CPA máximo ${$(nuevo)} para «${c.nombre}».\n\n` +
        'Cada 30 min se revisan sus anuncios activos: si ya llevan 48 h gastando y en los últimos 7 días tienen CPA mayor, ' +
        `o gastaron más que ${$(nuevo)} sin ventas, se apagan solos.\n\n¿Seguimos?`,
      )) return;
    } else if (!confirm(`¿Sacar el CPA máximo de «${c.nombre}»?`)) return;
    setGuardando(true);
    const r = await fetch('/api/anuncios/campanas', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cuenta, campana: c.id, nombre: c.nombre, cpaMax: nuevo }),
    }).then((x) => x.json()).catch((e) => ({ error: String(e) }));
    setGuardando(false);
    if (r.error) alert(`Error: ${r.error}`);
    alGuardar();
  }

  const activo = !!c.cpaMax;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">{c.nombre}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {c.presupuestoDiario ? `${$(c.presupuestoDiario)}/día · ` : ''}{c.anunciosActivos} anuncios activos
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 text-right text-sm">
          <div><p className="text-[10px] uppercase text-slate-500">Gasto 7d</p><p className="font-semibold tabular-nums">{$(c.gasto)}</p></div>
          <div><p className="text-[10px] uppercase text-slate-500">Ventas</p><p className="font-semibold tabular-nums">{c.compras}</p></div>
          <div>
            <p className="text-[10px] uppercase text-slate-500">CPA</p>
            <p className={`font-semibold tabular-nums ${c.cpaMax && c.cpa && c.cpa > c.cpaMax ? 'text-rose-400' : ''}`}>{c.cpa === null ? '—' : $(c.cpa)}</p>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-xs rounded-full px-2 py-0.5 ${activo ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
          {activo ? `Control activo · máx ${$(c.cpaMax!)}` : 'Sin CPA máximo'}
        </span>
        <span className="text-sm text-slate-400 ml-auto">CPA máx $</span>
        <input type="number" className={`${sel} w-28`} placeholder="ej. 15000" value={valor} onChange={(e) => setValor(e.target.value)} />
        <button className="rounded-lg px-3 py-2 text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
          disabled={guardando || !(Number(valor) > 0) || Number(valor) === c.cpaMax} onClick={() => guardar(Number(valor))}>
          {guardando ? '…' : activo ? 'Cambiar' : 'Guardar'}
        </button>
        {activo && <button className="rounded-lg px-3 py-2 text-sm text-rose-400 hover:bg-rose-500/10" disabled={guardando} onClick={() => guardar(null)}>Sacar</button>}
      </div>
      {activo && c.seApagarian.length > 0 && (
        <div className="text-xs">
          <p className="text-amber-400">En el próximo control se apagan {c.seApagarian.length}:</p>
          <ul className="text-slate-300 space-y-0.5 mt-0.5">{c.seApagarian.map((d) => <li key={d.id}>• {d.nombre} — {d.motivo}</li>)}</ul>
        </div>
      )}
      {activo && c.enEspera.length > 0 && (
        <div className="text-xs">
          <p className="text-slate-400">Van mal pero todavía no cumplen 48 h de gasto ({c.enEspera.length}):</p>
          <ul className="text-slate-500 space-y-0.5 mt-0.5">{c.enEspera.map((d) => <li key={d.id}>• {d.nombre} — {d.motivo}</li>)}</ul>
        </div>
      )}
      <button onClick={() => setVerAds(!verAds)} className="text-sm text-emerald-300 hover:text-emerald-200">
        {verAds ? '▴ Ocultar anuncios' : `▾ Ver anuncios (${c.anunciosActivos})`}
      </button>
      {verAds && <Anuncios cuenta={cuenta} campana={c.id} vista={vista} />}
    </div>
  );
}

// Interruptor general de las reglas automáticas de CPA (Juampi, 18-dic-2026). Apagadas: el control de cada 30 min no
// pausa ningún anuncio en ninguna cuenta; los CPA máx cargados quedan guardados.
function ReglasCpa() {
  const [r, setR] = useState<{ activas: boolean; desde: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { fetch('/api/anuncios/cpa-max/reglas').then((x) => x.json()).then((j) => !j.error && setR(j)).catch(() => {}); }, []);
  async function cambiar(activas: boolean) {
    if (!activas && !confirm('¿Apagar las reglas automáticas de CPA? No se va a pausar ningún anuncio solo, en ninguna cuenta, hasta que las vuelvas a prender.')) return;
    setGuardando(true);
    const j = await fetch('/api/anuncios/cpa-max/reglas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ activas }) })
      .then((x) => x.json()).catch((e) => ({ error: String(e) }));
    setGuardando(false);
    if (j.error) alert(`Error: ${j.error}`); else setR(j);
  }
  if (!r) return null;
  const cuando = r.desde ? new Date(r.desde).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${r.activas ? 'border-emerald-800 bg-emerald-950/30' : 'border-amber-700 bg-amber-950/30'}`}>
      <div>
        <p className="font-semibold">Reglas automáticas de CPA: <span className={r.activas ? 'text-emerald-300' : 'text-amber-300'}>{r.activas ? 'PRENDIDAS' : 'APAGADAS'}</span></p>
        <p className="text-xs text-slate-400">
          {r.activas ? 'Cada 30 min se pausan los anuncios que superan el CPA máximo (todas las cuentas).'
            : `No se pausa ningún anuncio solo${cuando ? ` · apagadas desde el ${cuando}` : ''}. Los CPA máximos cargados quedan guardados.`}
        </p>
      </div>
      <button disabled={guardando} onClick={() => cambiar(!r.activas)}
        className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 ${r.activas ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}>
        {guardando ? 'Guardando…' : r.activas ? 'Apagar reglas' : 'Prender reglas'}
      </button>
    </div>
  );
}

export default function CampanasPage() {
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [cuenta, setCuenta] = useState('');
  const [recarga, setRecarga] = useState(0);
  const clave = `${cuenta}|${recarga}`;
  const [res, setRes] = useState<{ clave: string; campanas: Campana[]; error: string }>({ clave: '', campanas: [], error: '' });
  const [apagando, setApagando] = useState(false);
  const [periodo, setPeriodo] = useState<string>('7d');
  const [rango, setRango] = useState<[string, string]>([diaAR(6), diaAR()]);
  const [orden, setOrden] = useState<Orden>('compras');
  const [desde, hasta] = periodo === 'fechas' ? rango : PERIODOS.find((p) => p.id === periodo)!.rango();
  const vista: Vista = { desde, hasta, orden };
  const cargando = !!cuenta && res.clave !== clave;

  useEffect(() => {
    fetch('/api/anuncios/cuentas').then((r) => r.json()).then((j) => {
      setCuentas(j.cuentas ?? []);
      if (j.cuentas?.[0]) setCuenta(j.cuentas[0].id);
    });
  }, []);

  useEffect(() => {
    if (!cuenta) return;
    const k = `${cuenta}|${recarga}`;
    fetch(`/api/anuncios/campanas?cuenta=${cuenta}`).then((r) => r.json())
      .then((j) => setRes({ clave: k, campanas: j.campanas ?? [], error: j.error ?? '' }))
      .catch((e) => setRes({ clave: k, campanas: [], error: String(e) }));
  }, [cuenta, recarga]);

  const lista = cargando ? [] : res.campanas;
  const pendientes = lista.reduce((s, c) => s + (c.cpaMax ? c.seApagarian.length : 0), 0);

  async function apagarAhora() {
    if (!confirm(`¿Apagar ahora ${pendientes} anuncio(s) que superan el CPA máximo de su campaña?`)) return;
    setApagando(true);
    const r = await fetch('/api/anuncios/campanas', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cuenta, apagarAhora: true }),
    }).then((x) => x.json()).catch((e) => ({ error: String(e) }));
    await new Promise((ok) => setTimeout(ok, 3000)); // Meta tarda unos segundos en reflejarlo
    setApagando(false);
    alert(r.error ? `Error: ${r.error}` : `Listo: se apagaron ${r.apagados?.length ?? 0} anuncio(s).`);
    setRecarga((n) => n + 1);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader title="Campañas activas" subtitle="Meta · CPA máximo por campaña" width="5xl" />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <Pestanas />
        <ReglasCpa />
        <div className="flex flex-wrap gap-2 items-center">
          <select className={sel} value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
            {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          {pendientes > 0 && (
            <button className="rounded-lg px-3 py-2 text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40"
              disabled={apagando} onClick={apagarAhora}>
              {apagando ? 'Apagando…' : `APAGAR AHORA (${pendientes})`}
            </button>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Gasto con recargo, últimos 7 días con hoy. Con CPA máximo cargado, cada 30 min se apagan los anuncios activos de esa campaña que ya
          llevan 48 h gastando y tienen CPA mayor al máximo, o gastaron más que el máximo sin ventas. Quedan con la etiqueta “Apagado por CPA”.
        </p>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2">
          <p className="text-xs text-slate-400">Anuncios (al tocar «Ver anuncios»): período y orden</p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-800 p-0.5 bg-slate-950">
              {PERIODOS.map((p) => <button key={p.id} className={pill(periodo === p.id)} onClick={() => setPeriodo(p.id)}>{p.label}</button>)}
            </div>
            <CalendarioRango desde={rango[0]} hasta={rango[1]} max={diaAR()} activo={periodo === 'fechas'}
              onChange={(d, h) => { setRango([d, h]); setPeriodo('fechas'); }} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400">Ordenar por</span>
            <div className="inline-flex flex-wrap rounded-lg border border-slate-800 p-0.5 bg-slate-950">
              {ORDENES.map((o) => <button key={o.id} className={pill(orden === o.id)} onClick={() => setOrden(o.id)}>{o.label}</button>)}
            </div>
          </div>
        </div>
        {cargando && <p className="text-sm text-slate-400">Cargando campañas…</p>}
        {res.error && !cargando && <p className="text-sm text-rose-400">{res.error}</p>}
        {!cargando && !res.error && lista.length === 0 && <p className="text-sm text-slate-500">No hay campañas activas en esta cuenta.</p>}
        <div className="space-y-2">
          {lista.map((c) => <Fila key={`${c.id}|${c.cpaMax}`} c={c} cuenta={cuenta} vista={vista} alGuardar={() => setRecarga((n) => n + 1)} />)}
        </div>
      </main>
    </div>
  );
}
