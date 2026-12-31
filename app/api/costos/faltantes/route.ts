import { conCache } from '@/lib/cache';
import { getPublicaciones } from '@/lib/costosMeli';
import { getCostosTienda, getProductosTienda, normalizar, vigentes } from '@/lib/costosTienda';
import type { CanalFaltantes, CanalId, Faltante } from '@/lib/costosFaltantes';

export const maxDuration = 60;

// Costos de producto que faltan en cada canal, para el aviso «Faltan X costos» del botón Cargar costos (Juampi,
// 31-dic-2026: «sea el canal que sea, para mantener actualizados los costos»).
//  - Tienda: productos vendidos en 60 días sin costo (lo mismo que «Sin costo» de /rentabilidad-tienda/costos).
//  - Meli: publicaciones activas o vendidas en 30 días sin costo (lo mismo que «Sin costo» de /rentabilidad-meli/costos).
//  - Local, Mayorista e Internacional: productos vendidos en los últimos 30 días que quedaron sin costo. Se cargan por
//    nombre en la pestaña costos_tienda (sección «Otros canales» de la pantalla de costos); los ya cargados no cuentan.
// Si un canal no se puede leer, los demás igual se informan (ese canal va con `error`).
type Orden = { faltan?: string[] };
type VentaIntl = { fecha: string; productos: { titulo: string; costo: number | null }[] };

const dia = (n: number) => new Date(Date.now() - 3 * 3600e3 - n * 864e5).toISOString().slice(0, 10);

// Una lista de nombres por venta → nombres distintos con en cuántas ventas aparecen.
function contar(ventas: string[][], cargados: Map<string, number>): Faltante[] {
  const m = new Map<string, Faltante>();
  for (const nombres of ventas) {
    for (const nombre of new Set(nombres.map((x) => x.trim()).filter(Boolean))) {
      const k = normalizar(nombre);
      if (cargados.has(k)) continue;
      const f = m.get(k) ?? { nombre, ventas: 0 };
      f.ventas++;
      m.set(k, f);
    }
  }
  return [...m.values()].sort((a, b) => b.ventas - a.ventas || a.nombre.localeCompare(b.nombre));
}

async function canal(id: CanalId, nombre: string, leer: () => Promise<Faltante[]>): Promise<CanalFaltantes> {
  try {
    const items = await leer();
    return { id, nombre, faltan: items.length, items: items.slice(0, 150) };
  } catch (e) {
    return { id, nombre, faltan: 0, items: [], error: e instanceof Error ? e.message : String(e) };
  }
}

async function obtener(req: Request) {
  try {
    const origen = new URL(req.url).origin;
    const json = async <T,>(ruta: string): Promise<T> => {
      const r = await fetch(`${origen}${ruta}`).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      return r;
    };
    const manuales = await getCostosTienda();
    const cargados = vigentes(manuales);
    const rango = `desde=${dia(29)}&hasta=${dia(0)}`;
    const canales = await Promise.all([
      canal('tienda', 'Tienda', async () =>
        (await getProductosTienda(manuales)).filter((p) => p.sinCosto).map((p) => ({ nombre: p.producto, ventas: p.ventas }))),
      canal('meli', 'Mercado Libre', async () =>
        (await getPublicaciones()).filter((p) => p.costo == null && (p.activa || p.vendidas30 > 0))
          .map((p) => ({ nombre: [p.titulo, p.variante].filter(Boolean).join(' · '), ventas: p.vendidas30 }))
          .sort((a, b) => b.ventas - a.ventas)),
      canal('local', 'Local', async () =>
        contar((await json<{ ordenes: Orden[] }>(`/api/rentabilidad/canal?canal=local&${rango}`)).ordenes.map((o) => o.faltan ?? []), cargados)),
      canal('mayorista', 'Mayorista', async () =>
        contar((await json<{ ordenes: Orden[] }>(`/api/rentabilidad/canal?canal=mayorista&${rango}`)).ordenes.map((o) => o.faltan ?? []), cargados)),
      canal('internacional', 'Internacional', async () =>
        contar((await json<{ ventas: VentaIntl[] }>('/api/internacional')).ventas.filter((v) => v.fecha >= dia(29))
          .map((v) => v.productos.filter((p) => p.costo == null).map((p) => p.titulo)), cargados)),
    ]);
    return Response.json({ total: canales.reduce((s, c) => s + c.faltan, 0), canales, actualizado: new Date().toISOString() });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = conCache(obtener, 300);
