// Unidades vendidas por mes × producto (SKU maestro) × canal → planilla "Ventas por producto y canal" (pedido de Juampi, 17-dic-2026).
// Fuentes (las mismas del stock, pero acá MeLi Full SÍ cuenta porque es venta):
//   Tienda Online y Local (hasta 8-nov): stock_salidas_emp · Local desde 9-nov: "Ventas Caja" (Palermo / MDP por col U)
//   MeLi: rentabilidad_meli (sin reembolsadas ni anuladas) · Shopify: API · Mayorista: App Pedidos (sin presupuestos ni anulados)
// Todo se traduce con "Stock Equivalencias". Lo que no tiene equivalencia va a la pestaña "Sin traducir".
// Uso: npx tsx scripts/ventas-producto-mes.ts [--desde 2026-09-01] [--dry]
import { google } from 'googleapis';
import { getAuth } from '../lib/sheets';
import { STOCK_ID, catalogo, equivalencias, ventasShopify, skuExcel } from '../lib/stock';

export const PLANILLA = process.env.VENTAS_PRODUCTO_ID ?? '1zdeBdV4ksPmcz2hoiu_-ijGm133ncDsDxXpunW349h8';
const EMP = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const CAJA = '1Gy8M6ccHZr-BX86bC2CHW5M2Ryzz8LX7EmHaZvX57wc';
const CORTE_CAJA = '2026-11-09';
const CANALES = ['Tienda Online', 'Local Palermo', 'Local MDP', 'MeLi', 'Shopify', 'Mayorista'];
const BOMBILLA = 'BOMB-ACE-12001';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
// Incremental (17-dic-2026, pedido de Juampi): los días viejos ya quedan guardados en "Por día" y no se recalculan.
// Cada corrida rehace solo los últimos DIAS_REHACER días (anulaciones, reembolsos, pedidos cargados tarde).
// --todo rehace desde el 1-sep-2026; --desde YYYY-MM-DD rehace desde esa fecha.
const INICIO = '2026-09-01';
const DIAS_REHACER = 10;
const hace = (n: number) => new Date(Date.now() - 3 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
const DESDE = process.argv.includes('--todo') ? INICIO : (arg('--desde') ?? hace(DIAS_REHACER));
const DRY = process.argv.includes('--dry');

const s = google.sheets({ version: 'v4', auth: getAuth() });
// Reintenta cuando Google corta por cuota (60 lecturas/escrituras por minuto, compartidas con todo el panel).
async function reintentar<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 6 || !/quota|rate/i.test(String((e as Error).message))) throw e;
      await new Promise((r) => setTimeout(r, 15000 * (i + 1)));
    }
  }
}
const leer = async (id: string, r: string) => (await reintentar(() => s.spreadsheets.values.get({ spreadsheetId: id, range: r, valueRenderOption: 'UNFORMATTED_VALUE' }))).data.values ?? [];
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

