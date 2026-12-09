// Órdenes y catálogo de Empretienda → planilla (pestañas emp_ordenes y emp_productos), para /estadisticas.
// Empretienda no tiene API pública, pero el panel usa una interna con el token de la sesión: se toma el header
// Authorization de los pedidos que hace el propio panel y se reusa. Lo llama empretienda-metricas.mjs con la página
// ya logueada. Sin datos personales (el repo es público y la planilla se comparte): solo id, fecha, montos, medio y
// estado de pago, provincia y productos.
//
// payment.status: 1 pagada · 0 pendiente (transferencia sin confirmar) · 4 devuelta · 5 rechazada/abandonada.
// payment.method: 1 Mercado Pago · 3 Acordar (Local) · 5 Transferencia · 8 GoCuotas.

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const ORDENES = 'https://dashboard.empretienda.ar.ua.la/1/orders';
const PRODUCTOS = 'https://api.empretienda.com/producto';
const DIAS = 60;
const DESDE_CHINA = '2026-09-01T03:00:00Z'; // /china cuenta las ventas desde que llegó el container: no se borran
const RECIENTES = 15; // 9-nov-2026: 15 para re-leer el medio de las ventas del local desde el 26-oct
const IMG = 'https://d22fxaf9t8d39k.cloudfront.net/';

// Abre una pantalla del panel y devuelve el Authorization que usó contra `host`.
async function token(page, url, host) {
  let auth;
  const ver = (r) => { if (r.url().includes(host) && r.headers().authorization) auth = r.headers().authorization; };
  page.on('request', ver);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 30 && !auth; i++) await page.waitForTimeout(1000);
  page.off('request', ver);
  if (!auth) throw new Error(`El panel no hizo pedidos a ${host}`);
  return auth;
}

// Con reintentos: las páginas viejas del listado tardan. Los errores de Playwright traen el token y las cookies en el
// "Call log": nunca se relanzan tal cual (los logs de Actions son públicos).
async function json(page, url, auth) {
  const ruta = new URL(url);
  for (let i = 1; ; i++) {
    try {
      const r = await page.request.get(url, { headers: { authorization: auth, accept: 'application/json' }, timeout: 90000 });
      if (r.ok()) return r.json();
      if (i === 3) throw new Error(`HTTP ${r.status()}`);
    } catch (e) {
      if (i === 3) throw new Error(`${ruta.pathname}?${ruta.searchParams.get('page') ?? ''}: ${String(e?.message ?? e).split('\n')[0]}`);
    }
    await page.waitForTimeout(3000 * i);
  }
}

// Detalle de cada venta para /rentabilidad-tienda (scripts/tienda-rentabilidad.mjs): montos, descuentos, envío
// (lo cobrado al comprador y lo que paga la tienda por el envío gratis, que Empretienda cotiza con la cuenta de OCA),
// pago y productos con SKU. Sin datos personales: del destino solo ciudad, provincia y código postal.
const ventas = new Map();
export const ORDENES_COLS = ['order_id', 'numero', 'fecha', 'total', 'metodo', 'pago', 'provincia', 'productos'];
export const VENTAS_COLS = ['order_id', 'numero', 'fecha', 'pago_metodo', 'pago_estado', 'mp_pago_id', 'subtotal', 'cupon', 'desc_pago',
  'envio_cobrado', 'envio_gratis', 'envio_metodo', 'envio', 'cp', 'provincia', 'ciudad', 'productos', 'medio_local'];

