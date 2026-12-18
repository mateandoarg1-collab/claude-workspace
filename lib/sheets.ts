import { google } from 'googleapis';
import { desdeAR, hastaAR, type Periodo } from './periodo';
import costosBase from '../scripts/cmv/costos_base.json';
import costosOverride from '../scripts/cmv/costos_override.json';

const SPREADSHEET_ID = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';


const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

// Pestaña del mes en hora argentina (Vercel corre en UTC: a las 21 h AR del último día ya sería el mes siguiente).
function currentTabName(now = new Date()): string {
  const ar = new Date(now.getTime() - 3 * 3600 * 1000);
  const mes = MESES[ar.getUTCMonth()];
  const yy = String(ar.getUTCFullYear()).slice(-2);
  return `${mes} ${yy}`;
}

// Si la pestaña del mes todavía no existe (primer día del mes), 0 en vez de error.
const sinPestana = (e: unknown) => /Unable to parse range/i.test(e instanceof Error ? e.message : String(e));

function parseMonto(raw: string | undefined): number {
  if (!raw) return 0;
  return Number(raw.replace(/\$/g, '').replace(/\./g, '').replace(',', '.')) || 0;
}

// Google deja 60 lecturas por minuto a la cuenta de servicio (Juampi, 17-dic-2026: tocando Hoy/Ayer/Semana rápido
// en /canales saltaba «Quota exceeded … Read requests» en todos los canales). Por eso todas las lecturas de Sheets
// pasan por acá: 1) la misma lectura dentro de 30 s se responde de memoria (y si ya está en curso, se espera esa
// misma); 2) si Google frena por cuota (429), se reintenta a los 2, 4 y 8 s en vez de mostrar error. Cualquier
// escritura en una planilla borra lo guardado de esa planilla.
type Req = { url?: string | URL; method?: string; params?: unknown; data?: unknown };
const LECTURAS = new Map<string, { hasta: number; res: Promise<unknown> }>();
const TTL = 30_000;
const esCuota = (e: unknown) => {
  const x = e as { status?: number; code?: number | string; response?: { status?: number }; message?: string };
  return x?.status === 429 || x?.code === 429 || x?.response?.status === 429 || /quota exceeded|rate limit/i.test(String(x?.message ?? ''));
};
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
class AuthConCache extends google.auth.GoogleAuth {
  async request<T>(opts: Req): Promise<T> {
    const url = String(opts.url ?? '');
    const sheetsApi = url.includes('sheets.googleapis.com');
    const conReintento = async () => {
      for (let i = 0; ; i++) {
        try { return (await super.request(opts as never)) as T; } catch (e) {
          if (!sheetsApi || !esCuota(e) || i >= 3) throw e;
          await esperar(2000 * 2 ** i);
        }
      }
    };
    if (!sheetsApi) return conReintento();
    const planilla = url.match(/spreadsheets\/([^/:?]+)/)?.[1] ?? '';
    if ((opts.method ?? 'GET').toUpperCase() !== 'GET') {
      for (const k of LECTURAS.keys()) if (k.includes(planilla)) LECTURAS.delete(k);
      return conReintento();
    }
    const clave = `${url}|${JSON.stringify(opts.params ?? {})}`;
    const ahora = Date.now();
    const hit = LECTURAS.get(clave);
    if (hit && hit.hasta > ahora) return hit.res as Promise<T>;
    if (LECTURAS.size > 500) for (const [k, v] of LECTURAS) if (v.hasta <= ahora) LECTURAS.delete(k);
    const res = conReintento();
    LECTURAS.set(clave, { hasta: ahora + TTL, res });
    res.catch(() => LECTURAS.delete(clave)); // los errores no se guardan
    return res;
  }
}

export function getAuth() {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets'];
  return process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    ? new AuthConCache({ credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY), scopes })
    : new AuthConCache({ keyFile: '/Users/jpcipolletta/.claude/.mateando-credentials.json', scopes });
}

