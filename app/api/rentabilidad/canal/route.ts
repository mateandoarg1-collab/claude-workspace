import { google } from 'googleapis';
import { conCache } from '@/lib/cache';
import { getAuth } from '@/lib/sheets';
import { RECARGO } from '@/lib/anuncios';
import { CORTE_CAJA } from '@/lib/localCajaPeriodo';
import { sucursalDe, type Sucursal } from '@/lib/localSucursal';
import { catalogo, equivalencias, type Producto } from '@/lib/stock';
import { margenConCosto } from '@/lib/margenConCosto';
import { getCostosTienda, normalizar, vigentes, type CostoProducto } from '@/lib/costosTienda';

export const dynamic = 'force-dynamic';

// Rentabilidad VARIABLE del Local y de Mayorista (?canal=local|mayorista&periodo=hoy|ayer|semana|mes|mesant), para
// /rentabilidad (solapas Local y Mayorista). Mismo criterio que Tienda y Meli: neto de IVA, sin costos fijos.
//  - Local: pestaña "Rentabilidad Local" (la arma scripts/local-rentabilidad.mjs cada hora en DonWeb), venta por venta
//    de la caja propia (desde el 9-nov-2026). Tarjeta/QR: IVA, comisión real de MP, IIBB 5%, deb/cred 1,2%.
//    Transferencia: 3,25% financiera. Efectivo/USD/EUR: nada. Costo de producto + una bolsa por pedido.
//  - Mayorista: del Excel mayorista (ver mayorista() abajo) y la pauta de Meta Mayorista (con el recargo de la cuenta).
const EFECTIVO = '1Gy8M6ccHZr-BX86bC2CHW5M2Ryzz8LX7EmHaZvX57wc';
const MAYORISTA = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const IIBB = 0.05, DEB_CRED = 0.012;

function rango(p: string) {
  const ar = new Date(Date.now() - 3 * 3600e3);
  const dia = (d: Date) => d.toISOString().slice(0, 10);
  const hoy = dia(ar);
  const menos = (n: number) => { const d = new Date(ar); d.setUTCDate(d.getUTCDate() - n); return dia(d); };
  if (p === 'hoy') return { desde: hoy, hasta: hoy };
  if (p === 'ayer') return { desde: menos(1), hasta: menos(1) };
  if (p === 'semana') return { desde: menos(6), hasta: hoy };
  if (p === 'mesant') {
    const d = new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth() - 1, 1));
    const f = new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 0));
    return { desde: dia(d), hasta: dia(f) };
  }
  return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy };
}

export type Linea = { clave: string; nombre: string; monto: number; nota?: string };
// faltan: nombres de los productos de la venta que no tienen costo (para el aviso «Faltan X costos»)
export type Orden = { id: string; fecha: string; detalle: string; venta: number; costo: number; ganancia: number; sinCosto: boolean; faltan?: string[] };

