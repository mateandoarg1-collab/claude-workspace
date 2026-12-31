// Rentabilidad de la tienda de Empretienda por venta, como scripts/meli-rentabilidad.mjs para Mercado Libre.
// Lee la pestaña emp_ventas (la llena scripts/empretienda-ordenes.mjs cada 30 min) y escribe rentabilidad_tienda
// (una fila por venta) y rentabilidad_tienda_ads (pauta de Meta y Google por día) en MATEANDO MAYORISTA 2026.
//   - Venta: subtotal − cupón − descuento por medio de pago. Se le saca el IVA solo a lo que se factura (Mercado Pago,
//     GoCuotas y lo cobrado en el local); las transferencias no se facturan y entran enteras (Juampi, 25-oct-2026).
//     El envío que paga el comprador se lo lleva OCA.
//   - Envío de la tienda: lo que cuesta el envío gratis (Empretienda lo cotiza con la cuenta de OCA), sin IVA.
//   - Comisión: Mercado Pago, la real de cada pago (comisión + costo de cuotas sin interés), sin IVA. De ese total se
//     guarda aparte cuánto es costo de cuotas (com_cuotas) y cuánto descuentos de campañas de MP (com_cupon).
//     GoCuotas: 7,9% + IVA sobre lo cobrado (con el envío), a 22 días hábiles (condiciones de la cuenta, 25-oct-2026).
//     Transferencia: 3% de lo transferido, que cobra la financiera.
//   - Impuestos de lo facturado: IIBB 5% de la venta sin IVA e impuesto a los débitos y créditos 1,2% de lo cobrado
//     (con IVA y envío). Las transferencias no se facturan: solo pagan el 3% de la financiera (Juampi, 25-oct-2026).
//   - Costo de producto y packaging: lo que lleva cada publicación según Stock Equivalencias (mateando-stock) × costo del
//     Excel Costos JP; si no tiene equivalencia, reglas de scripts/cmv (las mismas del CMV de /canales), venta por venta.
// Solo cuentan las ventas pagadas. canal = local si se pagó "a acordar" (retiro en el local).
//   node scripts/tienda-rentabilidad.mjs               → 60 días a las 6 de la mañana, 10 días el resto de las horas
//   node scripts/tienda-rentabilidad.mjs --dias 30
//   node scripts/tienda-rentabilidad.mjs --cargar ordenes.json   → primero vuelca a emp_ventas órdenes crudas bajadas a mano
//                                        (solo las que faltan; con --actualizar también reemplaza las que ya están)
import { execFileSync } from 'child_process';
import { readFileSync, rmSync, writeFileSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { google } from 'googleapis';
import { armarManuales } from './cmv/costos-manuales.mjs';
import { venta as filaVenta, VENTAS_COLS } from './empretienda-ordenes.mjs';

const SPREADSHEET_ID = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const COSTOS_JP = '1VP12eqQsJpZdOA6crIUMZccqpPobVZzxc8jev2iUkF8';
const TAB = 'rentabilidad_tienda';
const TAB_ADS = 'rentabilidad_tienda_ads';
const IVA = 1.21;
const IIBB = 0.05; // sobre la venta facturada sin IVA
const DEB_CRED = 0.012; // impuesto a los débitos y créditos, sobre lo cobrado facturado
// Lo que se factura. En el local ("a acordar") el medio sale de la nota que cargan las chicas desde el 26-oct-2026
// (columna medio_local): tarjeta (Point/QR de MP) se factura; transferencia y efectivo no. Sin nota, se toma como
// facturado (criterio pesimista de Juampi).
const FACTURADAS = new Set(['mercadopago', 'gocuotas', 'local-tarjeta', 'acordar']);
const NO_FACTURADAS_TRANSFERENCIA = new Set(['transferencia', 'local-transferencia']);
const FINANCIERA_TASA = 0.0325; // transferencias (lo que cobra la financiera)
const GOCUOTAS_TASA = 0.079; // + IVA, sobre el total cobrado
const PAGO = { 1: 'mercadopago', 3: 'acordar', 5: 'transferencia', 8: 'gocuotas' };
// Pauta que va contra la tienda online (ver /canales): Meta MATEANDO2 (+8% de comisiones) y MATEANDO 3 MP, y Google Ads.
const META_RECARGO = { act_1439554678210755: 1.08 };
const GOOGLE_ADS_CLIENTE = '5346606046';

const args = process.argv.slice(2);
// --solo-tiktok-anuncios → solo actualiza la pestaña tiktok_anuncios y termina (para probar).
const arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const horaAR = new Date(Date.now() - 3 * 3600e3).getUTCHours();
const DIAS = Number(arg('--dias') ?? (horaAR === 6 ? 60 : 10));
// Claves: ~/.claude en la Mac; en el servidor de DonWeb, MATEANDO_CLAVES=/root/mateando/claves (ver scripts/servidor)
const CLAVES = process.env.MATEANDO_CLAVES ?? join(homedir(), '.claude');
const leerEnv = (archivo) =>
  Object.fromEntries(readFileSync(join(CLAVES, archivo), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));

const auth = new google.auth.GoogleAuth({
  keyFile: join(CLAVES, '.mateando-credentials.json'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
if (args.includes('--solo-tiktok-anuncios')) { await tiktokAnunciosAPlanilla(); process.exit(0); }

const diaAR = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const r2 = (n) => Math.round(n * 100) / 100;
async function enLotes(lista, n, fn) {
  const out = [];
  for (let i = 0; i < lista.length; i += n) out.push(...(await Promise.all(lista.slice(i, i + n).map(fn))));
  return out;
}

// Reemplaza en la pestaña las filas de los días recalculados y deja el resto (igual que meli-rentabilidad.mjs).
async function guardar(tab, encabezado, filasNuevas, desde, hasta, columnaFecha = 0) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const hoja = meta.data.sheets.find((s) => s.properties?.title === tab);
  if (!hoja) await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID, requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] } });
  const prev = (await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A2:AZ`, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
  const fecha = (r) => String(r[columnaFecha]);
  const filas = [...prev.filter((r) => fecha(r) < desde || fecha(r) > hasta), ...filasNuevas].sort((a, b) => fecha(b).localeCompare(fecha(a)));
  await sheets.spreadsheets.values.update({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A1`, valueInputOption: 'RAW', requestBody: { values: [encabezado, ...filas] } });
  const total = hoja?.properties?.gridProperties?.rowCount ?? 0;
  if (total > filas.length + 1) await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A${filas.length + 2}:AZ${total}` });
  return filas.length;
}

// --cargar: órdenes crudas del panel (lista de JSON) → emp_ventas, sin datos personales (mismo formato que el volcado).
if (arg('--cargar')) {
  // Solo agrega las órdenes que faltan: las que ya están las escribió la lectura automática y son más nuevas.
  const crudas = JSON.parse(readFileSync(arg('--cargar'), 'utf8'));
  const prev = (await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'emp_ventas'!A2:R`, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
  // Con --actualizar, las del archivo reemplazan a las que ya están (para una bajada recién hecha).
  const filas = crudas.map(filaVenta);
  const delArchivo = new Set(filas.map((v) => String(v[0])));
  const reemplazar = args.includes('--actualizar');
  const ya = new Set(prev.map((r) => String(r[0])));
  const nuevas = reemplazar ? filas : filas.filter((v) => !ya.has(String(v[0])));
  const quedan = reemplazar ? prev.filter((r) => !delArchivo.has(String(r[0]))) : prev;
  const n = await guardar('emp_ventas', VENTAS_COLS, [...quedan, ...nuevas], '0000', '9999', 2);
  console.log(`emp_ventas: ${nuevas.length} órdenes ${reemplazar ? 'cargadas o actualizadas' : 'agregadas'}, ${n} en total`);
}