// Ventas del local ("a acordar"): desde el 26-oct-2026 las chicas anotan el medio de pago en las observaciones
// (quedan en las notas de la dirección): la palabra o el código T = transferencia, E = efectivo, TAR = tarjeta. Como
// Empretienda pide 10 caracteres, la estiran ("efectivooooo"). Se guarda solo el medio, nunca el texto de la nota.
// 9-nov-2026 (Juampi): se busca la palabra en CUALQUIER parte de la nota, con errores de tipeo ("tranasfe",
// "efectivooo", "pago con transf"). Solo hay que reconocer transferencia y efectivo: el resto del local se cobra con
// Point/QR de Mercado Pago, así que desde el 26-oct todo lo que no es transferencia ni efectivo cuenta como tarjeta.
// 22-nov-2026 (Juampi): "cuando no se sabe" NO es tarjeta. Sin nota (o nota que no dice el medio) queda vacío = sin
// dato; "tarjeta" solo si la nota lo dice (tar, tarjeta, point, qr, débito, crédito, visa…). Métricas además confirma la
// tarjeta con los cobros de Point/QR de Mercado Pago (lib/localCajaVentas conTarjetaVerificada).
export function medioLocal(nota, fecha) {
  const t = String(nota ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z]+/g, ' ').replace(/([a-z])\1+/g, '$1').trim(); // "efectivooo" → "efectivo"
  const p = t.split(' ').filter(Boolean);
  if (p.some((w) => /^(tr|tf)/.test(w) || /^t$/.test(w)) || /transf/.test(t.replace(/ /g, ''))) return 'transferencia';
  if (p.some((w) => /^(ef|cash|cas$)/.test(w) || /^e$/.test(w)) || /efect/.test(t.replace(/ /g, ''))) return 'efectivo';
  if (p.some((w) => w === 'tar' || w === 'tc' || w === 'td' || w === 'mp' || /^(tarj|point|posnet|qr|debit|credit|visa|master|amex|cabal)/.test(w))
    || /mercadopago/.test(t.replace(/ /g, ''))) return 'tarjeta';
  return '';
}
export function venta(o) {
  const s = o.shipping ?? {};
  const a = s.address ?? {};
  return [
    o.id.replace(/^order-/, ''), o.number, o.created_at, o.payment?.method ?? '', o.payment?.status ?? '',
    o.payment?.method === 1 ? String(o.payment?.extra_reference_id ?? '') : '',
    o.subtotal ?? 0, o.coupon_discount ?? 0, o.payment_method_discount ?? 0, o.shipment_price ?? 0, s.free_shipment_price ?? 0,
    s.method ?? '', s.metadata?.label ?? '', a.zip_code ?? '', a.state ?? '', a.city ?? '',
    // productos: nombre y variante ("Opción: valor | Opción: valor", como el listado de Métricas que usa scripts/cmv)
    JSON.stringify((o.products ?? []).map((x) => ({
      id: String(x.product_id).replace(/^product-/, ''), sku: x.sku ?? '', n: x.name ?? '', q: x.quantity, p: x.price,
      v: (x.attributes ?? []).map((at) => `${at.name}: ${at.value}`).join(' | '),
    }))),
    o.payment?.method === 3 ? medioLocal(s.address?.notes ?? o.billing?.address?.notes, o.created_at) : '',
  ];
}

// Órdenes creadas en los últimos `dias` días (el listado viene de la más nueva a la más vieja). Devuelve también el
// corte usado y si el listado llegó hasta él (`completas`: false si se cortó por el tope de páginas). `pausa` (ms)
// entre páginas para los barridos largos, así no salta el firewall de Empretienda (23-nov-2026).
export async function leerOrdenes(page, dias, { pausa = 0 } = {}) {
  const auth = await token(page, 'https://panel.empretienda.com/listado-de-ventas', 'ar.ua.la/1/orders');
  const corte = new Date(Date.now() - dias * 864e5).toISOString();
  const filas = new Map();
  let completas = true;
  for (const archived of [0, 1]) {
    let llego = false;
    for (let p = 0; p < 400; p++) {
      if (p && pausa) await page.waitForTimeout(pausa);
      const lote = await json(page, `${ORDENES}?page=${p}&limit=100&sort=1&archived=${archived}`, auth);
      for (const o of lote) {
        if (o.created_at < corte) continue;
        ventas.set(o.id, venta(o));
        filas.set(o.id, [
          o.id.replace(/^order-/, ''), // el mismo order_id que queda en la URL de la página de gracias (/order) en GA4
          o.number,
          o.created_at,
          o.total,
          o.payment?.method ?? '',
          o.payment?.status ?? '',
          o.shipping?.address?.state ?? '',
          (o.products ?? []).map((x) => `${String(x.product_id).replace(/^product-/, '')}:${x.quantity}`).join(','),
        ]);
      }
      if (lote.length < 100 || lote.at(-1).created_at < corte) { llego = true; break; }
    }
    if (!llego) completas = false;
  }
  return { filas: [...filas.values()].sort((a, b) => String(b[2]).localeCompare(String(a[2]))), corte, completas };
}