const sheets = () => google.sheets({ version: 'v4', auth: getAuth() });
const get = async (id: string, range: string) =>
  (await sheets().spreadsheets.values.get({ spreadsheetId: id, range, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];

// Días del local antes del corte (Empretienda «Acordar»): la misma cuenta de Rentabilidad Tienda con canal=local.
type TiendaLocal = { total: Record<string, number>; ventas: { numero: string; fecha: string; creada: string; venta: number; costo: number; packaging: number; neto: number; sin_costo: number }[] };
async function empretiendaLocal(origen: string, desde: string, hasta: string): Promise<TiendaLocal | null> {
  const fin = hasta < CORTE_CAJA ? hasta : '2026-11-08';
  if (desde > fin) return null;
  const r = await fetch(`${origen}/api/tienda/rentabilidad?canal=local&desde=${desde}&hasta=${fin}`, { cache: 'no-store' }).then((x) => x.json());
  if (r.error) throw new Error(`Rentabilidad Tienda (local): ${r.error}`);
  return r;
}

// sucursal: 'palermo' | 'guemes' (col O de Rentabilidad Local; vacía = Palermo) o null = los dos. Las ventas de
// Empretienda (antes del 9-nov) son todas de Palermo.
async function local(desde: string, hasta: string, origen: string, sucursal: Sucursal | null) {
  const [todas, emp] = await Promise.all([get(EFECTIVO, "'Rentabilidad Local'!A2:O"), sucursal === 'guemes' ? null : empretiendaLocal(origen, desde, hasta)]);
  const filas = todas.filter((f) => {
    const d = String(f[1] ?? '').slice(0, 10);
    return f[0] && d >= desde && d <= hasta && (!sucursal || sucursalDe(f[14]) === sucursal);
  });
  const s = (i: number) => filas.reduce((t, f) => t + (Number(f[i]) || 0), 0);
  const e = (k: string) => Number(emp?.total[k] ?? 0);
  const venta = s(3), iva = s(7);
  const partes = [filas.length ? `${filas.length} de la caja` : '', emp?.ventas.length ? `${emp.ventas.length} de Empretienda (hasta el 8-nov)` : ''].filter(Boolean).join(' + ');
  const lineas: Linea[] = [
    { clave: 'venta', nombre: 'Venta neta', monto: venta - iva + e('venta'), nota: 'sin IVA lo facturado (tarjeta y QR); efectivo y transferencias enteros' },
    { clave: 'comision', nombre: 'Comisión de cobro', monto: -(s(6) + s(10) + e('comision')), nota: 'Mercado Pago real de cada pago; transferencias 3,25% de la financiera' },
    { clave: 'iibb', nombre: 'IIBB', monto: -(s(8) + e('impuestos')), nota: '5% de lo facturado sin IVA' },
    { clave: 'debcred', nombre: 'Imp. débitos y créditos', monto: -(s(9) + e('deb_cred')), nota: '1,2% de lo facturado' },
    { clave: 'cmv', nombre: 'Costo de producto', monto: -(s(4) + e('costo')) },
    { clave: 'pack', nombre: 'Bolsa', monto: -(s(5) + e('packaging')), nota: 'una por pedido' },
  ];
  const ordenes: Orden[] = filas.map((f) => ({
    id: `N° ${f[0]}`, fecha: String(f[1]), detalle: 'caja', venta: (Number(f[3]) || 0) - (Number(f[7]) || 0), costo: (Number(f[4]) || 0) + (Number(f[5]) || 0),
    ganancia: Number(f[11]) || 0, sinCosto: !!f[12], faltan: String(f[12] ?? '').split(' | ').map((x) => x.trim()).filter(Boolean),
  }));
  for (const v of emp?.ventas ?? []) ordenes.push({ id: `#${v.numero}`, fecha: v.fecha, detalle: 'Empretienda (Acordar)', venta: v.venta, costo: v.costo + v.packaging, ganancia: v.neto, sinCosto: v.sin_costo > 0 });
  return { lineas, ordenes, ventaBruta: venta + e('venta'), nota: partes ? `Pedidos: ${partes}. Desde el 9-nov el local sale de la caja; antes, de los pedidos «Acordar» de Empretienda.` : '' };
}

async function pautaMayorista(desde: string, hasta: string) {
  const token = process.env.META_MAYORISTA_TOKEN;
  const cuentas = (process.env.META_MAYORISTA_ACCOUNTS ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!token || !cuentas.length) return 0;
  const range = encodeURIComponent(JSON.stringify({ since: desde, until: hasta }));
  const g = await Promise.all(cuentas.map(async (c) => {
    const j = await fetch(`https://graph.facebook.com/v21.0/${c}/insights?fields=spend&time_range=${range}&access_token=${token}`, { cache: 'no-store' }).then((r) => r.json());
    if (j.error) throw new Error(`Meta Mayorista: ${j.error.message}`);
    return Number(j.data?.[0]?.spend ?? 0) * (RECARGO[c] ?? 1);
  }));
  return g.reduce((a, b) => a + b, 0);
}

// Mayorista (Juampi, 18-nov-2026): del Excel, pestaña de cada mes ("NOV 26", "SEPT 26", "FEB 26."), porque los
// vendedores siguen cargando ahí. Cada pedido empieza en la fila con fecha (dd/mm) en A; sus filas siguientes suman
// productos (C unidades, D producto, E personalizado) y montos (K neto, L IVA, M total). Venta neta = M − L. Con IVA =
// facturado: IIBB 5% del neto y deb/cred 1,2% del total. Costo = unidades × costo del producto en App Productos (los
// nombres viejos del Excel ya están ahí con su costo; si no, el del producto del catálogo al que equivalen) +
// grabado ($1.100 por unidad) si es personalizado.
const MES_TAB = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const plata = (x: unknown) => {
  const t = String(x ?? '').replace(/[$\s]/g, '');
  if (!t) return 0;
  // «$1.234.567,89», «$608.000» (puntos de miles sin decimales) o «734530,5»
  return Number(t.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t) || 0;
};
async function mayorista(desde: string, hasta: string) {
  const s = sheets();
  const [meta, prod, pauta, cat, eqs, manuales] = await Promise.all([
    s.spreadsheets.get({ spreadsheetId: MAYORISTA, fields: 'sheets.properties.title' }),
    get(MAYORISTA, "'App Productos'!A2:G"),
    pautaMayorista(desde, hasta),
    catalogo().catch(() => [] as Producto[]),
    equivalencias().catch(() => new Map<string, [string, number][]>()),
    getCostosTienda().catch(() => [] as CostoProducto[]),
  ]);
  // Último respaldo (31-dic-2026): el costo cargado a mano con ese mismo nombre en la pantalla de costos (pestaña
  // costos_tienda, sección «Otros canales»), para los nombres que no están ni en App Productos ni en Costos JP.
  const aMano = vigentes(manuales);
  const titulos = (meta.data.sheets ?? []).map((h) => String(h.properties?.title ?? ''));
  const costoDe = new Map(prod.map((f) => [String(f[0]).trim().toLowerCase(), Number(f[2]) || 0]));
  const sinTilde = (t: string) => t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  const costo = (nombre: string, fecha = '') => {
    const k = nombre.trim().toLowerCase();
    const f = prod.find((x) => String(x[0]).trim().toLowerCase() === k) ?? prod.find((x) => sinTilde(String(x[0])) === sinTilde(nombre));
    const propio = f ? Number(f[2]) || 0 : costoDe.get(k) ?? 0;
    const cat = f?.[6] ? costoDe.get(String(f[6]).trim().toLowerCase()) ?? 0 : 0;
    // Desde nov-2026 (Juampi, 28-nov): varios costos propios de App Productos son totales de un pedido, no unitarios
    // (p. ej. «RANCHERO NEGRO» $68.204). Si el propio supera 1,5× el del producto del catálogo, vale el del catálogo.
    if (fecha >= '2026-11-01' && cat && propio > cat * 1.5) return cat;
    return propio || cat;
  };
  // Respaldo (Juampi, 17-dic-2026: «en mi planilla Costos está»): si App Productos no tiene el producto, el costo sale
  // de Costos JP: 1) su equivalencia Mayorista (Stock Equivalencias → SKUs); 2) el producto de Costos JP con el mismo
  // nombre; 3) el más parecido: el que tiene casi todas las palabras de la venta (≥ 75%, al menos 2) y sin empate.
  const costoSku = new Map(cat.map((p) => [p.sku, p.costo ?? 0]));
  const palabras = (t: string) => sinTilde(t).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const costoJP = (nombre: string) => {
    const eq = [...eqs].find(([k]) => k.startsWith('Mayorista|') && sinTilde(k.slice(10)) === sinTilde(nombre))?.[1];
    if (eq?.length && eq.every(([sku]) => costoSku.get(sku))) return eq.reduce((t, [sku, n]) => t + n * (costoSku.get(sku) ?? 0), 0);
    const igual = cat.find((p) => p.costo && sinTilde(p.nombre) === sinTilde(nombre));
    if (igual) return igual.costo ?? 0;
    const ws = palabras(nombre);
    const puntajes = cat.filter((p) => p.costo).map((p) => { const pw = new Set(palabras(p.nombre)); return { p, n: ws.filter((w) => pw.has(w)).length }; })
      .filter((x) => x.n >= 2 && x.n / ws.length >= 0.75).sort((a, b) => b.n - a.n);
    return puntajes.length && (puntajes.length === 1 || puntajes[0].n > puntajes[1].n) ? puntajes[0].p.costo ?? 0 : 0;
  };
  const GRABADO = costoDe.get('personalización (grabado láser)') ?? 1100;
  // meses del rango → pestañas
  const meses: string[] = [];
  for (let d = new Date(`${desde.slice(0, 7)}-01T12:00:00Z`); d.toISOString().slice(0, 7) <= hasta.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) meses.push(d.toISOString().slice(0, 7));
  type P = { nro: string; fecha: string; cliente: string; vendedor: string; total: number; iva: number; costo: number; sinCosto: string[] };
  const ps: P[] = [];
  for (const mes of meses) {
    const [y, m] = mes.split('-').map(Number);
    const tab = titulos.find((t) => t.toUpperCase().startsWith(MES_TAB[m - 1]) && t.replace(/\D/g, '') === String(y).slice(2));
    if (!tab) continue;
    // con formato: la fecha «2/11» sin formato vendría como número de serie
    const filas = (await s.spreadsheets.values.get({ spreadsheetId: MAYORISTA, range: `'${tab}'!A3:M` })).data.values ?? [];
    let actual: P | null = null;
    for (const r of filas) {
      const a = String(r[0] ?? '').trim().match(/^(\d{1,2})\/?(\d{2})$/) ?? String(r[0] ?? '').trim().match(/^(\d{1,2})\/(\d{1})$/);
      if (a) {
        actual = { nro: '', fecha: `${y}-${a[2].padStart(2, '0')}-${a[1].padStart(2, '0')}`, cliente: String(r[1] ?? '').trim(), vendedor: '', total: 0, iva: 0, costo: 0, sinCosto: [] };
        ps.push(actual);
      }
      if (!actual) continue;
      // Clientes cargados debajo de otro pedido sin fecha propia (Juampi, 4-dic: Cerebroda + EXPRESO RUTA 12 + GENARO AVERSA):
      // una fila con nombre en B y monto total en M es un pedido nuevo, con la fecha del de arriba.
      if (!a && r[1] && plata(r[12]) > 0 && actual.total > 0) {
        actual = { nro: '', fecha: actual.fecha, cliente: String(r[1]).trim(), vendedor: '', total: 0, iva: 0, costo: 0, sinCosto: [] };
        ps.push(actual);
      } else if (!a && !actual.vendedor && r[1]) actual.vendedor = String(r[1]).trim();
      const q = Number(String(r[2] ?? '').replace(/\D/g, '')) || 0, nombre = String(r[3] ?? '').trim();
      if (q && nombre) {
        const c = costo(nombre, actual.fecha) || costoJP(nombre) || aMano.get(normalizar(nombre)) || 0;
        if (!c) actual.sinCosto.push(nombre);
        actual.costo += q * (c + (String(r[4]).toUpperCase() === 'TRUE' ? GRABADO : 0));
      }
      actual.total += plata(r[12]);
      actual.iva += plata(r[11]);
    }
  }
  const sel = ps.filter((p) => p.fecha >= desde && p.fecha <= hasta && p.total > 0);
  let neto = 0, costoT = 0, iibb = 0, debcred = 0, sinCosto = 0;
  const ordenes: Orden[] = sel.map((p, i) => {
    const n = p.total - p.iva, fact = p.iva > 0;
    const ib = fact ? n * IIBB : 0, dc = fact ? p.total * DEB_CRED : 0;
    neto += n; costoT += p.costo; iibb += ib; debcred += dc;
    if (p.sinCosto.length) sinCosto++;
    return { id: p.cliente || `Pedido ${i + 1}`, fecha: p.fecha, detalle: `${p.vendedor ? `${p.vendedor} · ` : ''}${fact ? 'con factura' : 'sin factura'}${p.sinCosto.length ? ` · sin costo: ${p.sinCosto.join(', ')}` : ''}`,
      venta: n, costo: p.costo, ganancia: n - p.costo - ib - dc, sinCosto: p.sinCosto.length > 0, faltan: p.sinCosto };
  });
  const lineas: Linea[] = [
    { clave: 'venta', nombre: 'Venta neta', monto: neto, nota: 'monto total − IVA del Excel mayorista' },
    { clave: 'iibb', nombre: 'IIBB', monto: -iibb, nota: '5% del neto, solo pedidos con IVA (facturados)' },
    { clave: 'debcred', nombre: 'Imp. débitos y créditos', monto: -debcred, nota: '1,2% del total, solo facturados' },
    { clave: 'cmv', nombre: 'Costo de producto', monto: -costoT, nota: `unidades × costo de cada producto (App Productos) + grabado${sinCosto ? ` · ${sinCosto} pedidos con productos sin costo` : ''}` },
    { clave: 'pauta', nombre: 'Publicidad', monto: -pauta, nota: 'Meta Mayorista' },
  ];
  return { lineas, ordenes, ventaBruta: sel.reduce((t, p) => t + p.total, 0), nota: '' };
}


async function obtener(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const canal = q.get('canal') === 'mayorista' ? 'mayorista' : 'local';
    // ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD para un rango a medida (calendario de /canales)
    const dia = /^\d{4}-\d{2}-\d{2}$/;
    const { desde, hasta } = dia.test(q.get('desde') ?? '') && dia.test(q.get('hasta') ?? '')
      ? { desde: q.get('desde')!, hasta: q.get('hasta')! } : rango(q.get('periodo') ?? 'mes');
    const r = canal === 'local' ? await local(desde, hasta, new URL(req.url).origin, q.get('sucursal') ? sucursalDe(q.get('sucursal')) : null) : await mayorista(desde, hasta);
    const ganancia = r.lineas.reduce((s, l) => s + l.monto, 0);
    const ventaNeta = r.lineas[0].monto;
    const netoOrdenes = r.ordenes.reduce((s, o) => s + o.ganancia, 0);
    const margenCC = margenConCosto(r.ordenes.map((o) => ({ venta: o.venta, neto: o.ganancia, sinCosto: o.sinCosto })), ventaNeta, netoOrdenes, ganancia);
    return Response.json({ canal, desde, hasta, ...r, ganancia, margen: ventaNeta ? ganancia / ventaNeta : null, conCosto: margenCC, pedidos: r.ordenes.length,
      sinCosto: r.ordenes.filter((o) => o.sinCosto).length, ordenes: r.ordenes.sort((a, b) => b.fecha.localeCompare(a.fecha)) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
export const GET = conCache(obtener, 300);