// Costo por SKU: los mismos tres niveles que el CMV de /canales (scripts/cmv/README.md).
async function costosSku() {
  const costos = JSON.parse(readFileSync(new URL('./cmv/costos_base.json', import.meta.url), 'utf8'));
  const override = JSON.parse(readFileSync(new URL('./cmv/costos_override.json', import.meta.url), 'utf8'));
  for (const [k, v] of Object.entries(override)) if (!k.startsWith('_')) costos[k] = v;
  const hojas = (await sheets.spreadsheets.get({ spreadsheetId: COSTOS_JP })).data.sheets.map((h) => h.properties.title);
  for (const h of hojas.filter((h) => !['BASE scalify', 'Hoja 22'].includes(h))) {
    const filas = (await sheets.spreadsheets.values.get({ spreadsheetId: COSTOS_JP, range: `'${h}'!F2:G400` })).data.values ?? [];
    for (const [sku, c] of filas) {
      const n = Number(String(c ?? '').replace(/[$\s.]/g, '').replace(',', '.'));
      if (sku?.trim() && c && n > 0) costos[sku.trim()] = n;
    }
  }
  Object.assign(costos, await costosProducto());
  // Equivalencias canal Tienda (mateando-stock): lo que lleva cada publicación; las revisadas mandan sobre el costo a mano.
  const eq = (await sheets.spreadsheets.values.get({ spreadsheetId: COSTOS_JP, range: "'Stock Equivalencias'!A2:F" }).catch(() => null))?.data.values ?? [];
  costos._eq = {}; costos._eq_rev = [];
  for (const [canal, clave, , skus, , revisado] of process.env.SIN_EQUIVALENCIAS ? [] : eq) { // SIN_EQUIVALENCIAS=1: para comparar con las reglas viejas
    const t = String(skus ?? '').trim().toUpperCase();
    if (canal !== 'Tienda' || !t) continue;
    costos._eq[clave] = t === '-' ? [] : t.split('+').map((p) => { const m = p.trim().match(/^(\S+?)(?:\s*\*\s*(\d+))?$/); return [m[1], Number(m[2] ?? 1)]; });
    if (revisado) costos._eq_rev.push(clave);
  }
  return costos;
}

