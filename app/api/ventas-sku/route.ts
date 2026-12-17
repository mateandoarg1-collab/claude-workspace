import { google } from 'googleapis';
import { getAuth } from '@/lib/sheets';
import { catalogo } from '@/lib/stock';
import { conCache } from '@/lib/cache';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Unidades vendidas por SKU maestro y canal entre ?desde y ?hasta (YYYY-MM-DD, inclusive). Los kits ya vienen desarmados.
// Lee la pestaña "Por día" de la planilla "Ventas por producto y canal (mensual)", que llena scripts/ventas-producto-mes.ts
// cada hora desde la Mac (launchd com.mateando.ventas-producto). Devuelve todos los SKU del catálogo, aunque estén en 0.
const PLANILLA = '1zdeBdV4ksPmcz2hoiu_-ijGm133ncDsDxXpunW349h8';
const CANALES = ['Tienda Online', 'Local Palermo', 'Local MDP', 'MeLi', 'Shopify', 'Mayorista'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const GET = conCache(async (req: Request) => {
  const u = new URL(req.url).searchParams;
  const desde = u.get('desde') ?? '', hasta = u.get('hasta') ?? '';
  if (!FECHA.test(desde) || !FECHA.test(hasta)) return Response.json({ error: 'Fechas inválidas' }, { status: 400 });
  try {
    const s = google.sheets({ version: 'v4', auth: getAuth() });
    const [cat, r] = await Promise.all([
      catalogo(),
      s.spreadsheets.values.get({ spreadsheetId: PLANILLA, range: "'Por día'!A2:D", valueRenderOption: 'UNFORMATTED_VALUE' }),
    ]);
    const filas = r.data.values ?? [];
    const prods = new Map(cat.map((p) => [p.sku, { sku: p.sku, nombre: p.nombre, categoria: p.categoria, proveedor: p.proveedores[0] ?? '', porCanal: {} as Record<string, number>, total: 0 }]));
    let primerDia = '', ultimoDia = '';
    for (const [dia, sku, canal, cant] of filas) {
      const d = String(dia);
      if (!primerDia || d < primerDia) primerDia = d;
      if (d > ultimoDia) ultimoDia = d;
      if (d < desde || d > hasta) continue;
      const k = String(sku);
      const p = prods.get(k) ?? { sku: k, nombre: '(no está en el catálogo)', categoria: '', proveedor: '', porCanal: {}, total: 0 };
      const n = Number(cant) || 0;
      p.porCanal[String(canal)] = (p.porCanal[String(canal)] ?? 0) + n;
      p.total += n;
      prods.set(k, p);
    }
    const productos = [...prods.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre));
    return Response.json({ desde, hasta, canales: CANALES, primerDia, ultimoDia, productos });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}, 600);