// Mayorista: desde el 11-nov-2026 los pedidos se cargan en la app (mateando-mayorista.vercel.app), pestaña
// "App Pedidos" de esta planilla (los de OCT 25–NOV 26 se migraron del Excel). Monto = total con IVA, sin anulados ni presupuestos sin aprobar.
export async function getPedidosMayoristaApp(desde: string, hasta: string) {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const r = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'App Pedidos'!A2:T`, valueRenderOption: 'UNFORMATTED_VALUE' });
  return (r.data.values ?? [])
    .filter((f) => f[0] && f[19] !== 'SI' && f[13] !== 'Presupuesto' && String(f[2]) >= desde && String(f[2]) <= hasta)
    .map((f) => ({ fecha: String(f[2]), total: Number(f[8]) || 0 }));
}

// Mayorista (Juampi, 18-nov-2026): vuelve a salir del Excel, pestaña del mes ("NOV 26"), porque los vendedores siguen
// cargando ahí; la app mayorista (App Pedidos) todavía no tiene todos los pedidos. Fila 2: A = pedidos, M = MONTO TOTAL.
export async function getMayoristaSummary() {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const tab = currentTabName();

  let row: string[] = [];
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A2:M2` });
    row = res.data.values?.[0] ?? [];
  } catch (e) {
    if (!sinPestana(e)) throw e;
  }
  const orders = Number(row[0]) || 0;
  const amount = parseMonto(row[12]); // columna M: MONTO TOTAL

  return { tab, orders, amount };
}

// Mayorista de hoy / ayer / semana: la fecha (dd/mm) va en la col A solo en la 1ª fila de cada pedido;
// las filas siguientes del pedido la heredan. Monto = col M de cada fila.
export async function getMayoristaPeriodo(periodo: Periodo) {
  if (periodo === 'mes') return getMayoristaSummary();
  const desde = desdeAR(periodo);
  const hasta = hastaAR(periodo);
  // Una pestaña por mes del rango (un rango del calendario puede abarcar varios meses).
  const meses: string[] = [];
  for (let d = `${desde.slice(0, 7)}-01`; d <= hasta; ) {
    meses.push(d);
    const x = new Date(`${d}T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() + 1); d = x.toISOString().slice(0, 10);
  }
  const tabs = [...new Set(meses.map((d) => currentTabName(new Date(`${d}T12:00:00-03:00`))))];
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  let orders = 0;
  let amount = 0;
  for (const tab of tabs) {
    const anio = 2000 + Number(tab.slice(-2));
    let values: string[][] = [];
    try {
      const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A3:M` });
      values = res.data.values ?? [];
    } catch (e) {
      if (!sinPestana(e)) throw e;
    }
    let dia = '';
    for (const r of values) {
      const m = String(r[0] ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})$/);
      if (m) {
        dia = `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        if (dia >= desde && dia <= hasta) orders += 1;
      }
      if (dia && dia >= desde && dia <= hasta) amount += parseMonto(r[12]);
    }
  }
  return { tab: tabs.join(' + '), orders, amount };
}

const MANUAL_TAB = 'dashboard_manual';

export type EmpretiendaManualData = {
  gocuotasMonto: number;
  gocuotasCant: number;
  updatedAt: string;
};

export async function getEmpretiendaManual(): Promise<EmpretiendaManualData> {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${MANUAL_TAB}'!A2:C2`,
  });
  const row = res.data.values?.[0] ?? [];
  return {
    gocuotasMonto: Number(row[0]) || 0,
    gocuotasCant: Number(row[1]) || 0,
    updatedAt: row[2] ?? '',
  };
}

export type EmpretiendaMetricas = {
  periodo: Periodo;
  desde: string;
  totalMonto: number;
  totalCant: number;
  acordarMonto: number;
  acordarCant: number;
  updatedAt: string;
};

// Filas 5-8 de dashboard_manual (hoy, semana, mes, ayer): las escribe mateandobot (scripts/empretienda-sync.mjs).
export async function getEmpretiendaMetricas(): Promise<EmpretiendaMetricas[]> {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${MANUAL_TAB}'!A5:G8`,
  });
  return (res.data.values ?? []).map((r) => ({
    periodo: r[0],
    desde: r[1],
    totalMonto: Number(r[2]) || 0,
    totalCant: Number(r[3]) || 0,
    acordarMonto: Number(r[4]) || 0,
    acordarCant: Number(r[5]) || 0,
    updatedAt: r[6] ?? '',
  }));
}

