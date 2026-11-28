'use client';

import { useEffect, useState } from 'react';
import AppHeader from '../components/AppHeader';
import AvisoTildador from '../components/AvisoTildador';
import CanalMarca, { type CanalId } from '../components/CanalMarca';
import CanalDailyChart from '../components/CanalDailyChart';
import HistoricoMensual from '../components/HistoricoMensual';
import { EmpretiendaManual, fetchEmpretiendaManual } from '@/lib/manual';
import { desdeAR, esRango, hastaAR, type Periodo } from '@/lib/periodo';

const fmt = (n: number) => '$' + n.toLocaleString('es-AR', { maximumFractionDigits: 0 });

const PERIODOS: { id: Periodo; label: string; titulo: string }[] = [
  { id: 'hoy', label: 'Hoy', titulo: 'Hoy' },
  { id: 'ayer', label: 'Ayer', titulo: 'Ayer' },
  { id: 'semana', label: 'Semana', titulo: 'Últimos 7 días' },
  { id: 'mes', label: 'Mes', titulo: 'Mes en curso' },
];

type Venta = { orders: number; amount: number };

// "hace 12 min", "hace 2 h"…
function hace(iso: string, ahora: number) {
  const min = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} d`;
}
type Estado<T> = { data: T | null; err: string };
const VACIO = { data: null, err: '' };

function useApi<T>(url: string): Estado<T> {
  const [s, setS] = useState<Estado<T> & { url: string }>({ ...VACIO, url: '' });
  useEffect(() => {
    let vivo = true;
    fetch(url, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => vivo && setS(d.error ? { data: null, err: d.error, url } : { data: d, err: '', url }))
      .catch((e) => vivo && setS({ data: null, err: String(e), url }));
    return () => { vivo = false; };
  }, [url]);
  return s.url === url ? s : VACIO; // mientras carga el período nuevo, no mostrar el anterior
}

export default function Canales() {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  // Rango a elección (calendario): Empretienda tiene datos por día desde el 1-oct-2026.
  const hoy = desdeAR('hoy');
  const [rDesde, setRDesde] = useState(`${hoy.slice(0, 8)}01`);
  const [rHasta, setRHasta] = useState(hoy);
  const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const titulo = esRango(periodo) ? `Del ${ddmm(desdeAR(periodo))} al ${ddmm(hastaAR(periodo))}` : PERIODOS.find((p) => p.id === periodo)?.titulo;
  const [grafico, setGrafico] = useState<CanalId | null>(null);
  const [sinIva, setSinIva] = useState(true); // CMV y margen sobre ventas netas de IVA, como el estado de resultados
  const ml = useApi<Venta & { ads: number | null; cmv?: number | null; sinCosto?: number }>(`/api/ml/periodo?periodo=${periodo}`);
  const dolar = useApi<{ compra: number; venta: number; fecha: string; meses: Record<string, number> }>('/api/dolar');
  const usd = (pesos: number) => (dolar.data?.venta ? `US$ ${Math.round(pesos / dolar.data.venta).toLocaleString('es-AR')}` : '');
  const shopify = useApi<Venta & { cmv?: { cmv: number; sinCosto: number; montoTransf: number } | { error: string } }>(`/api/shopify?periodo=${periodo}`);
  const meta = useApi<{ spend: number | null; motivo?: string }>(`/api/meta?periodo=${periodo}`);
  const metaShop = useApi<{ spend: number | null; motivo?: string }>(`/api/meta?cuenta=shopify&periodo=${periodo}`);
  const metaMay = useApi<{ spend: number | null; motivo?: string }>(`/api/meta?cuenta=mayorista&periodo=${periodo}`);
  const gads = useApi<{ spend: number | null; conversiones?: number; valor?: number; motivo?: string }>(`/api/google-ads?periodo=${periodo}`);
  const tiktok = useApi<{ spend: number | null; motivo?: string; fuente?: string }>(`/api/tiktok?periodo=${periodo}`);
  const mayorista = useApi<Venta & { tab: string }>(`/api/mayorista?periodo=${periodo}`);
  // Ventas del local del mes por medio de pago (MP Point/QR, efectivo, transferencias): para el IVA del Local.
  const localMes = useApi<{ amount: number; mp: { amount: number } }>('/api/local');
  // Caja propia del local (desde el 9-nov-2026); antes de esa fecha el local es «Acordar» de Empretienda.
  const caja = useApi<{ amount: number; orders: number }>(`/api/canales/local?periodo=${periodo}`);
  const posventa = useApi<Record<CanalId, number>>(`/api/posventa/costo?periodo=${periodo}`);
  const visitas = useApi<{ online: number | null; ml: number | null }>(`/api/canales/visitas?periodo=${periodo}`);
  const empRango = useApi<{ totalMonto: number; totalCant: number; acordarMonto: number; acordarCant: number; primerDia: string | null; desde: string }>(
    esRango(periodo) ? `/api/canales/empretienda?periodo=${periodo}` : '/api/canales/empretienda?periodo=mes');
  // Profit de cada canal = la ganancia de su pestaña de Rentabilidad (variable, después de pauta), para el mismo período.
  const rq = `desde=${desdeAR(periodo)}&hasta=${hastaAR(periodo)}`;
  type Gan = { ganancia: number; margen: number | null; sinCosto?: number; conCosto?: { margen: number | null; venta: number; excluidas: number } };
  const rTienda = useApi<{ total: Gan }>(`/api/tienda/rentabilidad?canal=online&${rq}`);
  const rMeli = useApi<{ total: Gan }>(`/api/ml/rentabilidad?${rq}`);
  const rLocal = useApi<Gan>(`/api/rentabilidad/canal?canal=local&${rq}`);
  const rMay = useApi<Gan>(`/api/rentabilidad/canal?canal=mayorista&${rq}`);
  const profit: Partial<Record<CanalId, Estado<Gan>>> = {
    online: { data: rTienda.data?.total ?? null, err: rTienda.err }, ml: { data: rMeli.data?.total ?? null, err: rMeli.err },
    local: rLocal, mayorista: rMay,
  };
  const [manual, setManual] = useState<EmpretiendaManual | null>(null);

  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    fetchEmpretiendaManual().then(setManual);
    const t = setInterval(() => setAhora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Empretienda (lo sube mateandobot): Acordar = Local, el resto = Online. Solo si es del período actual.
  // Con un rango del calendario, Empretienda sale de la suma de sus Métricas día por día (empretienda_diario).
  const emp = esRango(periodo)
    ? (empRango.data ? { ...empRango.data, updatedAt: '' } : null)
    : manual?.metricas?.find((m) => m.periodo === periodo && m.desde === desdeAR(periodo)) ?? null;
  const empFuente = esRango(periodo)
    ? (empRango.err ? `Error: ${empRango.err}` : !empRango.data ? 'Cargando…'
      : `Empretienda Métricas por día${empRango.data.primerDia && empRango.data.primerDia > empRango.data.desde ? ` (hay datos desde el ${ddmm(empRango.data.primerDia)})` : ''}`)
    : emp
      ? `Empretienda Métricas · ${new Date(emp.updatedAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
      : manual ? 'Sin datos de mateandobot para este período' : '';

  const fuente = (s: Estado<unknown>, ok: string) => (s.err ? `Error: ${s.err}` : s.data ? ok : 'Cargando…');
  const canales = [
    { id: 'online' as CanalId, nombre: 'Tienda Online (.com)', monto: emp ? emp.totalMonto - emp.acordarMonto : 0, cantidad: emp ? emp.totalCant - emp.acordarCant : 0, fuente: emp ? `${empFuente} (total − Acordar)` : empFuente, hace: emp?.updatedAt ? hace(emp.updatedAt, ahora) : '' },
    { id: 'ml' as CanalId, nombre: 'Mercado Libre', monto: ml.data?.amount ?? 0, cantidad: ml.data?.orders ?? 0, fuente: fuente(ml, 'API en vivo') },
    { id: 'local' as CanalId, nombre: 'Local Físico', monto: (emp?.acordarMonto ?? 0) + (caja.data?.amount ?? 0), cantidad: (emp?.acordarCant ?? 0) + (caja.data?.orders ?? 0),
      fuente: caja.err ? `Error caja: ${caja.err}` : desdeAR(periodo) >= '2026-11-09' ? 'Caja del local (mateando-local)' : `Hasta 8-nov: ${emp ? `${empFuente} (Acordar)` : empFuente} · desde 9-nov: caja del local`,
      hace: emp?.updatedAt && desdeAR(periodo) < '2026-11-09' ? hace(emp.updatedAt, ahora) : '' },
    { id: 'shopify' as CanalId, nombre: 'Shopify (mateando.com)', monto: shopify.data?.amount ?? 0, cantidad: shopify.data?.orders ?? 0, fuente: fuente(shopify, 'API en vivo · lo que pagó el cliente (pedidos pagados, sin envío)') },
    { id: 'mayorista' as CanalId, nombre: 'Mayorista', monto: mayorista.data?.amount ?? 0, cantidad: mayorista.data?.orders ?? 0, fuente: fuente(mayorista, `Google Sheets (${mayorista.data?.tab ?? '—'})`) },
  ];

  // ROAS: ML con su pauta propia (Product Ads); Meta (2 cuentas), Google Ads y TikTok son la pauta de la Tienda Online.
  const monto = (id: CanalId) => canales.find((c) => c.id === id)?.monto ?? 0;
  // Google Ads: solo las ventas que Google se atribuye (sus conversiones), no toda la Tienda Online. Si la conversión no
  // trae el monto de la venta (hoy vale 1 cada una), se valoriza con el ticket promedio de la Tienda Online.
  const gConv = gads.data?.conversiones ?? 0;
  const gValorReal = (gads.data?.valor ?? 0) > gConv * 2;
  const ticketOnline = (canales.find((c) => c.id === 'online')?.cantidad ?? 0) ? monto('online') / (canales.find((c) => c.id === 'online')?.cantidad ?? 1) : 0;
  const googleVentas = gValorReal ? gads.data?.valor ?? 0 : gConv * ticketOnline;
  const googleDetalle = `${Math.round(gConv).toLocaleString('es-AR')} ventas atribuidas por Google${gValorReal ? '' : ` × ticket promedio ${fmt(ticketOnline)}`} · cuenta 534-660-6046`;
  const roas = [
    { nombre: 'Mercado Libre', canal: 'ml' as CanalId, detalle: 'Product Ads (API ML)', ventas: monto('ml'), pauta: ml.data ? ml.data.ads : undefined, falta: 'No se pudo leer la publicidad de ML' },
    { nombre: 'Meta Shopify', canal: 'shopify' as CanalId, detalle: 'Shopify (mateando.com) · cuenta MATEANDO - SHOPIFY (+8% comisión)', ventas: monto('shopify'), pauta: metaShop.data ? metaShop.data.spend : undefined, falta: metaShop.data?.motivo ?? '' },
    { nombre: 'Meta Mayorista', canal: 'mayorista' as CanalId, detalle: 'Mayorista · cuenta MATEANDO-MANYCHAT (mensajes, +8% comisión)', ventas: monto('mayorista'), pauta: metaMay.data ? metaMay.data.spend : undefined, falta: metaMay.data?.motivo ?? '' },
    { nombre: 'Meta Ads', canal: 'online' as CanalId, detalle: 'Tienda Online (Empretienda) · 2 cuentas (MATEANDO2 +8% comisión)', ventas: monto('online'), pauta: meta.data ? meta.data.spend : undefined, falta: meta.data?.motivo ?? '' },
    { nombre: 'Google Ads', canal: 'online' as CanalId, detalle: googleDetalle, ventas: googleVentas, pauta: gads.data ? gads.data.spend : undefined, falta: gads.data?.motivo ?? '' },
    { nombre: 'TikTok Ads', canal: 'online' as CanalId, detalle: `Tienda Online (Empretienda) · ANDOMAT 611 SRL${tiktok.data?.fuente ? ` · ${tiktok.data.fuente}` : ''}`, ventas: monto('online'), pauta: tiktok.data ? tiktok.data.spend : undefined, falta: tiktok.data?.motivo ?? '' },
  ];
  // Tienda Online junta: Meta + Google + TikTok contra las mismas ventas
  const pautaOnline = roas.filter((r) => r.canal === 'online' && r.pauta != null).reduce((s, r) => s + (r.pauta ?? 0), 0);
  const fmtRoas = (v: number, p: number | null | undefined) => (p ? `${(v / p).toFixed(1)}x` : '—');
  // Pauta y ROAS en 5 bloques (Juampi, 16-nov-2026): Meta + Empretienda, Ecommerce total, Mercado Libre, Mayorista y
  // General. En cada bloque: sus ventas contra la suma de su pauta; abajo, el gasto de cada cuenta.
  const fila = (nombre: string) => roas.find((r) => r.nombre === nombre)!;
  type Pieza = { nombre: string; detalle: string; pauta: number | null | undefined; falta: string; extra?: string };
  const pieza = (nombre: string, extra?: string): Pieza => { const r = fila(nombre); return { nombre: r.nombre, detalle: r.detalle, pauta: r.pauta, falta: r.falta, extra }; };
  const sumaPauta = (ps: Pieza[]) => (ps.some((x) => x.pauta === undefined) ? undefined : ps.reduce((t, x) => t + (x.pauta ?? 0), 0));
  const ventaTotal = canales.reduce((t, c) => t + c.monto, 0);
  const bloques: { titulo: string; detalle: string; ventas: number; piezas: Pieza[] }[] = [
    { titulo: 'Meta + Empretienda', detalle: 'Venta de la Tienda Online contra la pauta de Meta (2 cuentas)', ventas: monto('online'), piezas: [pieza('Meta Ads')] },
    { titulo: 'Ecommerce total', detalle: 'Tienda Online + Shopify contra Meta, Meta Shopify, Google y TikTok', ventas: monto('online') + monto('shopify'),
      piezas: [pieza('Meta Ads'), pieza('Meta Shopify'), pieza('Google Ads', `${fmt(googleVentas)} atribuidas por Google · ROAS ${fmtRoas(googleVentas, fila('Google Ads').pauta)}`), pieza('TikTok Ads')] },
    { titulo: 'Mercado Libre', detalle: 'Venta de Meli contra Mercado Libre Ads', ventas: monto('ml'), piezas: [pieza('Mercado Libre')] },
    { titulo: 'Mayorista', detalle: 'Venta mayorista contra la pauta de Meta Mayorista', ventas: monto('mayorista'), piezas: [pieza('Meta Mayorista')] },
    { titulo: 'General Mateando', detalle: 'Toda la venta (todos los canales, también el Local) contra toda la pauta', ventas: ventaTotal, piezas: roas.map((r) => pieza(r.nombre)) },
  ];
  // Visitas y conversión: Tienda Online = sesiones de GA4; Meli = visitas a las publicaciones. Conversión = ventas ÷ visitas.
  const cantidad = (id: CanalId) => canales.find((c) => c.id === id)?.cantidad ?? 0;
  const filasVisitas = [
    { id: 'online' as CanalId, fuente: 'Google Analytics', visitas: visitas.data ? visitas.data.online : undefined, pauta: pautaOnline },
    { id: 'ml' as CanalId, fuente: 'visitas a las publicaciones', visitas: visitas.data ? visitas.data.ml : undefined, pauta: ml.data?.ads ?? 0 },
  ];
  const fmtNum = (n: number) => Math.round(n).toLocaleString('es-AR');
  const fmtConv = (v: number | null | undefined, c: number) =>
    v ? (c / v * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%' : '—';

  // CMV: Empretienda calcula el % de costo sobre el "Listado de productos" (scripts/cmv) y se aplica a la facturación
  // de la tabla; Meli usa los costos de Escalafy por MLA; Shopify el SKU de cada producto con la planilla Costos JP.
  const cmvEmp = manual?.cmv?.find((c) => c.periodo === periodo) ?? null;
  const pct = (cmv: number, fact: number) => (fact > 0 ? cmv / fact : null);
  const shopCmv = shopify.data?.cmv && 'cmv' in shopify.data.cmv ? shopify.data.cmv : null;
  // Parte de las ventas que lleva IVA, según medio de pago (JP, 21-oct-2026): Meli todo; Tienda Online y Shopify todo
  // menos transferencia; Local solo Mercado Pago (Point/QR), con el reparto del mes del panel del local.
  // Sin el dato de medio de pago se asume que todo lleva IVA.
  const share = (parte: number | null | undefined, total: number, sinDato: number) =>
    parte != null && total > 0 ? Math.min(1, Math.max(0, parte / total)) : sinDato;
  const partConIva = (id: CanalId, fact: number) =>
    id === 'online' ? 1 - share(cmvEmp?.onlineTransf, fact, 0)
      : id === 'shopify' ? 1 - share(shopCmv?.montoTransf, fact, 0)
      : id === 'local' ? share(localMes.data?.mp.amount, localMes.data?.amount ?? 0, 1)
      : 1;
  const filasCmv = [
    { id: 'online' as CanalId, fact: monto('online'), pct: cmvEmp ? pct(cmvEmp.onlineCmv + cmvEmp.onlinePack, cmvEmp.onlineFact) : null, nota: 'productos + packaging y caja de despacho' },
    { id: 'ml' as CanalId, fact: monto('ml'), pct: ml.data?.cmv != null ? pct(ml.data.cmv, monto('ml')) : null, nota: ml.data?.sinCosto ? `costos Escalafy · ${ml.data.sinCosto} u. sin costo` : 'costos Escalafy (con bombilla y packaging)' },
    { id: 'local' as CanalId, fact: monto('local'), pct: cmvEmp ? pct(cmvEmp.localCmv + cmvEmp.localPack, cmvEmp.localFact) : null, nota: 'productos + 1 bolsa por pedido' },
    { id: 'shopify' as CanalId, fact: monto('shopify'), pct: shopCmv ? pct(shopCmv.cmv, monto('shopify')) : null, nota: shopCmv?.sinCosto ? `planilla de costos por SKU · ${shopCmv.sinCosto} u. sin costo` : 'planilla de costos por SKU' },
  ].map((f) => ({ ...f, cmv: f.pct != null ? Math.round(f.pct * f.fact) : null, iva: partConIva(f.id, f.fact) }));
  const pv = (id: CanalId) => posventa.data?.[id] ?? 0; // costo de posventa (planilla POSTVENTA - MAU)
  const conCmv = filasCmv.filter((f) => f.cmv != null);
  const pvTotal = conCmv.reduce((s, f) => s + pv(f.id), 0);
  const cmvTotal = conCmv.reduce((s, f) => s + (f.cmv ?? 0), 0);
  const fmtPct = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);
  // Ventas sin IVA: a la parte que lleva IVA se le saca el 21% (los costos ya son netos de IVA). El CMV en $ no cambia.
  const neto = (f: { fact: number; iva: number }) => (sinIva ? f.fact * (1 - f.iva + f.iva / 1.21) : f.fact);
  const netoTotal = (fs: { fact: number; iva: number }[]) => fs.reduce((s, f) => s + neto(f), 0);

  const totalGeneral = canales.reduce((s, c) => s + c.monto, 0);
  const totalVentas = canales.reduce((s, c) => s + c.cantidad, 0);
  const cargando = !manual || !ml.data || !shopify.data || !mayorista.data;

  return (
    <div className="min-h-screen bg-slate-950">
      <AppHeader title="Ventas por canal" width="5xl" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex items-center gap-x-4 gap-y-1 flex-wrap rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-sm">
          <span className="font-semibold text-emerald-300">💵 Dólar blue</span>
          {dolar.data ? (
            <>
              <span>Compra <b className="tabular-nums">{fmt(dolar.data.compra)}</b></span>
              <span>Venta <b className="tabular-nums">{fmt(dolar.data.venta)}</b></span>
              <span className="text-xs text-slate-500">
                {new Date(dolar.data.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · los dólares se calculan con el blue venta
              </span>
            </>
          ) : (
            <span className="text-slate-500">{dolar.err ? 'No se pudo leer la cotización' : 'Cargando…'}</span>
          )}
        </div>
        <AvisoTildador />
        <section className="bg-slate-900 rounded-2xl border border-slate-800 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <h2 className="text-lg font-semibold">{titulo}</h2>
            <div className="inline-flex rounded-lg border border-slate-800 p-0.5 bg-slate-950">
              {PERIODOS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPeriodo(p.id)}
                  className={`px-3 py-1.5 text-sm rounded-md transition-colors ${periodo === p.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-100'}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 -mt-2 mb-4 text-sm">
            <span className="text-slate-400">De</span>
            <input type="date" className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-1.5 text-slate-100" value={rDesde} min="2026-01-01" max={rHasta}
              onChange={(e) => setRDesde(e.target.value)} />
            <span className="text-slate-400">a</span>
            <input type="date" className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-1.5 text-slate-100" value={rHasta} min={rDesde} max={hoy}
              onChange={(e) => setRHasta(e.target.value)} />
            <button disabled={!rDesde || !rHasta || rDesde > rHasta}
              onClick={() => setPeriodo(`${rDesde}_${rHasta}`)}
              className={`px-3 py-1.5 rounded-md transition-colors disabled:opacity-40 ${esRango(periodo) ? 'bg-emerald-600 text-white' : 'border border-slate-800 text-slate-300 hover:text-white'}`}>
              Ver rango
            </button>
          </div>
          <table className={`w-full text-sm ${cargando ? 'opacity-60' : ''}`}>
            <thead className="text-left text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2">Canal</th>
                <th className="text-right"><span className="sm:hidden">$</span><span className="hidden sm:inline">Facturación</span></th>
                <th className="text-right pl-4">Ventas</th>
                <th className="text-right pl-4">Profit</th>
                <th className="hidden sm:table-cell text-right pl-4">Fuente</th>
              </tr>
            </thead>
            <tbody>
              {canales.map((c) => (
                <tr key={c.nombre} onClick={() => setGrafico((g) => (g === c.id ? null : c.id))}
                  className={`border-t border-slate-900 cursor-pointer hover:bg-slate-800/40 ${grafico === c.id ? 'bg-slate-800/60' : ''}`}>
                  <td className="py-3 font-medium">
                    <span className="inline-flex items-center gap-2 flex-wrap" title={c.nombre}>
                      <CanalMarca id={c.id} />
                      <span className={`text-xs ${grafico === c.id ? 'opacity-100' : 'opacity-50'}`}>📊</span>
                      {'hace' in c && c.hace && <span className="text-[11px] font-normal text-slate-500">({c.hace === 'recién' ? 'actualizado recién' : `actualizado ${c.hace}`})</span>}
                    </span>
                    {c.fuente.startsWith('Error') && <div className="sm:hidden text-xs font-normal text-red-400">{c.fuente}</div>}
                  </td>
                  <td className="text-right tabular-nums">
                    {fmt(c.monto)}
                    {c.monto > 0 && <div className="text-[11px] text-slate-500">{usd(c.monto)}</div>}
                  </td>
                  <td className="text-right tabular-nums pl-4">{c.cantidad}</td>
                  <td className="text-right tabular-nums pl-4">
                    {(() => {
                      const g = profit[c.id];
                      if (!g) return <span className="text-slate-600" title="Sin cálculo de rentabilidad">—</span>;
                      if (g.err) return <span className="text-xs text-red-400" title={g.err}>error</span>;
                      if (!g.data) return <span className="text-slate-500">…</span>;
                      const m = g.data.conCosto ? g.data.conCosto.margen : g.data.margen;
                      const fuera = g.data.conCosto?.excluidas ?? 0;
                      return (
                        <>
                          <span className={m != null && m < 0 ? 'text-rose-400' : 'text-emerald-300'}>{m == null ? '—' : `${Math.round(m * 100)}%`}</span>
                          {fuera > 0 && <div className="text-[11px] text-amber-400" title="Ventas con productos sin costo: no entran en el %">{fuera} sin costo, fuera</div>}
                        </>
                      );
                    })()}
                  </td>
                  <td className="hidden sm:table-cell text-right text-xs text-slate-500 pl-4">{c.fuente}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-700 font-bold">
                <td className="py-3">Total</td>
                <td className="text-right tabular-nums">
                  {fmt(totalGeneral)}
                  <div className="text-xs font-semibold text-emerald-300">{usd(totalGeneral)}</div>
                </td>
                <td className="text-right tabular-nums pl-4">{totalVentas}</td>
                <td className="text-right tabular-nums pl-4">
                  {Object.values(profit).every((g) => g?.data) ? (() => {
                    // % total = suma de lo que gana cada canal sobre sus ventas con costo ÷ esas ventas.
                    let gan = 0, ven = 0;
                    for (const g of Object.values(profit)) {
                      const cc = g?.data?.conCosto;
                      if (cc?.margen != null) { gan += cc.margen * cc.venta; ven += cc.venta; }
                    }
                    const t = ven ? gan / ven : null;
                    return <span className={t != null && t < 0 ? 'text-rose-400' : 'text-emerald-300'} title="Tienda + Meli + Local + Mayorista, sin las ventas sin costo (Shopify sin cálculo)">{t == null ? '—' : `${Math.round(t * 100)}%`}</span>;
                  })() : <span className="text-slate-500 font-normal">…</span>}
                </td>
                <td className="hidden sm:table-cell"></td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-slate-500 mt-3">
            Tienda Online sale de Métricas de Empretienda; Local Físico: hasta el 8-nov «Acordar» de Empretienda, desde el 9-nov la caja propia del local; se actualizan solas cada 30 min (GitHub Actions, no hace falta la Mac).
            Semana = últimos 7 días contando hoy.
          </p>
          <p className="text-xs text-slate-500 mt-1">Tocá un canal para ver su gráfico por día.</p>
        </section>

        {grafico && <CanalDailyChart canal={grafico} onClose={() => setGrafico(null)} />}

        <section className="bg-slate-900 rounded-2xl border border-slate-800 p-4 sm:p-6">
          <h2 className="text-lg font-semibold mb-4">Pauta y ROAS</h2>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2">Pauta</th>
                <th className="text-right">Ventas</th>
                <th className="text-right pl-4">Gasto</th>
                <th className="text-right pl-4">ROAS</th>
              </tr>
            </thead>
            {bloques.map((b, i) => {
              const gasto = sumaPauta(b.piezas);
              const general = i === bloques.length - 1;
              return (
                <tbody key={b.titulo} className={general ? 'border-t-2 border-slate-700' : 'border-t border-slate-800'}>
                  <tr className={general ? 'font-bold' : 'font-semibold bg-slate-950/40'}>
                    <td className="py-3 pl-2">
                      {i + 1}. {b.titulo}
                    </td>
                    <td className="text-right tabular-nums">{fmt(b.ventas)}</td>
                    <td className="text-right tabular-nums pl-4">{gasto === undefined ? '…' : fmt(gasto)}</td>
                    <td className="text-right tabular-nums pl-4 text-emerald-300">{fmtRoas(b.ventas, gasto)}</td>
                  </tr>
                  {(b.piezas.length > 1 || b.piezas[0].pauta === null) && b.piezas.map((x) => (
                    <tr key={x.nombre} className="text-slate-400">
                      <td className="py-1.5 pl-6 text-xs">
                        {x.nombre}
                        {x.pauta === null && <span className="text-amber-400"> · {x.falta}</span>}
                      </td>
                      <td />
                      <td className="text-right tabular-nums pl-4 text-xs">{x.pauta === undefined ? '…' : x.pauta === null ? '—' : fmt(x.pauta)}</td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>

          <h3 className="text-sm font-semibold text-slate-200 mt-6 mb-2">Visitas y conversión</h3>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2">Canal</th>
                <th className="text-right">Visitas</th>
                <th className="text-right pl-4">Ventas</th>
                <th className="text-right pl-4">Conversión</th>
                <th className="hidden sm:table-cell text-right pl-4">Pauta por visita</th>
              </tr>
            </thead>
            <tbody>
              {filasVisitas.map((f) => (
                <tr key={f.id} className="border-t border-slate-900">
                  <td className="py-3 font-medium">
                    <CanalMarca id={f.id} />
                    <div className="text-xs font-normal text-slate-500 mt-1">{f.visitas === null ? <span className="text-amber-400">No se pudieron leer las visitas</span> : f.fuente}</div>
                  </td>
                  <td className="text-right tabular-nums">{f.visitas === undefined ? '…' : f.visitas === null ? '—' : fmtNum(f.visitas)}</td>
                  <td className="text-right tabular-nums pl-4">{fmtNum(cantidad(f.id))}</td>
                  <td className="text-right tabular-nums pl-4 font-bold text-emerald-300">{fmtConv(f.visitas, cantidad(f.id))}</td>
                  <td className="hidden sm:table-cell text-right tabular-nums pl-4 text-slate-400">{f.visitas && f.pauta ? fmt(f.pauta / f.visitas) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500 mt-3">
            Conversión = ventas ÷ visitas del mismo período. Tienda Online: sesiones de Google Analytics en mateandoarg.com contra las ventas online (sin Local).
            Mercado Libre: visitas a todas las publicaciones contra los pedidos. Pauta por visita = gasto en pauta del canal ÷ visitas. Shopify todavía no tiene fuente de visitas.
          </p>
        </section>
        <section className="bg-slate-900 rounded-2xl border border-slate-800 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <h2 className="text-lg font-semibold">CMV, posventa y margen</h2>
            <div className="inline-flex rounded-lg border border-slate-800 p-0.5 bg-slate-950">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  onClick={() => setSinIva(v)}
                  className={`px-3 py-1.5 text-sm rounded-md transition-colors ${sinIva === v ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-100'}`}
                >
                  {v ? 'Sin IVA' : 'Con IVA'}
                </button>
              ))}
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2">Canal</th>
                <th className="hidden sm:table-cell text-right">Ventas {sinIva ? 'sin' : 'con'} IVA</th>
                <th className="text-right sm:pl-4">CMV</th>
                <th className="text-right pl-4">% costo</th>
                <th className="text-right pl-4">Posventa</th>
                <th className="text-right pl-4">Margen</th>
              </tr>
            </thead>
            <tbody>
              {filasCmv.map((f) => (
                <tr key={f.id} className="border-t border-slate-900">
                  <td className="py-3 font-medium">
                    <CanalMarca id={f.id} />
                    <div className="text-xs font-normal text-slate-500 mt-1">{f.nota}</div>
                  </td>
                  <td className="hidden sm:table-cell text-right tabular-nums">{fmt(neto(f))}</td>
                  <td className="text-right tabular-nums sm:pl-4">{f.cmv == null ? '—' : fmt(f.cmv)}</td>
                  <td className="text-right tabular-nums pl-4">{f.cmv == null ? '—' : fmtPct(pct(f.cmv, neto(f)))}</td>
                  <td className="text-right tabular-nums pl-4 text-slate-400">{posventa.data ? fmt(pv(f.id)) : '…'}</td>
                  <td className="text-right tabular-nums pl-4 font-bold text-emerald-300">{f.cmv == null ? '—' : fmt(neto(f) - f.cmv - pv(f.id))}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-700 font-bold">
                <td className="py-3">Total con CMV</td>
                <td className="hidden sm:table-cell text-right tabular-nums">{fmt(netoTotal(conCmv))}</td>
                <td className="text-right tabular-nums sm:pl-4">{fmt(cmvTotal)}</td>
                <td className="text-right tabular-nums pl-4">{fmtPct(pct(cmvTotal, netoTotal(conCmv)))}</td>
                <td className="text-right tabular-nums pl-4 text-slate-400">{fmt(pvTotal)}</td>
                <td className="text-right tabular-nums pl-4 text-emerald-300">{fmt(netoTotal(conCmv) - cmvTotal - pvTotal)}</td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-slate-500 mt-3">
            Margen = ventas − CMV − posventa (costo de los reclamos del período, planilla POSTVENTA - MAU), antes de comisiones, envíos y pauta. Costos netos de IVA. «Sin IVA» saca el 21% solo de lo que lleva IVA
            (como en un estado de resultados): Meli todo; Tienda Online y Shopify todo menos transferencia; Local solo Mercado Pago (reparto del mes).
            Tienda Online y Local: % de costo del listado de productos de Empretienda (se actualiza cada 30 min) aplicado a su facturación. Mayorista todavía no tiene CMV.
          </p>
        </section>
        <HistoricoMensual />
      </main>
    </div>
  );
}