(async () => {
  const [cat, eq] = await reintentar(() => Promise.all([catalogo(), equivalencias()]));
  const skus = new Set(cat.map((p) => p.sku));
  const info = new Map(cat.map((p) => [p.sku, p]));

  // tabla[mes|sku][canal] = unidades
  const tabla = new Map<string, Record<string, number>>();
  const porDia = new Map<string, number>(); // dia|sku|canal → unidades (lo lee /ventas-sku del panel para elegir período)
  const sumar = (dia: string, canal: string, sku: string, cant: number) => {
    if (dia < DESDE || !cant) return;
    const kd = `${dia}|${skuExcel(sku)}|${canal}`;
    porDia.set(kd, (porDia.get(kd) ?? 0) + cant);
    const k = `${dia.slice(0, 7)}|${skuExcel(sku)}`;
    const x = tabla.get(k) ?? {};
    x[canal] = (x[canal] ?? 0) + cant;
    tabla.set(k, x);
  };
  // Días anteriores a DESDE: se toman tal cual de la pestaña "Por día" (ya calculados en corridas anteriores).
  if (DESDE > INICIO && PLANILLA) {
    const viejas = await leer(PLANILLA, "'Por día'!A2:D").catch(() => [] as unknown[][]);
    if (!viejas.length) throw new Error('"Por día" vacía: correr con --todo');
    for (const [dia, sku, canal, cant] of viejas) {
      const d = String(dia);
      if (d >= DESDE) continue;
      porDia.set(`${d}|${sku}|${canal}`, Number(cant) || 0);
      const k = `${d.slice(0, 7)}|${sku}`;
      const x = tabla.get(k) ?? {};
      x[String(canal)] = (x[String(canal)] ?? 0) + (Number(cant) || 0);
      tabla.set(k, x);
    }
  }
  const sin = new Map<string, { canal: string; descripcion: string; unidades: number }>();
  const traducir = (dia: string, canal: string, canalEq: string, clave: string, desc: string, cant: number, directo?: string) => {
    if (dia < DESDE) return;
    const lista = eq.get(`${canalEq}|${clave}`) ?? (directo && skus.has(directo) ? [[directo, 1] as [string, number]] : undefined);
    if (!lista) {
      const k = `${canal}|${clave}`;
      const x = sin.get(k) ?? { canal, descripcion: desc, unidades: 0 };
      x.unidades += cant; sin.set(k, x);
      return;
    }
    for (const [sku, c] of lista) sumar(dia, canal, sku, c * cant);
  };

  // Índice de Tienda por nombre + valores de variante normalizados, para la caja ("NOMBRE (VARIANTE · c/ bombilla)").
  const tienda = new Map<string, [string, number][]>();
  for (const [k, v] of eq) {
    if (!k.startsWith('Tienda|')) continue;
    const [, nombre, variante = ''] = k.split('|');
    const valores = variante.split(/\s*,\s*/).map((p) => p.replace(/^[^:]*:\s*/, '')).join(' ');
    tienda.set(norm(`${nombre} ${valores}`), v);
    if (!tienda.has(norm(nombre))) tienda.set(norm(nombre), v);
  }

  const [emp, meli, mayo, shop, caja] = await Promise.all([
    leer(STOCK_ID, "'stock_salidas_emp'!A2:D"),
    leer(EMP, "'rentabilidad_meli'!A2:U"),
    leer(EMP, "'App Pedidos'!A2:T"),
    ventasShopify(DESDE),
    leer(CAJA, "'Ventas Caja'!A2:Y"),
  ]);

  for (const f of emp) {
    const dia = String(f[0]), canal = String(f[1]) === 'Local' ? 'Local Palermo' : 'Tienda Online';
    if (canal !== 'Tienda Online' && dia >= CORTE_CAJA) continue; // el local ya sale de la caja
    sumar(dia, canal, String(f[2]), Number(f[3]) || 0);
  }
  for (const f of meli) {
    if (Number(f[18]) || Number(f[20])) continue;
    traducir(String(f[0]), 'MeLi', 'MeLi', `${f[5]}|${f[6] ?? ''}`, String(f[7] ?? ''), Number(f[8]) || 0);
  }
  for (const f of mayo) {
    const dia = String(f[2] ?? '').slice(0, 10);
    if (!f[0] || f[19] === 'SI' || f[13] === 'Presupuesto') continue;
    let items: { nombre: string; cant: number; color?: string }[] = [];
    try { items = JSON.parse(String(f[5] || '[]')); } catch { continue; }
    for (const it of items) { const clave = [it.nombre, it.color].filter(Boolean).join(' | '); traducir(dia, 'Mayorista', 'Mayorista', clave, clave, Number(it.cant) || 0); }
  }
  for (const l of shop) traducir(l.dia, 'Shopify', 'Shopify', l.sku || l.desc, l.desc, l.cant, l.sku && skuExcel(l.sku));
  for (const f of caja) {
    const dia = String(f[1] ?? '').slice(0, 10);
    if (!f[0] || f[14] === 'anulada' || dia < CORTE_CAJA || dia < DESDE) continue;
    const canal = String(f[20] ?? '').trim().toLowerCase() === 'guemes' ? 'Local MDP' : 'Local Palermo';
    let items: { nombre: string; cant: number }[] = [];
    try { items = JSON.parse(String(f[15] || '[]')); } catch { continue; }
    // cambio de producto (col Y): lo que vuelve a la venta resta unidades (lo fallado no: salió igual del stock)
    try { items = [...items, ...(JSON.parse(String(f[24] || '{}')).devuelve ?? []).filter((d: { vuelve?: boolean }) => d.vuelve !== false).map((d: { nombre: string; cant: number }) => ({ nombre: d.nombre, cant: -(Number(d.cant) || 0) }))]; } catch {}
    for (const it of items) {
      const cant = Number(it.cant) || 0;
      // sin las marcas de la caja: " [LOCAL]" (producto propio del local) y " [PRECIO ESPECIAL, lista $…]"
      const limpio = String(it.nombre).replace(/\s*\[[^\]]*\]/g, '').trim();
      const m = limpio.match(/^(.*?)\s*\((.*)\)\s*$/);
      const base = m ? m[1] : limpio;
      const partes = m ? m[2].split('·').map((p) => p.trim()) : [];
      const bombilla = partes.some((p) => /^c\/\s*bombilla/i.test(p));
      const variante = partes.filter((p) => !/^c\/\s*bombilla/i.test(p)).join(' ');
      const lista = tienda.get(norm(`${base} ${variante}`)) ?? tienda.get(norm(base)) ?? tienda.get(norm(base.replace(/\s+-\s+[^-]+$/, '')));
      if (!lista) {
        const k = `${canal}|${it.nombre}`;
        const x = sin.get(k) ?? { canal, descripcion: String(it.nombre), unidades: 0 };
        x.unidades += cant; sin.set(k, x);
        continue;
      }
      for (const [sku, c] of lista) sumar(dia, canal, sku, c * cant);
      if (bombilla && !lista.some(([sku]) => skuExcel(sku) === BOMBILLA)) sumar(dia, canal, BOMBILLA, cant);
    }
  }

  // Salida
  const filas = [...tabla.entries()].map(([k, v]) => {
    const [mes, sku] = k.split('|');
    const p = info.get(sku);
    const porCanal = CANALES.map((c) => v[c] ?? 0);
    return [mes, sku, p?.nombre ?? '', p?.categoria ?? '', ...porCanal, porCanal.reduce((a, b) => a + b, 0)] as (string | number)[];
  }).sort((a, b) => String(b[0]).localeCompare(String(a[0])) || Number(b.at(-1)) - Number(a.at(-1)));
  const enc = ['Mes', 'SKU', 'Producto', 'Categoría', ...CANALES, 'Total'];

  const meses = [...new Set(filas.map((f) => String(f[0])))].sort();
  const porSku = new Map<string, Record<string, number>>();
  for (const p of cat) porSku.set(p.sku, {}); // todos los SKU del catálogo, aunque no tengan ventas
  for (const f of filas) { const x = porSku.get(String(f[1])) ?? {}; x[String(f[0])] = Number(f.at(-1)); porSku.set(String(f[1]), x); }
  const pivot = [['SKU', 'Producto', 'Categoría', ...meses, 'Total'],
    ...[...porSku.entries()].map(([sku, x]) => { const v = meses.map((m) => x[m] ?? 0); return [sku, info.get(sku)?.nombre ?? '', info.get(sku)?.categoria ?? '', ...v, v.reduce((a, b) => a + b, 0)]; })
      .sort((a, b) => Number(b.at(-1)) - Number(a.at(-1)))];
  const sinT = [['Canal', 'Publicación / producto', 'Unidades'], ...[...sin.values()].sort((a, b) => b.unidades - a.unidades).map((x) => [x.canal, x.descripcion, x.unidades])];

  const tot: Record<string, number> = {};
  for (const f of filas) CANALES.forEach((c, i) => { tot[`${f[0]} ${c}`] = (tot[`${f[0]} ${c}`] ?? 0) + Number(f[4 + i]); });
  console.log(tot);
  console.log('sin traducir:', [...sin.values()].reduce((a, x) => a + x.unidades, 0), 'u en', sin.size, 'productos;', 'top:', sinT.slice(1, 8));
  if (DRY || !PLANILLA) return;

  // Foto de cada SKU (pestaña "Stock Fotos" del stock: URLs del CDN de Shopify o cargadas desde la app de stock).
  const fotos = new Map((await leer(STOCK_ID, "'Stock Fotos'!A2:B")).filter((f) => f[0] && f[1]).map((f) => [skuExcel(String(f[0])), String(f[1])]));
  const ahora = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const hojas = [
    ['Por mes y canal', [enc, ...filas]],
    ['Por producto (total)', pivot],
    ['Sin traducir', sinT], // solo de los días recalculados en esta corrida
    ['Catálogo', [['sku', 'nombre', 'categoria', 'proveedor', 'foto'], ...cat.map((p) => [p.sku, p.nombre, p.categoria, p.proveedores[0] ?? '', fotos.get(p.sku) ?? ''])]],
    ['Por día', [['dia', 'sku', 'canal', 'unidades'], ...[...porDia.entries()].sort().map(([k, v]) => [...k.split('|'), v])]],
  ] as const;
  const existentes = ((await reintentar(() => s.spreadsheets.get({ spreadsheetId: PLANILLA }))).data.sheets ?? []).map((h) => h.properties?.title);
  const nuevas = hojas.filter(([t]) => !existentes.includes(t)).map(([t]) => ({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }));
  if (nuevas.length) await s.spreadsheets.batchUpdate({ spreadsheetId: PLANILLA, requestBody: { requests: nuevas } });
  for (const [t, v] of hojas) {
    await reintentar(() => s.spreadsheets.values.clear({ spreadsheetId: PLANILLA, range: `'${t}'` }));
    await reintentar(() => s.spreadsheets.values.update({ spreadsheetId: PLANILLA, range: `'${t}'!A1`, valueInputOption: 'RAW', requestBody: { values: v as (string | number)[][] } }));
  }
  console.log(`Planilla actualizada ${ahora}: ${filas.length} filas`);
})();
