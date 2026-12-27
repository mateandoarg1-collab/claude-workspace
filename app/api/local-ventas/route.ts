import { google } from 'googleapis';
import { getAuth } from '@/lib/sheets';
import { agregarMovimiento } from '@/lib/localEfectivo';
import { cambiarPago, horasCambio, leerPagos, limpiarPagos, pesosMP, type Parte } from '@/lib/localCambioPago';
import { leerCambio, limpiarDevueltos } from '@/lib/localCambioProducto';
import { getPagosLocal, getSucursalesMP } from '@/lib/mercadopago';
import { after } from 'next/server';
import { SUCURSALES, nroTxt, siguienteNroSuc, sucursalDe, type Sucursal } from '@/lib/localSucursal';
import { avisarTelegram } from '@/lib/telegram';
import { conLugar } from '@/lib/grilla';

export const dynamic = 'force-dynamic';

// Ventas de la caja del local (mateando-local.vercel.app). Desde el 8-nov-2026 el local va separado de Empretienda:
// cada venta se guarda acá con N° de pedido propio y correlativo, en la pestaña "Ventas Caja" de la planilla
// "Mateando_Flujo_Efectivo COSTA RICA". GET lista (más nuevas primero); POST guarda una venta o anula ({anular: nro}).
// Desde dic-2026 hay dos sucursales (lib/localSucursal): la columna U guarda "palermo" o "guemes" (vacía = Palermo).
const ID = '1Gy8M6ccHZr-BX86bC2CHW5M2Ryzz8LX7EmHaZvX57wc';
const HOJA = 'Ventas Caja';
const CORS = { 'access-control-allow-origin': 'https://mateando-local.vercel.app', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,x-pin' };

function sinPermiso(req: Request) {
  const pin = process.env.LOCAL_CAJA_PIN;
  if (!pin || req.headers.get('x-pin') === pin) return null;
  return Response.json({ error: 'Clave incorrecta' }, { status: 401, headers: CORS });
}
const sheets = () => google.sheets({ version: 'v4', auth: getAuth() });
const filas = async () => (await sheets().spreadsheets.values.get({ spreadsheetId: ID, range: `'${HOJA}'!A2:Y`, valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
const n = (x: unknown) => Math.round(Number(x) || 0);
// Lo que entra o sale de la caja de efectivo por cada parte en efectivo (pesos, dólares o euros).
async function moverEfectivo(pagos: Parte[], tipo: 'Ingreso' | 'Egreso', detalle: string, suc: Sucursal) {
  for (const p of pagos) {
    if (p.medio === 'Efectivo' && p.pesos) await agregarMovimiento({ tipo, categoria: 'Ventas mostrador', detalle, pesos: p.pesos }, suc);
    if ((p.medio === 'USD' || p.medio === 'EUR') && p.monto) {
      const m = tipo === 'Ingreso' ? p.monto : -p.monto;
      await agregarMovimiento({ tipo, categoria: 'Ventas mostrador', detalle: `${detalle} · ${p.medio} ${p.monto} a $${p.cotiz}`, ...(p.medio === 'USD' ? { usd: m } : { eur: m }) }, suc);
    }
  }
}
const txt = (x: unknown, max: number) => String(x ?? '').slice(0, max);
const plata = (x: unknown) => '$' + n(x).toLocaleString('es-AR');
// Aviso al celular de Juampi por cada venta y anulación (lib/telegram, 18-dic-2026), con lo vendido hoy en esa sucursal.
function avisoVenta(f: unknown[], todas: unknown[][], anulada = false) {
  const suc = sucursalDe(f[20]), nom = SUCURSALES[suc].nombre, nro = nroTxt(f[0], f[20], f[22]);
  const hoy = todas.filter((x) => x[0] && x[2] === f[2] && sucursalDe(x[20]) === suc && x[14] !== 'anulada' && !(anulada && n(x[0]) === n(f[0])));
  const dia = `Hoy en ${nom}: ${plata(hoy.reduce((s, x) => s + n(x[10]), 0))} · ${hoy.length} venta${hoy.length === 1 ? '' : 's'}`;
  if (anulada) return `❌ Anulada ${nro} · ${nom} · ${plata(f[10])}\n${dia}`;
  const dev = leerCambio(f).dev; // cambio de producto
  return `${dev.length ? '🔁 Cambio' : '💰'} ${nro} · ${nom} · ${plata(f[10])}\n${f[5]} · ${f[4]}\n${dev.map((d) => `Devuelve ${d.cant}x ${d.nombre}\n`).join('')}${String(f[12] ?? '').split(' | ').join('\n')}\n${dia}`;
}

export async function OPTIONS() { return new Response(null, { headers: CORS }); }

// Une las ventas con tarjeta/QR de los últimos 2 días con los pagos de Mercado Pago (Point/QR del local) por horario:
// el pago más cercano entre 20 min antes y 10 min después de guardar la venta, priorizando el mismo monto. El id del
// pago queda en la columna Q ("MP 123…"), así cada pago se usa una sola vez. Con dos sucursales, un cobro de una store de
// MP de Güemes solo se une con ventas de Güemes y uno de Costa Rica solo con Palermo (una store desconocida, con cualquiera).
const horaVenta = (f: unknown) => Date.parse(String(f).replace(' ', 'T') + ':00-03:00');
async function unirConMP(v: string[][]) {
  const desde = Date.now() - 2 * 864e5;
  const mpDe = (f: string[]) => pesosMP(leerPagos(f));
  // hora de la venta y, si después se cambió el medio de pago, la del cambio (ahí se cobró con Mercado Pago)
  const horas = (f: string[]) => [horaVenta(f[1]), ...horasCambio(f[23])];
  const pend = v.map((f, i) => ({ f, i })).filter(({ f }) => f[0] && mpDe(f) > 0 && f[14] !== 'anulada' && !f[16] && Math.max(...horas(f)) >= desde);
  if (!pend.length) return;
  // MP no acepta fechas ISO en Z: devuelve 0
  const [pagos, stores] = await Promise.all([getPagosLocal('NOW-3DAYS', 'NOW'), getSucursalesMP().catch(() => new Map<string, Sucursal>())]);
  // también los que quedaron sueltos al cambiar el pago (col X): que no se le asignen a otra venta
  const usados = new Set(v.flatMap((f) => [...`${f[16] ?? ''} ${f[23] ?? ''}`.matchAll(/MP (\d+)/g)].map((m) => m[1])));
  const libres = pagos.filter((p) => !usados.has(String(p.id)));
  const cambios: { range: string; values: string[][] }[] = [];
  for (const { f, i } of pend.sort((a, b) => horaVenta(a.f[1]) - horaVenta(b.f[1]))) {
    const ts = horas(f), total = mpDe(f);
    const dist = (p: { fecha: number }) => Math.min(...ts.map((t) => Math.abs(p.fecha - t)));
    const lejos = (p: { monto: number }) => (Math.abs(p.monto - total) > 1 ? 1 : 0);
    const suc = sucursalDe(f[20]);
    const cand = libres.filter((p) => ts.some((t) => p.fecha >= t - 20 * 60e3 && p.fecha <= t + 10 * 60e3) && (stores.get(p.store) ?? suc) === suc)
      .sort((a, b) => lejos(a) - lejos(b) || dist(a) - dist(b));
    const p = cand[0]; if (!p) continue;
    libres.splice(libres.indexOf(p), 1);
    // "MP 123 · Visa crédito": la tarjeta con la que pagó, para verla en el historial
    const TIPO: Record<string, string> = { credit_card: 'crédito', debit_card: 'débito', prepaid_card: 'prepaga', account_money: 'dinero en cuenta' };
    const marca = p.marca === 'account_money' ? '' : p.marca.replace(/^deb(?=[a-z])/, '').replace(/^\w/, (c) => c.toUpperCase());
    const tarjeta = [marca, TIPO[p.tipo] ?? p.tipo].filter(Boolean).join(' ');
    const txtMP = `MP ${p.id}${tarjeta ? ` · ${tarjeta}` : ''}${lejos(p) ? ` (cobró $${Math.round(p.monto)})` : ''}`;
    f[16] = txtMP;
    cambios.push({ range: `'${HOJA}'!Q${i + 2}`, values: [[txtMP]] });
  }
  if (cambios.length) await sheets().spreadsheets.values.batchUpdate({ spreadsheetId: ID, requestBody: { valueInputOption: 'RAW', data: cambios } });
}

export async function GET(req: Request) {
  const no = sinPermiso(req); if (no) return no;
  try {
    const v = await filas();
    let mpError = '';
    await unirConMP(v).catch((e) => { mpError = e instanceof Error ? e.message : String(e); });
    const ventas = v.filter((f) => f[0]).map((f) => {
      let items = []; try { items = JSON.parse(f[15] || '[]'); } catch {}
      return { nro: n(f[0]), fecha: f[1], dia: f[2], hora: f[3], cajera: f[4], medio: f[5], sub: n(f[6]), dTransf: n(f[7]), conDesc: n(f[8]),
        d: Number(f[9]) || 0, total: n(f[10]), unidades: n(f[11]), com: f[13] ?? '', estado: f[14] || 'ok', mp: f[16] ?? '', cambio: f[23] ?? '', ...leerCambio(f), pagos: leerPagos(f), items,
        sucursal: sucursalDe(f[20]), nroTxt: nroTxt(f[0], f[20], f[22]), factura: (() => { try { return f[19] ? JSON.parse(f[19]) : null; } catch { return null; } })() };
    }).reverse();
    return Response.json({ ventas, mpError }, { headers: { ...CORS, 'cache-control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: CORS });
  }
}

export async function POST(req: Request) {
  const no = sinPermiso(req); if (no) return no;
  try {
    const b = await req.json();
    const v = await filas();
    if (b.anular) {
      const i = v.findIndex((f) => n(f[0]) === n(b.anular));
      if (i < 0) return Response.json({ error: 'No existe ese pedido' }, { status: 404, headers: CORS });
      if (v[i][14] === 'anulada') return Response.json({ ok: true }, { headers: CORS });
      await sheets().spreadsheets.values.update({ spreadsheetId: ID, range: `'${HOJA}'!O${i + 2}`, valueInputOption: 'RAW', requestBody: { values: [['anulada']] } });
      // si fue en efectivo, sale la plata de la caja (contramovimiento en Movimientos)
      await moverEfectivo(leerPagos(v[i]), 'Egreso', `Anulación pedido N° ${nroTxt(n(b.anular), v[i][20], v[i][22])}`, sucursalDe(v[i][20]));
      after(() => avisarTelegram(avisoVenta(v[i], v, true)));
      return Response.json({ ok: true }, { headers: CORS });
    }
    // Editar un pedido ya cobrado: se cambian productos, quién cobró y comentario. El total y los pagos quedan como se
    // cobraron (la plata ya entró), salvo que venga `pago`: el cliente cambió cómo paga (lib/localCambioPago).
    if (b.editar) {
      const i = v.findIndex((f) => n(f[0]) === n(b.editar));
      if (i < 0) return Response.json({ error: 'No existe ese pedido' }, { status: 404, headers: CORS });
      const its = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((x: Record<string, unknown>) => ({
        nombre: txt(x.nombre, 160), cant: n(x.cant) || 1, precio: n(x.precio), local: !!x.local, n: txt(x.n, 160), v: txt(x.v, 200) }));
      if (!its.length) return Response.json({ error: 'Venta sin productos' }, { status: 400, headers: CORS });
      const fila = v[i];
      // Un cambio de producto se corrige anulándolo y cargándolo de nuevo: editarlo perdería la cuenta de lo que devolvió
      if (leerCambio(fila).dev.length) return Response.json({ error: 'Es un cambio: para corregirlo, anulalo y cargalo de nuevo en Cambios' }, { status: 409, headers: CORS });
      const cajera = txt(b.cajera || fila[4], 40), com = txt(b.com ?? fila[13], 300);
      const c = b.pago ? cambiarPago(fila, b.pago, cajera, Date.now()) : null;
      if (c && 'error' in c) return Response.json({ error: c.error }, { status: 409, headers: CORS });
      await sheets().spreadsheets.values.batchUpdate({ spreadsheetId: ID, requestBody: { valueInputOption: 'RAW', data: [
        { range: `'${HOJA}'!E${i + 2}`, values: [[cajera]] },
        { range: `'${HOJA}'!L${i + 2}:N${i + 2}`, values: [[its.reduce((s: number, x: { cant: number }) => s + x.cant, 0),
          its.map((x: { cant: number; nombre: string }) => `${x.cant}x ${x.nombre}`).join(' | '), com]] },
        { range: `'${HOJA}'!P${i + 2}`, values: [[JSON.stringify(its)]] },
        ...(c ? [{ range: `'${HOJA}'!F${i + 2}:K${i + 2}`, values: [c.celdas.FaK] }, { range: `'${HOJA}'!Q${i + 2}:R${i + 2}`, values: [[c.celdas.Q, c.celdas.R]] },
          { range: `'${HOJA}'!X${i + 2}`, values: [[c.celdas.X]] }] : []),
      ] } });
      if (!c) return Response.json({ ok: true }, { headers: CORS });
      // La plata en billetes: sale lo que se había anotado y entra lo nuevo, en la caja de su sucursal, con fecha de hoy
      let efectivo = c.sale.length || c.entra.length ? 'ok' : null;
      try {
        const det = `Cambio de pago pedido N° ${nroTxt(fila[0], fila[20], fila[22])} · ${cajera}`, suc = sucursalDe(fila[20]);
        await moverEfectivo(c.sale, 'Egreso', det, suc);
        await moverEfectivo(c.entra, 'Ingreso', det, suc);
      } catch (e) { efectivo = e instanceof Error ? e.message : String(e); }
      return Response.json({ ok: true, pago: { medio: c.medio, pagos: c.pagos, total: c.total, mp: c.mp, cambio: c.cambio }, efectivo }, { headers: CORS });
    }
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((i: Record<string, unknown>) => ({
      nombre: txt(i.nombre, 160), cant: n(i.cant) || 1, precio: n(i.precio), local: !!i.local, n: txt(i.n, 160), v: txt(i.v, 200) }));
    if (!items.length) return Response.json({ error: 'Venta sin productos' }, { status: 400, headers: CORS });
    // MODO SIN INTERNET (Juampi, 5-dic-2026): la caja guarda la venta en el equipo y la sube cuando vuelve la conexión,
    // con offlineId (único por venta) y cuando (hora real de la venta, en ms). offlineId va en la columna V: si llega dos
    // veces (se cortó justo al subirla) se devuelve la que ya estaba, así nunca se carga dos veces.
    const offlineId = txt(b.offlineId, 60);
    if (offlineId) {
      const ya = v.find((f) => String(f[21] ?? '') === offlineId);
      if (ya) return Response.json({ ok: true, repetida: true, nro: n(ya[0]), nroTxt: nroTxt(ya[0], ya[20], ya[22]), sucursal: sucursalDe(ya[20]), dia: ya[2], hora: ya[3] }, { headers: CORS });
    }
    const dev = limpiarDevueltos(b.dev); // cambio de producto: lo que devuelve (lib/localCambioProducto)
    const nro = Math.max(0, ...v.map((f) => n(f[0]))) + 1; // uno solo para las dos sucursales: nunca se repite
    const suc = sucursalDe(b.sucursal);
    const nroSuc = siguienteNroSuc(v, suc); // N° que se muestra (M1, M2… / P905…), propio de cada sucursal
    const pagos = limpiarPagos(Array.isArray(b.pagos) && b.pagos.length ? b.pagos : [{ medio: b.medio, pesos: b.total }]);
    // Hora de la venta: la de ahora, o la real si es una venta hecha sin internet (hasta 10 días atrás, nunca a futuro).
    const t0 = Number(b.cuando), real = t0 > Date.now() - 10 * 864e5 && t0 <= Date.now() + 5 * 60e3 ? t0 : Date.now();
    const ahora = new Date(real - 3 * 3600e3);
    const dia = ahora.toISOString().slice(0, 10).split('-').reverse().join('/');
    const hora = ahora.toISOString().slice(11, 16);
    const fila = [nro, ahora.toISOString().slice(0, 16).replace('T', ' '), dia, hora, txt(b.cajera, 40), txt(b.medio, 30), n(b.sub), n(b.dTransf),
      n(b.conDesc), Number(b.d) || 0, n(b.total), items.reduce((s: number, i: { cant: number }) => s + i.cant, 0),
      items.map((i: { cant: number; nombre: string }) => `${i.cant}x ${i.nombre}`).join(' | '), txt(b.com, 300), 'ok', JSON.stringify(items), '', JSON.stringify(pagos),
      '', '', suc, offlineId, nroSuc, '', dev.length ? JSON.stringify({ devuelve: dev, aFavor: Math.max(0, n(b.aFavor)) }) : '']; // S mail y T factura vacíos; U sucursal (una caja vieja que no la manda = Palermo); V id sin internet; W N° de la sucursal; X cambio de pago; Y cambio de producto
    await conLugar(sheets(), ID, HOJA, v.length + 2, () => sheets().spreadsheets.values.update({ spreadsheetId: ID, range: `'${HOJA}'!A${v.length + 2}:Y${v.length + 2}`, valueInputOption: 'RAW', requestBody: { values: [fila] } }));
    // Venta en efectivo: entra la plata en la planilla de efectivo de su sucursal, sin cargarla dos veces.
    let efectivo = null;
    if (pagos.some((p) => ['Efectivo', 'USD', 'EUR'].includes(p.medio))) {
      // «venta sin internet» solo si de verdad se subió tarde (16-dic-2026: la caja manda offlineId en TODAS las ventas,
      // para no cargarlas dos veces, y antes cada venta con wifi salía marcada como sin internet)
      const tarde = Date.now() - real > 3 * 60e3;
      const det = `Pedido N° ${nroTxt(nro, suc, nroSuc)} · ${fila[4]}${tarde ? ` · venta sin internet del ${dia} ${hora}` : ''}`;
      try { await moverEfectivo(pagos, 'Ingreso', det, suc); efectivo = 'ok'; }
      catch (e) { efectivo = e instanceof Error ? e.message : String(e); }
    }
    after(() => avisarTelegram(avisoVenta(fila, [...v, fila])));
    return Response.json({ ok: true, nro, nroTxt: nroTxt(nro, suc, nroSuc), sucursal: suc, dia, hora, efectivo }, { headers: CORS });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: CORS });
  }
}
