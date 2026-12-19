import { google } from 'googleapis';
import { conCache } from '@/lib/cache';
import { getAuth } from '@/lib/sheets';
import { sucursalDe, type Sucursal } from '@/lib/localSucursal';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Punto de equilibrio de cada local (Juampi, 18-dic-2026): reemplaza la planilla de Ariel (ticket $85.000, margen 40%)
// por lo que de verdad pasa en la caja. Todo sale de la planilla de Flujo de Efectivo:
//  - «Rentabilidad Local» (scripts/local-rentabilidad.mjs, cada hora): venta por venta con su costo, comisiones e
//    impuestos → margen de contribución real (sin costos fijos).
//  - «Ventas Caja»: unidades y medios de pago de cada venta (el margen cambia mucho según el medio: la tarjeta paga
//    IVA, comisión de MP, IIBB y deb/cred; la transferencia 3,25%; el efectivo nada).
//  - «Fijos Locales» (sucursal | concepto | monto | nota): los costos fijos mensuales de cada local, editables desde
//    la página. Si un local todavía no tiene ninguno, se muestran los de arranque de abajo (no se guardan solos).
// GET → ventas por día y sucursal (cache CDN). GET ?fijos=1 → los fijos (sin cache, para ver al toque lo guardado).
// POST { sucursal, fijos: [{ concepto, monto, nota }] } → reemplaza los fijos de esa sucursal.
const ID = '1Gy8M6ccHZr-BX86bC2CHW5M2Ryzz8LX7EmHaZvX57wc';
const TAB = 'Fijos Locales';

export type Fijo = { concepto: string; monto: number; nota: string };
export type Dia = {
  dia: string; suc: Sucursal; n: number; venta: number; cmv: number; comision: number; iva: number; iibb: number; debcred: number;
  financiera: number; ganancia: number; tarjeta: number; transf: number; efectivo: number; unidades: number;
};

// Arranque de Güemes: la planilla de Ariel con lo que se supo después (alquiler por factura de Del Torreón; las
// expensas incluyen Osse pero no Edea, dicho por la dueña el 18-dic-2026).
const ARRANQUE: Record<Sucursal, Fijo[]> = {
  guemes: [
    { concepto: 'Alquiler', monto: 4000000, nota: 'Factura Del Torreón: $2.000.000 + IVA por 15 días. El IVA es crédito fiscal' },
    { concepto: 'Expensas', monto: 0, nota: 'Falta el monto. Incluyen Osse' },
    { concepto: 'Sueldos + cargas', monto: 4500000, nota: 'Estimación de Ariel: confirmar con la liquidación' },
    { concepto: 'Edea (luz)', monto: 450000, nota: 'No está en las expensas. Estimación de Ariel' },
    { concepto: 'Alarma + seguridad', monto: 120000, nota: 'Estimación de Ariel: confirmar con el abono de Prosegur' },
    { concepto: 'Mantenimiento', monto: 100000, nota: 'Estimación de Ariel' },
    { concepto: 'Imagen (ploteos, etc.)', monto: 200000, nota: 'Estimación de Ariel' },
    { concepto: 'Otros (librería, etc.)', monto: 75000, nota: 'Estimación de Ariel' },
  ],
  palermo: [],
};

