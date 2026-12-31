// Aviso «Faltan X costos» del botón Cargar costos (app/components/BotonCostos.tsx). Tipos de /api/costos/faltantes y
// lo que el navegador recuerda para que el aviso no quede atrasado: la API se guarda unos minutos en la CDN, así que
// un costo recién cargado seguiría figurando como faltante hasta que se renueve.
export type CanalId = 'tienda' | 'meli' | 'local' | 'mayorista' | 'internacional';
export type Faltante = { nombre: string; ventas: number };
export type CanalFaltantes = { id: CanalId; nombre: string; faltan: number; items: Faltante[]; error?: string };
export type Faltantes = { total: number; canales: CanalFaltantes[]; actualizado: string };

export const normalizar = (p: string) => p.toUpperCase().replace(/\s+/g, ' ').trim();
// Canales sin pantalla propia: sus costos se cargan por nombre de producto (pestaña costos_tienda).
export const POR_NOMBRE: CanalId[] = ['local', 'mayorista', 'internacional'];

const K_CARGADOS = 'costosCargados', K_CUENTA = 'costosFaltan';
const HORAS = 3 * 3600e3;
const leer = <T,>(k: string, vacio: T): T => {
  try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return vacio; }
};
const guardar = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin lugar o modo privado */ } };

// Un costo cargado recién por nombre: deja de contarse como faltante aunque la API todavía lo traiga.
export function marcarCargado(nombre: string) {
  const c = leer<Record<string, number>>(K_CARGADOS, {});
  const ahora = Date.now();
  for (const k of Object.keys(c)) if (ahora - c[k] > HORAS) delete c[k];
  c[normalizar(nombre)] = ahora;
  guardar(K_CARGADOS, c);
}
// Las pantallas de costos de Tienda y Meli saben al instante cuántos les faltan: lo anotan para el aviso.
export function anotarCuenta(canal: CanalId, n: number) {
  guardar(K_CUENTA, { ...leer<Record<string, { n: number; t: number }>>(K_CUENTA, {}), [canal]: { n, t: Date.now() } });
}

export function ajustar(f: Faltantes): Faltantes {
  const cargados = leer<Record<string, number>>(K_CARGADOS, {});
  const cuentas = leer<Record<string, { n: number; t: number }>>(K_CUENTA, {});
  const ahora = Date.now(), leido = Date.parse(f.actualizado) || 0;
  const canales = f.canales.map((c) => {
    if (POR_NOMBRE.includes(c.id)) {
      const items = c.items.filter((i) => !(ahora - (cargados[normalizar(i.nombre)] ?? 0) < HORAS));
      return { ...c, items, faltan: c.faltan - (c.items.length - items.length) };
    }
    const mia = cuentas[c.id];
    return mia && mia.t > leido ? { ...c, faltan: mia.n, items: mia.n ? c.items.slice(0, mia.n) : [] } : c;
  });
  return { ...f, canales, total: canales.reduce((s, c) => s + c.faltan, 0) };
}

export async function leerFaltantes(): Promise<Faltantes> {
  const r = await fetch('/api/costos/faltantes').then((x) => x.json());
  if (r.error) throw new Error(r.error);
  return ajustar(r);
}
