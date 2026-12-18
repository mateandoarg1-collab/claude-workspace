// Compara los productos copiados que ya están en Shopify contra lo que se quiso cargar.
// Lee cada producto por su enlace directo de la tienda (los ocultos se abren por enlace directo).
//
//   node verificar-carga.mjs <productos.jsonl> [salida.json]
//
// productos.jsonl sale de armar-carga.mjs (una línea por producto, formato productSet).
import { readFileSync, writeFileSync } from 'node:fs';

const TIENDA = 'https://mateando-argentina.myshopify.com';
const [archivo, salida] = process.argv.slice(2);
if (!archivo) { console.error('Falta productos.jsonl'); process.exit(1); }

const esperados = readFileSync(archivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).input);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const centavos = (s) => (s == null ? null : Math.round(parseFloat(s) * 100));

async function bajar(handle) {
  for (let intento = 0; intento < 5; intento++) {
    const r = await fetch(`${TIENDA}/products/${handle}.js`, { headers: { 'user-agent': 'verificador-catalogo' } });
    if (r.status === 200) return { ok: true, datos: await r.json() };
    if (r.status === 404) return { ok: false, estado: 404 };
    await pausa(3000 * (intento + 1)); // 429/430/5xx: esperar y reintentar
  }
  return { ok: false, estado: 'sin respuesta' };
}

const problemas = [];
const totales = { productos: 0, encontrados: 0, variantes: 0, agotadas: 0, fotos: 0, fotosEsperadas: 0 };

for (const e of esperados) {
  totales.productos++;
  const r = await bajar(e.handle);
  await pausa(200);
  if (!r.ok) { problemas.push({ handle: e.handle, problema: `no se abre (${r.estado})` }); continue; }
  totales.encontrados++;
  const p = r.datos;
  const dif = [];

  if (p.title !== e.title) dif.push(`título: "${p.title}" ≠ "${e.title}"`);
  const tagsShopify = [...p.tags].sort().join('|');
  const tagsEsperados = [...e.tags].sort().join('|');
  if (tagsShopify !== tagsEsperados) dif.push(`etiquetas: ${tagsShopify} ≠ ${tagsEsperados}`);

  const opsEsperadas = (e.productOptions || []).map((o) => `${o.name}=${o.values.map((v) => v.name).join(',')}`).join(' ; ');
  const opsShopify = p.options.map((o) => `${o.name}=${o.values.join(',')}`).join(' ; ');
  const sinOpciones = !(e.productOptions || []).length;
  if (sinOpciones ? !(p.options.length === 1 && p.options[0].name === 'Title') : opsShopify !== opsEsperadas) {
    dif.push(`opciones: ${opsShopify} ≠ ${opsEsperadas || '(sin opciones)'}`);
  }

  if (p.variants.length !== e.variants.length) dif.push(`variantes: ${p.variants.length} ≠ ${e.variants.length}`);
  const porClave = new Map(p.variants.map((v) => [v.options.join(' / '), v]));
  for (const ve of e.variants) {
    totales.variantes++;
    const clave = sinOpciones ? 'Default Title' : ve.optionValues.map((o) => o.name).join(' / ');
    const v = porClave.get(clave);
    if (!v) { dif.push(`falta la variante "${clave}"`); continue; }
    const agotada = ve.inventoryItem.tracked === true;
    if (agotada) totales.agotadas++;
    if (v.price !== centavos(ve.price)) dif.push(`precio de "${clave}": ${v.price} ≠ ${centavos(ve.price)}`);
    if ((v.compare_at_price ?? null) !== centavos(ve.compareAtPrice)) dif.push(`precio tachado de "${clave}": ${v.compare_at_price} ≠ ${centavos(ve.compareAtPrice)}`);
    if (v.available !== !agotada) dif.push(`stock de "${clave}": disponible=${v.available}, esperado=${!agotada}`);
    if (ve.file && !v.featured_image) dif.push(`"${clave}" sin foto propia`);
    const gramos = Math.round((ve.inventoryItem.measurement?.weight?.value || 0) * 1000);
    if (v.weight !== gramos) dif.push(`peso de "${clave}": ${v.weight} ≠ ${gramos}`);
    if (v.requires_shipping !== ve.inventoryItem.requiresShipping) dif.push(`envío de "${clave}": ${v.requires_shipping}`);
  }

  const fotosEsperadas = new Set((e.files || []).map((f) => f.originalSource)).size;
  totales.fotos += p.images.length;
  totales.fotosEsperadas += fotosEsperadas;
  if (p.images.length !== fotosEsperadas) dif.push(`fotos: ${p.images.length} ≠ ${fotosEsperadas}`);

  if (dif.length) problemas.push({ handle: e.handle, problema: dif });
}

console.log(JSON.stringify(totales));
console.log(`productos con diferencias: ${problemas.length}`);
const porTipo = {};
for (const pr of problemas) {
  for (const d of [].concat(pr.problema)) {
    const tipo = d.split(/[:"(]/)[0].trim();
    porTipo[tipo] = (porTipo[tipo] || 0) + 1;
  }
}
console.log('por tipo:', JSON.stringify(porTipo));
for (const pr of problemas.slice(0, 15)) console.log('-', pr.handle, '→', [].concat(pr.problema).slice(0, 4).join(' | '));
if (salida) writeFileSync(salida, JSON.stringify({ totales, problemas }, null, 1));
