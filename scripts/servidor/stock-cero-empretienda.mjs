// Pone en 0 el stock de productos de Empretienda guardando con el formulario del panel (solo cambia s_cantidad).
//   DISPLAY=:99 flock -w 1500 /root/mateando/.navegador node stock-cero.mjs "NOMBRE EXACTO" ["OTRO"...]   (APLICAR=1 para guardar)
import { chromium } from "/root/claude-workspace/node_modules/playwright/index.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
const API = "https://api.empretienda.com", APLICAR = process.env.APLICAR === "1", DIR = "/root/despacho/backup-stock"; mkdirSync(DIR, { recursive: true });
const norm = (s) => String(s).toUpperCase().replace(/\s+/g, " ").trim();
const ctx = await chromium.launchPersistentContext("/root/tildar_profile", { headless: false });
try {
  const page = ctx.pages()[0] ?? (await ctx.newPage()); let auth;
  page.on("request", (r) => { if (r.url().includes("api.empretienda.com/producto") && r.headers().authorization) auth = r.headers().authorization; });
  await page.goto("https://panel.empretienda.com/productos", { waitUntil: "domcontentloaded", timeout: 60000 });
  for (let i = 0; i < 25 && !auth; i++) await page.waitForTimeout(1000);
  if (!auth) throw new Error("Sin sesión: " + new URL(page.url()).hostname);
  const get = async (u) => { const r = await page.request.get(API + u, { headers: { authorization: auth, accept: "application/json" } }); if (!r.ok()) throw new Error("HTTP " + r.status() + " " + u.slice(0, 30)); return r.json(); };
  for (const nombre of process.argv.slice(2)) {
    const { data } = await get(`/producto?idCategorias=0&p_tipo_venta=-1&p_producto_digital=-1&p_oferta=-1&estado_stock=-1&orden=0&page=0&search=${encodeURIComponent(nombre)}&search_codigo=&limit=50`);
    const m = data.filter((x) => norm(x.p_nombre) === norm(nombre));
    if (m.length !== 1) { console.log("NO ENCONTRADO", nombre, data.map((x) => `${x.idProductos} ${x.p_nombre}`).join(" / ").slice(0, 600)); continue; }
    const ID = m[0].idProductos; await page.waitForTimeout(1500);
    writeFileSync(`${DIR}/${ID}-antes-${Date.now()}.json`, JSON.stringify(await get(`/producto/${ID}`)));
    let visto = null, res = null; const url = `${API}/producto/${ID}`;
    await page.route(url, async (route) => {
      const req = route.request(); if (req.method() !== "PUT") return route.continue();
      const b = JSON.parse(req.postData()); visto = { nombre: b.p_nombre, antes: JSON.stringify(b.stock) };
      const ok = norm(b.p_nombre) === norm(nombre) && Array.isArray(b.stock) && b.stock.length && b.stock.every((s) => "s_cantidad" in s && !Number(s.s_ilimitado));
      if (!ok || !APLICAR) { visto.nota = ok ? "PRUEBA" : "FORMA INESPERADA, no se guardó"; return route.abort(); }
      b.stock = b.stock.map((s) => ({ ...s, s_cantidad: typeof s.s_cantidad === "string" ? "0" : 0 }));
      const r = await route.fetch({ postData: JSON.stringify(b) }); res = r.status() + " " + (await r.text()).slice(0, 150); return route.fulfill({ response: r });
    });
    await page.goto(`https://panel.empretienda.com/productos/editar/${ID}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction((n) => [...document.querySelectorAll("input")].some((i) => i.value.toUpperCase().replace(/\s+/g, " ").trim() === n), norm(nombre), { timeout: 60000 });
    await page.waitForSelector(".ql-editor", { timeout: 30000 }); await page.waitForTimeout(4000);
    await page.getByRole("button", { name: /^(guardar|actualizar|guardar cambios|guardar producto|editar producto)$/i }).last().click({ timeout: 15000 });
    for (let i = 0; i < 40 && !visto; i++) await page.waitForTimeout(500);
    await page.waitForTimeout(3000); await page.unroute(url);
    console.log(ID, nombre, "|", JSON.stringify(visto), "| RESPUESTA", res);
    const d = await get(`/producto/${ID}`); console.log("QUEDÓ", JSON.stringify((d.stock ?? d.data?.stock ?? d).map?.((s) => s.s_cantidad) ?? Object.keys(d)).slice(0, 300));
  }
} catch (e) { console.log("ERROR", e.message.slice(0, 300)); } finally { await ctx.close(); console.log("FIN"); }