const sheets = () => google.sheets({ version: 'v4', auth: getAuth() });
const get = async (range: string) =>
  (await sheets().spreadsheets.values.get({ spreadsheetId: ID, range, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
const num = (x: unknown) => Number(x) || 0;

async function leerFijos() {
  const filas = await get(`'${TAB}'!A2:D`).catch((e) => { if (/Unable to parse range/i.test(String(e?.message ?? e))) return null; throw e; });
  const out: Record<Sucursal, Fijo[]> = { guemes: [], palermo: [] };
  const guardado: Record<Sucursal, boolean> = { guemes: false, palermo: false };
  for (const f of filas ?? []) {
    if (!f[0] || !f[1]) continue;
    const s = sucursalDe(f[0]);
    out[s].push({ concepto: String(f[1]), monto: num(f[2]), nota: String(f[3] ?? '') });
    guardado[s] = true;
  }
  for (const s of ['guemes', 'palermo'] as Sucursal[]) if (!guardado[s]) out[s] = ARRANQUE[s];
  return { fijos: out, guardado };
}

const grupo = (medio: string) => (/efectivo|usd|eur/i.test(medio) ? 'efectivo' : /transf/i.test(medio) ? 'transf' : 'tarjeta');

async function ventas() {
  const [rent, caja] = await Promise.all([get("'Rentabilidad Local'!A2:O"), get("'Ventas Caja'!A2:U")]);
  const cajaPor = new Map(caja.filter((f) => f[0] && f[14] !== 'anulada').map((f) => [Number(f[0]), f]));
  const dias = new Map<string, Dia>();
  for (const f of rent) {
    const dia = String(f[1] ?? '').slice(0, 10);
    if (!f[0] || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) continue;
    const suc = sucursalDe(f[14]);
    const k = `${dia}|${suc}`;
    const d = dias.get(k) ?? { dia, suc, n: 0, venta: 0, cmv: 0, comision: 0, iva: 0, iibb: 0, debcred: 0, financiera: 0, ganancia: 0, tarjeta: 0, transf: 0, efectivo: 0, unidades: 0 };
    d.n += 1; d.venta += num(f[3]); d.cmv += num(f[4]) + num(f[5]); d.comision += num(f[6]); d.iva += num(f[7]); d.iibb += num(f[8]);
    d.debcred += num(f[9]); d.financiera += num(f[10]); d.ganancia += num(f[11]);
    const c = cajaPor.get(Number(f[0]));
    if (c) {
      let items: { cant?: number }[] = []; try { items = JSON.parse(String(c[15] || '[]')); } catch {}
      d.unidades += items.reduce((t, i) => t + num(i.cant), 0);
      let pagos: { medio?: string; pesos?: number }[] = []; try { pagos = JSON.parse(String(c[17] || '')); } catch {}
      if (!Array.isArray(pagos) || !pagos.length) pagos = [{ medio: String(c[5] ?? ''), pesos: num(c[10]) }];
      for (const p of pagos) d[grupo(String(p.medio ?? ''))] += num(p.pesos);
    }
    dias.set(k, d);
  }
  const r = (x: number) => Math.round(x);
  return [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia)).map((d) => ({
    ...d, venta: r(d.venta), cmv: r(d.cmv), comision: r(d.comision), iva: r(d.iva), iibb: r(d.iibb), debcred: r(d.debcred),
    financiera: r(d.financiera), ganancia: r(d.ganancia), tarjeta: r(d.tarjeta), transf: r(d.transf), efectivo: r(d.efectivo),
  }));
}

const conVentas = conCache(async () => {
  try {
    return Response.json({ dias: await ventas() });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}, 300);

export async function GET(req: Request) {
  if (!new URL(req.url).searchParams.has('fijos')) return conVentas();
  try {
    return Response.json(await leerFijos(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { sucursal?: string; fijos?: Partial<Fijo>[] };
  if (b.sucursal !== 'guemes' && b.sucursal !== 'palermo') return Response.json({ error: 'Sucursal inválida' }, { status: 400 });
  if (!Array.isArray(b.fijos) || b.fijos.length > 60) return Response.json({ error: 'Lista de costos inválida' }, { status: 400 });
  const nuevos = b.fijos
    .map((f) => ({ concepto: String(f.concepto ?? '').trim().slice(0, 80), monto: Math.max(0, Math.round(num(f.monto))), nota: String(f.nota ?? '').trim().slice(0, 200) }))
    .filter((f) => f.concepto);
  try {
    const s = sheets();
    const info = await s.spreadsheets.get({ spreadsheetId: ID, fields: 'sheets.properties.title' });
    if (!info.data.sheets?.some((h) => h.properties?.title === TAB)) {
      await s.spreadsheets.batchUpdate({ spreadsheetId: ID, requestBody: { requests: [{ addSheet: { properties: { title: TAB, gridProperties: { frozenRowCount: 1 } } } }] } });
    }
    const { fijos, guardado } = await leerFijos();
    const otra: Sucursal = b.sucursal === 'guemes' ? 'palermo' : 'guemes';
    const filas = [
      ...(guardado[otra] ? fijos[otra].map((f) => [otra, f.concepto, f.monto, f.nota]) : []),
      ...nuevos.map((f) => [b.sucursal, f.concepto, f.monto, f.nota]),
    ];
    await s.spreadsheets.values.clear({ spreadsheetId: ID, range: `'${TAB}'!A:D` });
    await s.spreadsheets.values.update({
      spreadsheetId: ID, range: `'${TAB}'!A1`, valueInputOption: 'RAW',
      requestBody: { values: [['sucursal', 'concepto', 'monto_mensual', 'nota'], ...filas] },
    });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