// Costo cargado a mano por producto en /rentabilidad-tienda/costos (pestaña costos_tienda): gana a las reglas de scripts/cmv.
async function costosProducto() {
  const r = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: "'costos_tienda'!A2:D", valueRenderOption: 'UNFORMATTED_VALUE' }).catch(() => null);
  return armarManuales(r?.data.values ?? []);
}

// Comisión real de Mercado Pago de un pago: comisión + financiación de cuotas sin interés.
const MP = leerEnv('.mercadopago').MERCADOPAGO_ACCESS_TOKEN;
async function comisionMP(id) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, { headers: { Authorization: `Bearer ${MP}` } }).catch(() => null);
    if (r?.ok) {
      const p = await r.json();
      // solo lo que paga la tienda: en cuotas con interés la financiación la paga el cliente (fee_payer 'payer')
      const cargos = (p.fee_details ?? []).filter((f) => f.fee_payer !== 'payer');
      const de = (tipo) => cargos.filter((f) => f.type === tipo).reduce((s, f) => s + (f.amount || 0), 0);
      const comision = cargos.reduce((s, f) => s + (f.amount || 0), 0);
      // Desglose (31-dic-2026, Juampi: ver aparte el % de MP y el de las cuotas): financing_fee = costo de las cuotas sin
      // interés; coupon_fee = la parte que pone la tienda en los descuentos de campañas de MP (MP pone otro tanto).
      // El resto (mercadopago_fee) es la comisión de MP.
      return { comision, cuotas: p.installments ?? 1, financiacion: de('financing_fee'), cupones: de('coupon_fee') };
    }
    if (r && r.status === 404) return null;
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
  return null;
}

