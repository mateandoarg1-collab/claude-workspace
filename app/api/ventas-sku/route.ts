import { google } from 'googleapis';
import { getAuth } from '@/lib/sheets';
import { conCache } from '@/lib/cache';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Unidades vendidas por SKU maestro y canal entre ?desde y ?hasta (YYYY-MM-DD, inclusive). Los kits ya vienen desarmados.
// Lee las pestañas "Catálogo" y "Por día" de la planilla "Ventas por producto y canal (mensual)", que llena
// scripts/ventas-producto-mes.ts cada hora desde la Mac (launchd com.mateando.ventas-producto). Devuelve todos los SKU del
// catálogo, aunque estén en 0. Una sola lectura a Sheets (batchGet) y memoria de 10 min: el 17-dic se pasó la cuota de
// 60 lecturas/min de la cuenta de servicio, que comparte todo el panel.
const PLANILLA = '1zdeBdV4ksPmcz2hoiu_-ijGm133ncDsDxXpunW349h8';
const CANALES = ['Tienda Online', 'Local Palermo', 'Local MDP', 'MeLi', 'Shopify', 'Mayorista'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MEMORIA_MS = 10 * 60e3;

let memoria: { t: number; cat: unknown[][]; dias: unknown[][] } | null = null;

async function datos() {
  if (memoria && Date.now() - memoria.t < MEMORIA_MS) return memoria;
  const s = google.sheets({ version: 'v4', auth: getAuth() });
  for (let intento = 0; ; intento++) {
    try {
      const r = await s.spreadsheets.values.batchGet({ spreadsheetId: PLANILLA, ranges: ["'Catálogo'!A2:E", "'Por día'!A2:D"], valueRenderOption: 'UNFORMATTED_VALUE' });
      const [c, d] = r.data.valueRanges ?? [];
      memoria = { t: Date.now(), cat: c?.values ?? [], dias: d?.values ?? [] };
      return memoria;
    } catch (e) {
      const cuota = /quota|rate/i.test(String((e as Error).message));
      if (!cuota || intento >= 3) { if (memoria) return memoria; throw e; }
      await new Promise((r) => setTimeout(r, 5000 * (intento + 1)));
    }
  }
}

export const GET = conCache(async (req: Request) => {
  const u = new URL(req.url).searchParams;
  const desde = u.get('desde') ?? '', hasta = u.get('hasta') ?? '';
  if (!FECHA.test(desde) || !FECHA.test(hasta)) return Response.json({ error: 'Fechas inválidas' }, { status: 400 });
  try {
    const { cat, dias } = await datos();
    type P = { sku: string; nombre: string; categoria: string; proveedor: string; foto: string; porCanal: Record<string, number>; total: number };
    const prods = new Map<string, P>(cat.map((f) => [String(f[0]), { sku: String(f[0]), nombre: String(f[1] ?? ''), categoria: String(f[2] ?? ''), proveedor: String(f[3] ?? ''), foto: String(f[4] ?? ''), porCanal: {}, total: 0 }]));
    let primerDia = '', ultimoDia = '';
    for (const [dia, sku, canal, cant] of dias) {
      const d = String(dia);
      if (!primerDia || d < primerDia) primerDia = d;
      if (d > ultimoDia) ultimoDia = d;
      if (d < desde || d > hasta) continue;
      const k = String(sku);
      const p = prods.get(k) ?? { sku: k, nombre: '(no está en el catálogo)', categoria: '', proveedor: '', foto: '', porCanal: {}, total: 0 };
      const n = Number(cant) || 0;
      p.porCanal[String(canal)] = (p.porCanal[String(canal)] ?? 0) + n;
      p.total += n;
      prods.set(k, p);
    }
    const productos = [...prods.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre));
    return Response.json({ desde, hasta, canales: CANALES, primerDia, ultimoDia, productos });
  } catch (e) {
    const m = String((e as Error).message ?? e);
    return Response.json({ error: /quota/i.test(m) ? 'Google está ocupado (demasiadas lecturas por minuto). Probá de nuevo en un minuto.' : m }, { status: 500 });
  }
}, 600);
