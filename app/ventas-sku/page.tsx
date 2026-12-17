'use client';

import { useEffect, useMemo, useState } from 'react';
import AppHeader from '../components/AppHeader';
import CalendarioRango from '../components/CalendarioRango';

// Ventas por SKU y canal (pedido de Juampi, 17-dic-2026): base para los pedidos a proveedores. Kits desarmados por SKU,
// todos los productos del catálogo (también los que están en 0). Datos de /api/ventas-sku (se actualizan cada hora).

type Prod = { sku: string; nombre: string; categoria: string; proveedor: string; foto: string; porCanal: Record<string, number>; total: number };
type Data = { desde: string; hasta: string; canales: string[]; primerDia: string; ultimoDia: string; productos: Prod[]; error?: string };

const hoyAR = (menos = 0) => new Date(Date.now() - 3 * 3600e3 - menos * 864e5).toISOString().slice(0, 10);
const finDeMes = (m: string) => { const [a, mm] = m.split('-').map(Number); return new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10); };
const mesAnterior = (m: string) => { const [a, mm] = m.split('-').map(Number); return new Date(Date.UTC(a, mm - 2, 1)).toISOString().slice(0, 7); };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const PRIMER_MES = '2026-09';
const mesesDisponibles = () => { const out: string[] = []; for (let m = hoyAR().slice(0, 7); m >= PRIMER_MES; m = mesAnterior(m)) out.push(m); return out; };

const PERIODOS = [
  { id: 'hoy', label: 'Hoy', rango: () => [hoyAR(), hoyAR()] },
  { id: 'ayer', label: 'Ayer', rango: () => [hoyAR(1), hoyAR(1)] },
  { id: 'semana', label: '7 días', rango: () => [hoyAR(6), hoyAR()] },
  { id: '30d', label: '30 días', rango: () => [hoyAR(29), hoyAR()] },
  { id: 'mes', label: 'Mes actual', rango: () => [`${hoyAR().slice(0, 8)}01`, hoyAR()] },
  { id: 'mesAnt', label: 'Mes anterior', rango: () => { const m = mesAnterior(hoyAR().slice(0, 7)); return [`${m}-01`, finDeMes(m)]; } },
] as const;
type Periodo = (typeof PERIODOS)[number]['id'] | 'otroMes' | 'fechas';

const caja = 'bg-slate-900 rounded-2xl border border-slate-800';
const pill = (on: boolean) => `rounded-full px-3 py-1.5 text-sm ${on ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30' : 'bg-slate-900 text-slate-400 hover:text-slate-100'}`;
const n = (x: number) => (x ? x.toLocaleString('es-AR') : '–');
// Miniatura con zoom al pasar el mouse (en celular, al tocarla). El CDN de Shopify achica con ?width=.
const tam = (url: string, w: number) => { if (!url.includes('cdn.shopify.com')) return url; const u = url.replace(/_\d+x\d*(?=\.[a-z]+(\?|$))/i, ''); return `${u}${u.includes('?') ? '&' : '?'}width=${w}`; };
function Foto({ url, alt }: { url: string; alt: string }) {
  if (!url) return <div className="w-10 h-10 rounded-lg bg-slate-800 flex-shrink-0" />;
  return (
    <div tabIndex={0} className="relative group flex-shrink-0 outline-none">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={tam(url, 80)} alt={alt} loading="lazy" className="w-10 h-10 rounded-lg object-cover bg-white" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={tam(url, 500)} alt="" loading="lazy"
        className="hidden group-hover:block group-focus:block absolute z-30 left-12 top-1/2 -translate-y-1/2 w-64 h-64 max-w-[70vw] max-h-[70vw] rounded-xl object-cover bg-white shadow-2xl ring-1 ring-slate-700 pointer-events-none" />
    </div>
  );
}
const dias = (d: string, h: string) => Math.round((Date.parse(h) - Date.parse(d)) / 864e5) + 1;