// Gasto diario de TikTok Ads (app propia «Mateando Dashboard», token en .tiktok; la cuenta ANDOMAT 611 SRL gasta en
// USD) en pesos al dólar blue venta de cada día (como lo pasaba Escalafy) → pestaña tiktok_gasto, que también lee
// /api/tiktok. Reemplaza los días del rango y deja los demás. Sin .tiktok no hace nada.
async function tiktokAPlanilla(desde, hasta) {
  let tk;
  try { tk = leerEnv('.tiktok'); } catch { return; }
  // TikTok da como mucho 30 días por consulta
  const lista = [];
  for (let d0 = new Date(`${desde}T12:00:00Z`); d0.toISOString().slice(0, 10) <= hasta; d0.setUTCDate(d0.getUTCDate() + 30)) {
    const fin = new Date(d0);
    fin.setUTCDate(fin.getUTCDate() + 29);
    const q = new URLSearchParams({
      advertiser_id: tk.TIKTOK_ADVERTISER_ID, report_type: 'BASIC', data_level: 'AUCTION_ADVERTISER', dimensions: '["stat_time_day"]',
      metrics: '["spend"]', start_date: d0.toISOString().slice(0, 10), end_date: [fin.toISOString().slice(0, 10), hasta].sort()[0], page_size: '100',
    });
    const j = await fetch(`https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/?${q}`, { headers: { 'Access-Token': tk.TIKTOK_ACCESS_TOKEN } }).then((r) => r.json());
    if (j.code !== 0) throw new Error(j.message);
    lista.push(...(j.data?.list ?? []));
  }
  const blue = new Map((await fetch('https://api.argentinadatos.com/v1/cotizaciones/dolares/blue').then((r) => r.json())).map((c) => [c.fecha, c.venta]));
  const ultimo = [...blue.values()].at(-1);
  const dias = lista.map((d) => {
    const fecha = d.dimensions.stat_time_day.slice(0, 10);
    return [fecha, Math.round(Number(d.metrics.spend || 0) * (blue.get(fecha) ?? ultimo))];
  });
  const nuevos = new Set(dias.map((d) => d[0]));
  const previas = ((await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: "'tiktok_gasto'!A2:C", valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? []).filter((r) => !nuevos.has(String(r[0])));
  const ahora = new Date().toISOString();
  const todas = [...previas, ...dias.map(([f, g]) => [f, g, ahora])].sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  // Primero escribe y después borra lo que sobre abajo: si borrara antes, el panel podía leerla vacía.
  await sheets.spreadsheets.values.update({ spreadsheetId: SPREADSHEET_ID, range: "'tiktok_gasto'!A1", valueInputOption: 'RAW', requestBody: { values: [['fecha', 'gasto', 'actualizado'], ...todas] } });
  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `'tiktok_gasto'!A${todas.length + 2}:C` });
  console.log(`TikTok: ${dias.length} días, $${dias.reduce((t, d) => t + d[1], 0).toLocaleString('es-AR')}`);
}

// Rendimiento por anuncio de TikTok (para /anuncios/tiktok): hoy, ayer, 7, 14 y 30 días → pestaña tiktok_anuncios.
// El token solo tiene Reporting (sin miniaturas ni estado). Montos en pesos al dólar blue venta de hoy.
async function tiktokAnunciosAPlanilla() {
  let tk;
  try { tk = leerEnv('.tiktok'); } catch { return; }
  const blue = (await fetch('https://api.argentinadatos.com/v1/cotizaciones/dolares/blue').then((r) => r.json())).at(-1).venta;
  const hoyAR = new Date(Date.now() - 3 * 3600e3);
  const dia = (n) => { const d = new Date(hoyAR); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const periodos = { hoy: [dia(0), dia(0)], ayer: [dia(1), dia(1)], '7d': [dia(6), dia(0)], '14d': [dia(13), dia(0)], '30d': [dia(29), dia(0)] };
  const filas = [];
  for (const [periodo, [desde, hasta]] of Object.entries(periodos)) {
    for (let page = 1; page <= 20; page++) {
      const q = new URLSearchParams({
        advertiser_id: tk.TIKTOK_ADVERTISER_ID, report_type: 'BASIC', data_level: 'AUCTION_AD', dimensions: '["ad_id"]',
        metrics: JSON.stringify(['ad_name', 'campaign_name', 'adgroup_name', 'spend', 'impressions', 'clicks', 'complete_payment', 'total_complete_payment_rate']),
        start_date: desde, end_date: hasta, page_size: '1000', page: String(page),
      });
      const j = await fetch(`https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/?${q}`, { headers: { 'Access-Token': tk.TIKTOK_ACCESS_TOKEN } }).then((r) => r.json());
      if (j.code !== 0) throw new Error(j.message);
      for (const d of j.data?.list ?? []) {
        const m = d.metrics;
        if (!(Number(m.spend) > 0)) continue;
        filas.push([periodo, d.dimensions.ad_id, m.ad_name, m.campaign_name, m.adgroup_name, Math.round(Number(m.spend) * blue),
          Number(m.complete_payment) || 0, Math.round(Number(m.total_complete_payment_rate || 0) * blue), Number(m.impressions) || 0, Number(m.clicks) || 0]);
      }
      if (page >= (j.data?.page_info?.total_page ?? 1)) break;
    }
  }
  const ahora = new Date().toISOString();
  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: "'tiktok_anuncios'!A:L" }).catch(async () => {
    await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID, requestBody: { requests: [{ addSheet: { properties: { title: 'tiktok_anuncios' } } }] } });
  });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, range: "'tiktok_anuncios'!A1", valueInputOption: 'RAW',
    requestBody: { values: [['periodo', 'ad_id', 'anuncio', 'campana', 'conjunto', 'gasto', 'compras', 'valor', 'impresiones', 'clics', 'actualizado', 'blue'], ...filas.map((f) => [...f, ahora, blue])] },
  });
  console.log(`TikTok anuncios: ${filas.length} filas`);
}