export async function leerProductos(page) {
  const auth = await token(page, 'https://panel.empretienda.com/productos', 'api.empretienda.com/producto');
  const filas = [];
  for (let p = 0; p < 50; p++) {
    const { data } = await json(page, `${PRODUCTOS}?idCategorias=0&p_tipo_venta=-1&p_producto_digital=-1&p_oferta=-1&estado_stock=-1&orden=0&page=${p}&search=&search_codigo=&limit=100`, auth);
    for (const x of data ?? []) filas.push([x.idProductos, x.p_nombre, x.p_link, x.p_desactivado, x.imagenes?.[0]?.i_link ? `${IMG}${x.imagenes[0].i_link}` : '']);
    if (!data || data.length < 100) break;
  }
  return filas;
}

// Pisa la pestaña desde A1 y recién después borra lo que sobra abajo, así nunca queda vacía en el medio (antes era
// clear + update: si fallaba el update, quedaba vacía). Cada fila se completa hasta el ancho del encabezado: las que se
// leen de la planilla vienen sin las celdas vacías del final y si no quedaría lo que había antes en esa posición.
async function escribir(sheets, spreadsheetId, tab, encabezado, filas) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(title,gridProperties.rowCount)' });
  const hoja = meta.data.sheets.find((s) => s.properties.title === tab);
  if (!hoja) {
    await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] } });
  }
  const values = [encabezado, ...filas].map((f) => Array.from({ length: encabezado.length }, (_, i) => f[i] ?? ''));
  await sheets.spreadsheets.values.update({ spreadsheetId, range: `'${tab}'!A1`, valueInputOption: 'RAW', requestBody: { values } });
  const filasAntes = hoja?.properties.gridProperties?.rowCount ?? 0;
  if (filasAntes > values.length) {
    await sheets.spreadsheets.values.clear({ spreadsheetId, range: `'${tab}'!A${values.length + 1}:Z${filasAntes}` });
  }
}

// Fila de emp_ordenes a partir de la de emp_ventas: son las mismas órdenes y emp_ventas trae todo lo que hace falta.
// total = subtotal − cupón − descuento por medio de pago + envío cobrado (comparado el 9-dic-2026: igual al centavo en
// las 9.239 órdenes que estaban en las dos pestañas).
export function ordenDesdeVenta(v) {
  const n = (x) => Number(x) || 0;
  let productos = '';
  try { productos = JSON.parse(v[16] || '[]').map((x) => `${x.id}:${x.q}`).join(','); } catch {}
  return [String(v[0]), v[1], v[2], Math.round((n(v[6]) - n(v[7]) - n(v[8]) + n(v[9])) * 100) / 100, v[3] ?? '', v[4] ?? '', v[14] ?? '', productos];
}

// Une lo recién bajado (manda en la ventana reciente, desde `corteNuevas`) con lo que ya estaba en las pestañas desde
// el corte. emp_ordenes se completa con emp_ventas: así se recuperó el 9-dic-2026 lo que se había borrado el 2-dic.
export function unir({ nuevas, nuevasVentas, previas, previasVentas, corte, corteNuevas }) {
  const viejas = (filas) => filas.filter((f) => String(f[2]) >= corte && String(f[2]) < corteNuevas);
  const idsV = new Set(nuevasVentas.map((v) => String(v[0])));
  const filasVentas = [...nuevasVentas, ...viejas(previasVentas).filter((v) => !idsV.has(String(v[0])))];
  const idsO = new Set(nuevas.map((o) => String(o[0])));
  const ordenes = [...nuevas, ...viejas(previas).filter((o) => !idsO.has(String(o[0])))];
  const ya = new Set(ordenes.map((o) => String(o[0])));
  const rearmadas = filasVentas.filter((v) => !ya.has(String(v[0]))).map(ordenDesdeVenta);
  ordenes.push(...rearmadas);
  const porFecha = (a, b) => String(b[2]).localeCompare(String(a[2]));
  return { ordenes: ordenes.sort(porFecha), filasVentas: filasVentas.sort(porFecha), rearmadas: rearmadas.length };
}

// Nunca escribir menos órdenes viejas de las que había: lo anterior a la ventana recién bajada solo puede salir de la
// pestaña, así que si la orden más vieja queda más nueva que antes, o quedan menos órdenes viejas, algo se leyó mal.
export function controlarViejas(tab, antes, despues, corte, corteNuevas) {
  const desdeCorte = (filas) => filas.filter((f) => String(f[2]) >= corte);
  const a = desdeCorte(antes), d = desdeCorte(despues);
  if (!a.length) return;
  const masVieja = (filas) => filas.reduce((m, f) => (String(f[2]) < m ? String(f[2]) : m), '9999');
  const viejas = (filas) => filas.filter((f) => String(f[2]) < corteNuevas).length;
  if (masVieja(d) > masVieja(a) || viejas(d) < viejas(a)) {
    throw new Error(`${tab}: quedaría desde ${masVieja(d).slice(0, 10)} con ${viejas(d)} órdenes viejas (había desde `
      + `${masVieja(a).slice(0, 10)}, ${viejas(a)}): no escribo nada`);
  }
}