export async function setEmpretiendaManual(data: Omit<EmpretiendaManualData, 'updatedAt'>) {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const updatedAt = new Date().toISOString();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${MANUAL_TAB}'!A2:C2`,
    valueInputOption: 'RAW',
    requestBody: { values: [[data.gocuotasMonto, data.gocuotasCant, updatedAt]] },
  });
  return { ...data, updatedAt };
}

// Mayorista por día del mes en curso: pedidos (fila con fecha dd/mm) y monto (col M) por día AR.
export async function getMayoristaDiario(desde: string) {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const tab = currentTabName(new Date(`${desde}T12:00:00-03:00`));
  const anio = 2000 + Number(tab.slice(-2));
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A3:M` });
  const dias = new Map<string, { ventas: number; monto: number }>();
  let dia = '';
  for (const r of res.data.values ?? []) {
    const m = String(r[0] ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})$/);
    if (m) {
      dia = `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      const d = dias.get(dia) ?? { ventas: 0, monto: 0 };
      d.ventas += 1;
      dias.set(dia, d);
    }
    if (dia) {
      const d = dias.get(dia) ?? { ventas: 0, monto: 0 };
      d.monto += parseMonto(r[12]);
      dias.set(dia, d);
    }
  }
  return dias;
}

// Empretienda por día (pestaña empretienda_diario, la llena scripts/empretienda-metricas.mjs).
export async function getEmpretiendaDiario() {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values
    .get({ spreadsheetId: SPREADSHEET_ID, range: `'empretienda_diario'!A2:E` })
    .catch(() => null);
  return (res?.data.values ?? []).map((r) => ({
    dia: String(r[0]),
    totalMonto: Number(r[1]) || 0,
    totalCant: Number(r[2]) || 0,
    acordarMonto: Number(r[3]) || 0,
    acordarCant: Number(r[4]) || 0,
  }));
}