// Pauta por día de Meta (cuentas de la tienda online), Google Ads y TikTok (pestaña tiktok_gasto, la llena el gasto de
// Escalafy mientras TikTok no apruebe la API; ver app/api/tiktok).
async function pautaPorDia(desde, hasta) {
  const dias = new Map();
  const sumar = (fecha, k, v) => dias.set(fecha, { meta: 0, google: 0, tiktok: 0, ...dias.get(fecha), [k]: (dias.get(fecha)?.[k] ?? 0) + v });
  const meta = leerEnv('.meta-ads');
  for (const cuenta of meta.META_AD_ACCOUNTS.split(',').map((c) => c.trim()).filter(Boolean)) {
    let url = `https://graph.facebook.com/v21.0/${cuenta}/insights?fields=spend&time_increment=1&limit=100&time_range=${encodeURIComponent(JSON.stringify({ since: desde, until: hasta }))}&access_token=${meta.META_ADS_TOKEN}`;
    while (url) {
      const j = await fetch(url).then((r) => r.json());
      if (j.error) throw new Error(`Meta ${cuenta}: ${j.error.message}`);
      for (const d of j.data ?? []) sumar(d.date_start, 'meta', Number(d.spend || 0) * (META_RECARGO[cuenta] ?? 1));
      url = j.paging?.next ?? null;
    }
  }
  const oauth = JSON.parse(readFileSync(join(CLAVES, '.mateando-oauth.json'), 'utf8')).installed;
  const refresh = JSON.parse(readFileSync(join(CLAVES, '.mateando-gads-token.json'), 'utf8')).refresh_token;
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: oauth.client_id, client_secret: oauth.client_secret, refresh_token: refresh, grant_type: 'refresh_token' }),
  }).then((r) => r.json());
  const g = await fetch(`https://googleads.googleapis.com/v25/customers/${GOOGLE_ADS_CLIENTE}/googleAds:search`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `SELECT segments.date, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${desde}' AND '${hasta}'` }),
  }).then((r) => r.json());
  if (g.error) throw new Error(`Google Ads: ${g.error.message}`);
  for (const f of g.results ?? []) sumar(f.segments.date, 'google', Number(f.metrics.costMicros || 0) / 1e6);
  await tiktokAPlanilla(desde, hasta).catch((e) => console.log(`No pude leer TikTok: ${e.message}`));
  await tiktokAnunciosAPlanilla().catch((e) => console.log(`No pude leer anuncios de TikTok: ${e.message}`));
  const tiktok = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: "'tiktok_gasto'!A2:B", valueRenderOption: 'UNFORMATTED_VALUE' }).catch(() => null);
  for (const [fecha, gasto] of tiktok?.data.values ?? []) if (fecha >= desde && fecha <= hasta && Number(gasto)) sumar(String(fecha), 'tiktok', Number(gasto));
  // tiktok va al final: las filas viejas (sin TikTok) quedan con la misma forma
  return [...dias.entries()].map(([fecha, v]) => [fecha, r2(v.meta), r2(v.google), r2(v.meta + v.google + v.tiktok), r2(v.tiktok)]);
}

const hasta = diaAR(new Date().toISOString());
const d0 = new Date(`${hasta}T12:00:00Z`);
d0.setUTCDate(d0.getUTCDate() - (DIAS - 1));
let desde = d0.toISOString().slice(0, 10);