export default function VentasSku() {
  const [periodo, setPeriodo] = useState<Periodo>('mesAnt');
  const [mesSel, setMesSel] = useState(mesAnterior(hoyAR().slice(0, 7)));
  const [desdeP, setDesdeP] = useState(hoyAR(6));
  const [hastaP, setHastaP] = useState(hoyAR());
  const [cat, setCat] = useState('');
  const [prov, setProv] = useState('');
  const [buscar, setBuscar] = useState('');
  const [ceros, setCeros] = useState(true);
  const [res, setRes] = useState<{ clave: string; data: Data | null }>({ clave: '', data: null });

  const [desde, hasta] = periodo === 'fechas' ? [desdeP, hastaP]
    : periodo === 'otroMes' ? [`${mesSel}-01`, finDeMes(mesSel) > hoyAR() ? hoyAR() : finDeMes(mesSel)]
    : PERIODOS.find((p) => p.id === periodo)!.rango();
  const clave = `${desde}|${hasta}`;
  const data = res.clave === clave ? res.data : null;

  useEffect(() => {
    if (!desde || !hasta || desde > hasta) return;
    const k = `${desde}|${hasta}`;
    fetch(`/api/ventas-sku?desde=${desde}&hasta=${hasta}`).then((r) => r.json())
      .then((j) => setRes({ clave: k, data: j }))
      .catch((e) => setRes({ clave: k, data: { error: String(e) } as Data }));
  }, [desde, hasta]);

  const canales = data?.canales ?? [];
  const categorias = useMemo(() => [...new Set((data?.productos ?? []).map((p) => p.categoria).filter(Boolean))].sort(), [data]);
  const proveedores = useMemo(() => [...new Set((data?.productos ?? []).map((p) => p.proveedor).filter(Boolean))].sort(), [data]);
  const q = buscar.trim().toLowerCase();
  const lista = (data?.productos ?? []).filter((p) => (!cat || p.categoria === cat) && (!prov || p.proveedor === prov) && (ceros || p.total > 0)
    && (!q || p.nombre.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)));
  const totCanal = canales.map((c) => lista.reduce((a, p) => a + (p.porCanal[c] ?? 0), 0));
  const total = totCanal.reduce((a, b) => a + b, 0);
  const nd = desde && hasta ? dias(desde, hasta) : 1;

  const descargar = () => {
    const enc = ['SKU', 'Producto', 'Categoría', 'Proveedor', ...canales, 'Total', 'Por día'];
    const filas = lista.map((p) => [p.sku, p.nombre, p.categoria, p.proveedor, ...canales.map((c) => p.porCanal[c] ?? 0), p.total, (p.total / nd).toFixed(1).replace('.', ',')]);
    const csv = [enc, ...filas].map((f) => f.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `ventas-sku_${desde}_${hasta}.csv`;
    a.click();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader title="Items vendidos" subtitle="Unidades por producto y canal · kits desarmados · base para pedir a proveedores" width="7xl" />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {PERIODOS.map((p) => <button key={p.id} className={pill(periodo === p.id)} onClick={() => setPeriodo(p.id)}>{p.label}</button>)}
          <select value={periodo === 'otroMes' ? mesSel : ''} onChange={(e) => { setMesSel(e.target.value); setPeriodo('otroMes'); }}
            className={`${pill(periodo === 'otroMes')} border-0 outline-none`}>
            <option value="" disabled>Elegir mes…</option>
            {mesesDisponibles().map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
          </select>
          <CalendarioRango desde={desdeP} hasta={hastaP} min={`${PRIMER_MES}-01`} max={hoyAR()} activo={periodo === 'fechas'}
            onChange={(d, h) => { setDesdeP(d); setHastaP(h); setPeriodo('fechas'); }} />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto o SKU"
            className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 w-56 outline-none focus:border-emerald-500/50" />
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5">
            <option value="">Todas las categorías</option>{categorias.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={prov} onChange={(e) => setProv(e.target.value)} className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5">
            <option value="">Todos los proveedores</option>{proveedores.map((c) => <option key={c}>{c}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-slate-400"><input type="checkbox" checked={ceros} onChange={(e) => setCeros(e.target.checked)} /> Mostrar sin ventas</label>
          <button onClick={descargar} disabled={!data || !!data.error} className="ml-auto rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 text-white">Descargar Excel (CSV)</button>
        </div>

        <div className="text-xs text-slate-400">
          {desde} → {hasta} · {nd} {nd === 1 ? 'día' : 'días'}
          {data?.ultimoDia && <> · datos hasta {data.ultimoDia} (se actualizan cada hora)</>}
          {desde < `${PRIMER_MES}-01` && <> · hay datos desde el 1-sep-2026</>}
        </div>

        {data?.error && <div className={`${caja} p-4 text-red-300`}>Error: {data.error}</div>}
        {!data && <div className={`${caja} p-6 text-slate-400`}>Cargando…</div>}

        {data && !data.error && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              <div className={`${caja} p-3`}><div className="text-xs text-slate-400">Total</div><div className="text-xl font-semibold text-emerald-300">{n(total)}</div></div>
              {canales.map((c, i) => <div key={c} className={`${caja} p-3`}><div className="text-xs text-slate-400">{c}</div><div className="text-xl font-semibold">{n(totCanal[i])}</div></div>)}
            </div>
            <div className={`${caja} overflow-x-auto`}>
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="text-left p-2">Producto</th>
                    <th className="text-left p-2 hidden sm:table-cell">Proveedor</th>
                    {canales.map((c) => <th key={c} className="text-right p-2 whitespace-nowrap">{c}</th>)}
                    <th className="text-right p-2">Total</th>
                    <th className="text-right p-2 whitespace-nowrap">Por día</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((p) => (
                    <tr key={p.sku} className={`border-b border-slate-800/60 ${p.total ? '' : 'text-slate-500'}`}>
                      <td className="p-2"><div className="flex items-center gap-3"><Foto url={p.foto} alt={p.nombre} /><div><div>{p.nombre}</div><div className="text-xs text-slate-500">{p.sku} · {p.categoria}</div></div></div></td>
                      <td className="p-2 hidden sm:table-cell text-slate-400">{p.proveedor || '–'}</td>
                      {canales.map((c) => <td key={c} className="p-2 text-right tabular-nums">{n(p.porCanal[c] ?? 0)}</td>)}
                      <td className="p-2 text-right tabular-nums font-semibold">{n(p.total)}</td>
                      <td className="p-2 text-right tabular-nums text-slate-400">{p.total ? (p.total / nd).toLocaleString('es-AR', { maximumFractionDigits: 1 }) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
