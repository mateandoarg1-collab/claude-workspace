// Baja SOLO el listado de productos de Empretienda (trae precios, variantes, fotos y categorías) y las categorías.
// Versión liviana de bajar-catalogo-empretienda.mjs: unos 7 pedidos en total, con 2 s entre cada uno, sin pedir el
// detalle producto por producto. Corre en el servidor con el perfil compartido y el candado:
//   cd /root/claude-workspace && DISPLAY=:99 flock -w 300 /root/mateando/.navegador timeout 5m \
//     node scripts/servidor/bajar-lista-empretienda.mjs /root/mateando/catalogo-emp-lista.json
// Solo lee: no cambia nada en Empretienda.
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const salida = process.argv[2] ?? 'catalogo-emp-lista.json';
const ctx = await chromium.launchPersistentContext('/root/tildar_profile', { headless: false });
const page = ctx.pages()[0] ?? (await ctx.newPage());
let auth;
page.on('request', (r) => { if (r.url().includes('api.empretienda.com/producto') && r.headers().authorization) auth = r.headers().authorization; });
try {
  await page.goto('https://panel.empretienda.com/productos', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 30 && !auth; i++) await page.waitForTimeout(1000);
  if (!auth) { console.log(`Sin token (¿sesión cerrada?) url=${new URL(page.url()).hostname}`); process.exitCode = 1; }
  else {
    const get = async (url) => {
      const r = await page.request.get(url, { headers: { authorization: auth, accept: 'application/json' }, timeout: 90000 });
      if (!r.ok()) throw new Error(`HTTP ${r.status()} ${new URL(url).pathname}`);
      return r.json();
    };
    const lista = [];
    for (let p = 0; p < 12; p++) {
      const { data } = await get(`https://api.empretienda.com/producto?idCategorias=0&p_tipo_venta=-1&p_producto_digital=-1&p_oferta=-1&estado_stock=-1&orden=0&page=${p}&search=&search_codigo=&limit=100`);
      lista.push(...(data ?? []));
      await page.waitForTimeout(2000);
      if (!data || data.length < 100) break;
    }
    let categorias = null;
    try { categorias = await get('https://api.empretienda.com/categoria'); } catch (e) { categorias = { error: String(e.message) }; }
    writeFileSync(salida, JSON.stringify({ fecha: new Date().toISOString(), lista, categorias }));
    console.log(`productos: ${lista.length} · activos: ${lista.filter((x) => !x.p_desactivado).length}`);
  }
} finally { await ctx.close(); }