const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'emp_ventas'!A1:R`, valueRenderOption: 'UNFORMATTED_VALUE' });
const [enc, ...crudas] = res.data.values ?? [];
// emp_ventas guarda ~60 días: no recalcular (ni borrar de rentabilidad_tienda) días que ya no tiene.
const primerDia = crudas.reduce((m, r) => (diaAR(r[2]) < m ? diaAR(r[2]) : m), '9999-12-31');
if (primerDia > desde) desde = primerDia;
const col = Object.fromEntries(enc.map((k, i) => [k, i]));
const ventas = crudas
  .map((r) => Object.fromEntries(Object.keys(col).map((k) => [k, r[col[k]] ?? ''])))
  .filter((v) => Number(v.pago_estado) === 1 && diaAR(v.fecha) >= desde && diaAR(v.fecha) <= hasta);
// Medio de pago del local en Empretienda (26/10–8/11): sin nota se tomaba como tarjeta. Desde el 22-nov-2026 (Juampi:
// "quiero noviembre bien") se usa el medio cruzado con lo que entró de verdad (Point/QR de MP, recaudadora Aginco y
// planilla de efectivo), el mismo que muestra Métricas del local: data/local-medios-empretienda.json. Lo que no se pudo
// cruzar queda sin medio = facturado sin comisión de Point (criterio pesimista).
const MEDIOS_LOCAL = JSON.parse(readFileSync(new URL('../data/local-medios-empretienda.json', import.meta.url), 'utf8'));
for (const v of ventas) {
  const d = diaAR(v.fecha);
  if (Number(v.pago_metodo) === 3 && d >= '2026-10-26' && d < '2026-11-09' && (v.medio_local === 'tarjeta' || !v.medio_local))
    v.medio_local = MEDIOS_LOCAL[String(v.order_id)] || '';
}

// CMV y packaging por venta con las reglas de scripts/cmv.
const costos = await costosSku();
const archivoCostos = join(tmpdir(), `costos-tienda-${process.pid}.json`);
writeFileSync(archivoCostos, JSON.stringify(costos));
if (process.env.GUARDAR_COSTOS) writeFileSync(process.env.GUARDAR_COSTOS, JSON.stringify(costos)); // para comparar a mano
const entrada = ventas.map((v) => ({ id: String(v.order_id), fecha: diaAR(v.fecha), local: Number(v.pago_metodo) === 3, productos: JSON.parse(v.productos || '[]') }));
const cmv = new Map(
  JSON.parse(execFileSync('python3', [new URL('./cmv/cmv_orden.py', import.meta.url).pathname, archivoCostos], { input: JSON.stringify(entrada), encoding: 'utf8', maxBuffer: 64 << 20 }))
    .map((c) => [c.id, c]),
);

// Costo por regla de cada producto del catálogo, con las variantes vendidas en emp_ventas (~60 días), para
// /rentabilidad-tienda/costos → pestaña tienda_costos_producto. Si falla, la rentabilidad sigue.
try {
  const catalogo = (await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: "'emp_productos'!A2:E", valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
  const variantes = new Map(catalogo.map((r) => [String(r[1] ?? '').trim(), new Set()]));
  for (const r of crudas) {
    for (const p of JSON.parse(r[col.productos] || '[]')) {
      const n = String(p.n ?? '').trim();
      if (!variantes.has(n)) variantes.set(n, new Set());
      variantes.get(n).add(String(p.v ?? ''));
    }
  }
  const lista = [...variantes].filter(([n]) => n).map(([n, vs]) => ({ n, variantes: vs.size ? [...vs] : [''] }));
  const porRegla = JSON.parse(execFileSync('python3', [new URL('./cmv/costo_productos.py', import.meta.url).pathname, archivoCostos], { input: JSON.stringify(lista), encoding: 'utf8', maxBuffer: 64 << 20 }));
  const datos = new Map(catalogo.map((r) => [String(r[1] ?? '').trim(), r]));
  const filasProd = porRegla.map(({ n, costos: cs }) => {
    const valores = Object.values(cs).filter((c) => c != null);
    const r = datos.get(n);
    return [r ? String(r[0]) : '', n, r ? Number(r[3]) || 0 : 1, r ? String(r[4] ?? '') : '', valores.length ? Math.min(...valores) : '',
      valores.length ? Math.max(...valores) : '', Object.values(cs).filter((c) => c == null).length];
  });
  const TAB_PROD = 'tienda_costos_producto';
  const hojas = (await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID })).data.sheets.map((h) => h.properties.title);
  if (!hojas.includes(TAB_PROD)) await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID, requestBody: { requests: [{ addSheet: { properties: { title: TAB_PROD } } }] } });
  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `'${TAB_PROD}'!A:H` });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, range: `'${TAB_PROD}'!A1`, valueInputOption: 'RAW',
    requestBody: { values: [['id', 'producto', 'desactivado', 'foto', 'costo_min', 'costo_max', 'variantes_sin_costo', new Date().toISOString()], ...filasProd] },
  });
  console.log(`${TAB_PROD}: ${filasProd.length} productos (${filasProd.filter((f) => f[4] === '').length} sin costo por regla)`);
} catch (e) {
  console.log(`No pude calcular el costo por producto: ${String(e?.message ?? e).split('\n')[0]}`);
}
rmSync(archivoCostos, { force: true });

const pagosMP = new Map(await enLotes(ventas.filter((v) => v.mp_pago_id), 10, async (v) => [String(v.order_id), await comisionMP(v.mp_pago_id)]));

// Comisión promedio de los cobros con tarjeta en el local (Point y QR de MP), con IVA y cuotas: las ventas del local
// no se pueden cruzar una por una con su pago de MP.
async function tasaPoint(desde, hasta) {
  let monto = 0;
  let comision = 0;
  // De a un día: la segunda página (offset 100) de MP vuelve vacía, y a veces una consulta trae menos cobros que su
  // paging.total (sobre todo después de los miles de pedidos de comisionMP). Se reintenta hasta que cierre; con cobros
  // de menos el promedio daba 3% en vez de ~12%.
  for (const filtro of [{ operation_type: 'pos_payment' }, { 'point_of_interaction.type': 'INSTORE' }]) {
    for (let d = new Date(`${desde}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
      const fin = new Date(d);
      fin.setUTCDate(fin.getUTCDate() + 1);
      const q = new URLSearchParams({ range: 'date_created', begin_date: `${d.toISOString().slice(0, 10)}T03:00:00.000Z`, end_date: `${fin.toISOString().slice(0, 10)}T03:00:00.000Z`, status: 'approved', limit: '100', ...filtro });
      let j = null;
      for (let i = 0; i < 5 && !(Array.isArray(j?.results) && j.results.length >= Math.min(100, j.paging?.total ?? 0)); i++) {
        if (i) await new Promise((ok) => setTimeout(ok, 3000 * i));
        j = await fetch(`https://api.mercadopago.com/v1/payments/search?${q}`, { headers: { Authorization: `Bearer ${MP}` } }).then((r) => r.json()).catch(() => null);
      }
      if (!Array.isArray(j?.results)) throw new Error('Mercado Pago no devolvió los cobros del local (Point/QR)');
      for (const p of j.results) {
        monto += p.transaction_amount || 0;
        comision += (p.fee_details ?? []).filter((f) => f.fee_payer !== 'payer').reduce((t, f) => t + (f.amount || 0), 0);
      }
    }
  }
  return monto ? comision / monto : 0.04;
}
// Promedio de los últimos 30 días hasta el fin del rango: en un día o dos puede no haber cobros con tarjeta.
const desdePoint = new Date(`${hasta}T12:00:00Z`);
desdePoint.setUTCDate(desdePoint.getUTCDate() - 29);
const TASA_POINT = ventas.some((v) => v.medio_local === 'tarjeta') ? await tasaPoint(desdePoint.toISOString().slice(0, 10), hasta) : 0;
console.log(`Comisión promedio de Point/QR en el local: ${(TASA_POINT * 100).toFixed(2)}%`);