// Costos de Meli por publicación/variante (pestaña costos_meli, la llena scripts/costos-meli-a-planilla.mjs desde
// Escalafy). Clave "MLA…|variation_id" y "MLA…" (la variante sin costo propio usa el de la publicación, como Escalafy).
export async function getCostosMeli() {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'costos_meli'!A2:D` });
  const map = new Map<string, { tipo: string; costo: number }>();
  for (const [item, variante, tipo, costo] of res.data.values ?? []) {
    const v = { tipo: String(tipo), costo: Number(costo) || 0 };
    if (variante && variante !== item) map.set(`${item}|${variante}`, v);
    else map.set(String(item), v);
  }
  return map;
}

// CMV de Tienda Online y Local por período (pestaña cmv_empretienda, la llena scripts/empretienda-metricas.mjs).
export async function getEmpretiendaCmv() {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values
    .get({ spreadsheetId: SPREADSHEET_ID, range: `'cmv_empretienda'!A2:I` })
    .catch(() => null);
  return (res?.data.values ?? []).map((r) => ({
    periodo: String(r[0]),
    onlineFact: Number(r[1]) || 0,
    onlineCmv: Number(r[2]) || 0,
    onlinePack: Number(r[3]) || 0,
    localFact: Number(r[4]) || 0,
    localCmv: Number(r[5]) || 0,
    localPack: Number(r[6]) || 0,
    updatedAt: String(r[7] ?? ''),
    onlineTransf: r[8] === undefined || r[8] === '' ? null : Number(r[8]) || 0, // ventas por transferencia (sin IVA)
  }));
}

// Costo por SKU: scripts/cmv/costos_base.json, encima scripts/cmv/costos_override.json (lo que la planilla no tiene) y
// encima la planilla "Costos JP - meli" (col F SKU, col G costo neto), que manda. Mismo criterio que el CMV de Empretienda
// (scripts/empretienda-metricas.mjs).
const COSTOS_JP = '1VP12eqQsJpZdOA6crIUMZccqpPobVZzxc8jev2iUkF8';
export async function getCostosSku(): Promise<Record<string, number>> {
  const costos: Record<string, number> = { ...(costosBase as Record<string, number>) };
  for (const [k, v] of Object.entries(costosOverride)) if (!k.startsWith('_') && typeof v === 'number') costos[k] = v;
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const meta = await sheets.spreadsheets.get({ spreadsheetId: COSTOS_JP, fields: 'sheets.properties.title' });
  const hojas = (meta.data.sheets ?? []).map((h) => h.properties?.title ?? '').filter((h) => h && !['BASE scalify', 'Hoja 22'].includes(h));
  const res = await sheets.spreadsheets.values.batchGet({ spreadsheetId: COSTOS_JP, ranges: hojas.map((h) => `'${h}'!F2:G400`) });
  for (const vr of res.data.valueRanges ?? []) {
    for (const [sku, c] of vr.values ?? []) {
      const n = Number(String(c ?? '').replace(/[$\s.]/g, '').replace(',', '.'));
      if (String(sku ?? '').trim() && n > 0) costos[String(sku).trim()] = n;
    }
  }
  return costos;
}

// Rentabilidad de Mercado Libre por orden y pauta de ML Ads por día (pestañas rentabilidad_meli y rentabilidad_meli_ads,
// las llena scripts/meli-rentabilidad.mjs). Importes sin IVA, salvo impuestos (5% de la venta con IVA) y la pauta.
export type FilaRentaMeli = {
  fecha: string; order_id: string; pack_id: string; logistica: string; item_id: string; titulo: string; unidades: number;
  venta: number; comision: number; envio_ml: number; envio_flex: number; impuestos: number; costo: number; neto: number;
  sin_costo: number; flex_estimado: number; anulada: number;
  envio_id: string; variante: string; reembolsado: number; envio_devolucion: number; creada: string;
};
async function leerRentabilidadMeli() {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [`'rentabilidad_meli'!A1:Z`, `'rentabilidad_meli_ads'!A1:G`],
    valueRenderOption: 'UNFORMATTED_VALUE', // con formato la planilla devuelve "43.041,32"
  });
  const [ordenes, ads] = res.data.valueRanges ?? [];
  const [enc, ...filas] = ordenes?.values ?? [];
  const col = Object.fromEntries((enc ?? []).map((k, i) => [k, i]));
  const num = (r: string[], k: string) => Number(r[col[k]]) || 0;
  const str = (r: string[], k: string) => (col[k] == null ? '' : String(r[col[k]] ?? ''));
  return {
    actualizado: String(enc?.at(-1) ?? ''),
    ordenes: filas.map((r): FilaRentaMeli => ({
      fecha: str(r, 'fecha'), order_id: str(r, 'order_id'), pack_id: str(r, 'pack_id'), logistica: str(r, 'logistica'),
      item_id: str(r, 'item_id'), titulo: str(r, 'titulo'), unidades: num(r, 'unidades'), venta: num(r, 'venta'),
      comision: num(r, 'comision'), envio_ml: num(r, 'envio_ml'), envio_flex: num(r, 'envio_flex'), impuestos: num(r, 'impuestos'),
      costo: num(r, 'costo'), neto: num(r, 'neto'), sin_costo: num(r, 'sin_costo'), flex_estimado: num(r, 'flex_estimado'),
      anulada: num(r, 'anulada'), envio_id: str(r, 'envio_id'), variante: str(r, 'variante'), reembolsado: num(r, 'reembolsado'),
      envio_devolucion: num(r, 'envio_devolucion'), creada: str(r, 'creada'),
    })),
    ads: (ads?.values ?? []).slice(1).map((r) => ({ fecha: String(r[0]), gasto: Number(r[1]) || 0, atribuidas: Number(r[2]) || 0, organicas: Number(r[5]) || 0 })),
  };
}

export async function getRentabilidadMeli(desde: string, hasta: string) {
  const { actualizado, ordenes, ads } = await leerRentabilidadMeli();
  const enRango = (f: string) => f >= desde && f <= hasta;
  return {
    actualizado,
    // Primer día con datos en la planilla (para no comparar contra un período que no está cargado entero).
    primerDia: ordenes.reduce((m, o) => (o.fecha < m ? o.fecha : m), '9999-12-31'),
    ordenes: ordenes.filter((o) => enRango(o.fecha)),
    ads: ads.filter((a) => enRango(a.fecha)),
  };
}

// Las órdenes de una venta, buscando por número de orden o de carrito (pack).
export async function getVentaMeli(id: string) {
  const { actualizado, ordenes } = await leerRentabilidadMeli();
  return { actualizado, ordenes: ordenes.filter((o) => o.order_id === id || o.pack_id === id) };
}
