// Baja el catálogo completo de Empretienda (crudo, todos los campos) a un JSON, para igualar Shopify con la tienda.
// Corre en el servidor con el perfil compartido y el candado:
//   DISPLAY=:99 flock -w 900 /root/mateando/.navegador node scripts/servidor/bajar-catalogo-empretienda.mjs /root/mateando/catalogo-emp.json
// Despacio (2 s entre pedidos): el 23-nov-2026 un barrido rápido hizo que el firewall bloqueara la IP.
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const salida = process.argv[2] ?? 'catalogo-emp.json';
const ctx = await chromium.launchPersistentContext('/root/tildar_profile', { headless: false });
const page = ctx.pages()[0] ?? (await ctx.newPage());
let auth;
page.on('request', (r) => { if (r.url().includes('api.empretienda.com/producto') && r.headers().authorization) auth = r.headers().authorization; });
await page.goto('https://panel.empretienda.com/productos', { waitUntil: 'domcontentloaded', timeout: 60000 });
for (let i = 0; i < 30 && !auth; i++) await page.waitForTimeout(1000);
if (!auth) { console.log(`Sin token (¿sesión cerrada?) url=${new URL(page.url()).hostname}`); await ctx.close(); process.exit(1); }

const get = async (url) => {
  const r = await page.request.get(url, { headers: { authorization: auth, accept: 'application/json' }, timeout: 90000 });
  if (!r.ok()) throw new Error(`HTTP ${r.status()} ${new URL(url).pathname}`);
  return r.json();
};
const lista = [];
for (let p = 0; p < 50; p++) {
  const { data } = await get(`https://api.empretienda.com/producto?idCategorias=0&p_tipo_venta=-1&p_producto_digital=-1&p_oferta=-1&estado_stock=-1&orden=0&page=${p}&search=&search_codigo=&limit=100`);
  lista.push(...(data ?? []));
  await page.waitForTimeout(2000);
  if (!data || data.length < 100) break;
}
// detalle de cada producto (variantes, descripción): por si el listado no lo trae completo
const detalle = {};
for (const x of lista) {
  try { detalle[x.idProductos] = await get(`https://api.empretienda.com/producto/${x.idProductos}`); }
  catch (e) { detalle[x.idProductos] = { error: String(e.message) }; }
  await page.waitForTimeout(2000);
}
let categorias = null;
try { categorias = await get('https://api.empretienda.com/categoria'); } catch (e) { categorias = { error: String(e.message) }; }
writeFileSync(salida, JSON.stringify({ fecha: new Date().toISOString(), lista, detalle, categorias }));
console.log(`productos: ${lista.length} · detalles con error: ${Object.values(detalle).filter((d) => d.error).length}`);
await ctx.close();