// Cada corrida baja solo los últimos RECIENTES días (donde cambian los estados de pago; ~140 órdenes por día contando
// intentos de pago fallidos) y conserva de la planilla lo anterior, desde DESDE_CHINA.
// 2-dic-2026 12:07: la lectura de emp_ordenes vino vacía (o falló y el .catch la tomó como vacía), bajó solo 60 días y
// pisó la pestaña: se perdió todo lo anterior al 3-oct. Desde el 9-dic: si no se puede leer, no se toca nada; si
// emp_ventas está vacía de verdad, se baja todo desde el corte (como mucho un barrido cada 12 h); y antes de escribir
// se controla que no se pierdan órdenes viejas.
const MARCA_BARRIDO = join(tmpdir(), 'mateando-barrido-ordenes');
export async function volcarOrdenes(page, sheets, spreadsheetId) {
  const t0 = Date.now();
  const seg = () => `${Math.round((Date.now() - t0) / 1000)} s`;
  let previas, previasVentas;
  try {
    const titulos = (await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' })).data.sheets.map((s) => s.properties.title);
    const leer = async (tab, rango) => (titulos.includes(tab)
      ? (await sheets.spreadsheets.values.get({ spreadsheetId, range: `'${tab}'!${rango}`, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? []
      : []);
    previas = await leer('emp_ordenes', 'A2:H');
    previasVentas = await leer('emp_ventas', 'A2:R');
  } catch (e) {
    throw new Error(`No pude leer emp_ordenes/emp_ventas, no toco nada: ${String(e?.message ?? e).split('\n')[0]}`);
  }
  const corte = new Date(Math.min(Date.now() - DIAS * 864e5, Date.parse(DESDE_CHINA))).toISOString();
  // emp_ventas tiene todo (emp_ordenes se rearma de ella): solo si está vacía hay que bajar todo desde el corte.
  const barrido = !previasVentas.length;
  if (barrido) {
    const ultimo = existsSync(MARCA_BARRIDO) ? Date.parse(readFileSync(MARCA_BARRIDO, 'utf8')) : 0;
    if (Date.now() - ultimo < 12 * 3600e3) throw new Error('emp_ventas vacía y ya hubo un barrido completo hace menos de 12 h: no repito');
    writeFileSync(MARCA_BARRIDO, new Date().toISOString());
  }
  const dias = barrido ? Math.ceil((Date.now() - Date.parse(corte)) / 864e5) + 1 : RECIENTES;
  const { filas: nuevas, corte: corteNuevas, completas } = await leerOrdenes(page, dias, { pausa: barrido ? 1500 : 0 });
  if (!completas) throw new Error(`El listado no llegó a ${dias} días atrás (tope de páginas): no escribo nada`);
  console.log(`Órdenes de ${dias} días bajadas${barrido ? ' (emp_ventas vacía: barrido desde el corte)' : ''} (${seg()})`);
  const { ordenes, filasVentas, rearmadas } = unir({ nuevas, nuevasVentas: [...ventas.values()], previas, previasVentas, corte, corteNuevas });
  controlarViejas('emp_ventas', previasVentas, filasVentas, corte, corteNuevas);
  controlarViejas('emp_ordenes', previas, ordenes, corte, corteNuevas);
  await escribir(sheets, spreadsheetId, 'emp_ventas', VENTAS_COLS, filasVentas);
  console.log(`emp_ventas escrita: ${filasVentas.length} (${seg()})`);
  await escribir(sheets, spreadsheetId, 'emp_ordenes', ORDENES_COLS, ordenes);
  console.log(`emp_ordenes escrita: ${ordenes.length}${rearmadas ? ` (${rearmadas} rearmadas desde emp_ventas)` : ''} (${seg()})`);
  const productos = await leerProductos(page);
  await escribir(sheets, spreadsheetId, 'emp_productos', ['id', 'nombre', 'link', 'desactivado', 'imagen'], productos);
  console.log(`Órdenes desde ${corte.slice(0, 10)}: ${ordenes.length} · productos: ${productos.length} (${seg()})`);
}