const filas = ventas.map((v) => {
  const metodo = Number(v.pago_metodo) === 3 && v.medio_local ? `local-${v.medio_local}` : PAGO[Number(v.pago_metodo)] ?? 'otro';
  const ventaIva = Number(v.subtotal) - Number(v.cupon) - Number(v.desc_pago);
  const mp = pagosMP.get(String(v.order_id));
  const cobrado = ventaIva + Number(v.envio_cobrado);
  const comisionIva =
    metodo === 'mercadopago' ? (mp?.comision ?? 0) : metodo === 'gocuotas' ? cobrado * GOCUOTAS_TASA * IVA : metodo === 'local-tarjeta' ? cobrado * TASA_POINT : 0;
  const sinComision = metodo === 'mercadopago' && !mp ? 1 : 0;
  const c = cmv.get(String(v.order_id)) ?? { cmv: 0, empaque: 0, despacho: 0, sin_costo: 0, sin_regla: [], sin_costo_n: [] };
  const facturada = FACTURADAS.has(metodo);
  const neto = (x) => (facturada ? x / IVA : x);
  const ventaSinIva = neto(ventaIva);
  // La de la financiera no lleva IVA: se resta tal cual.
  const comision = comisionIva / IVA + (NO_FACTURADAS_TRANSFERENCIA.has(metodo) ? cobrado * FINANCIERA_TASA : 0);
  // Envío (criterio de Ariel): lo que paga el cliente entra a la tienda (ingreso, sin IVA si se factura) y sobre eso se
  // pagan comisión, cuotas, IIBB y débitos y créditos; OCA cobra todos los envíos, gratis o no (costo sin IVA: el IVA se
  // recupera). Lo cobrado al cliente coincide con lo que factura OCA (factura de oct-2026), así que se toma igual.
  const envioCobrado = neto(Number(v.envio_cobrado || 0));
  const envioTienda = (Number(v.envio_cobrado || 0) + Number(v.envio_gratis || 0)) / IVA;
  const impuestos = facturada ? (ventaSinIva + envioCobrado) * IIBB : 0;
  const debCred = facturada ? cobrado * DEB_CRED : 0;
  const packaging = c.empaque + c.despacho;
  const productos = JSON.parse(v.productos || '[]');
  return [
    diaAR(v.fecha), String(v.order_id), String(v.numero), Number(v.pago_metodo) === 3 ? 'local' : 'online', metodo, String(v.envio),
    String(v.cp), String(v.provincia), String(v.ciudad), productos.reduce((s, p) => s + (p.q || 0), 0),
    r2(ventaSinIva), r2(neto(Number(v.cupon) + Number(v.desc_pago))), r2(envioCobrado), r2(comision), r2(envioTienda),
    r2(impuestos), r2(c.cmv), r2(packaging), r2(ventaSinIva + envioCobrado - comision - envioTienda - impuestos - debCred - c.cmv - packaging),
    c.sin_costo, sinComision, mp?.cuotas ?? '', String(v.fecha), JSON.stringify(productos.map((p) => ({ id: p.id, n: p.n, v: p.v, q: p.q, p: p.p }))),
    r2(debCred), facturada ? 1 : 0, (c.sin_costo_n ?? []).join(' | '),
    // parte de `comision` (sin IVA) que es costo de cuotas y descuentos de campañas de MP; vacío = sin desglose
    metodo === 'mercadopago' && mp ? r2(mp.financiacion / IVA) : '', metodo === 'mercadopago' && mp ? r2(mp.cupones / IVA) : '',
  ];
});
const COLS = ['fecha', 'order_id', 'numero', 'canal', 'pago', 'envio', 'cp', 'provincia', 'ciudad', 'unidades', 'venta', 'descuentos',
  'envio_cobrado', 'comision', 'envio_tienda', 'impuestos', 'costo', 'packaging', 'neto', 'sin_costo', 'sin_comision', 'cuotas', 'creada', 'productos', 'deb_cred', 'facturada',
  'sin_costo_productos', 'com_cuotas', 'com_cupon'];

const ads = await pautaPorDia(desde, hasta);
const suma = (i) => Math.round(filas.reduce((s, f) => s + f[i], 0)).toLocaleString('es-AR');
console.log(`${desde} a ${hasta}: ${filas.length} ventas · venta ${suma(10)} · neto ${suma(18)} · pauta ${Math.round(ads.reduce((s, a) => s + a[3], 0)).toLocaleString('es-AR')}`);
if (args.includes('--dry')) process.exit(0);
const n = await guardar(TAB, [...COLS, new Date().toISOString()], filas, desde, hasta);
await guardar(TAB_ADS, ['fecha', 'meta', 'google', 'total', 'tiktok', new Date().toISOString()], ads, desde, hasta);
console.log(`${TAB}: ${n} filas en total`);
