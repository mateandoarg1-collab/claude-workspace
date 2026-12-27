// CAMBIOS de producto en la caja del local (Juampi, 27-dic-2026: «el apartado CAMBIOS: qué devuelve, qué compra, cómo pagó
// la diferencia y cualquier observación»). Un cambio es una fila más de «Ventas Caja»: los productos (P) son lo que se
// LLEVA, G = la diferencia a precio de lista, K = lo que pagó de diferencia (0 si es mano a mano: medio «Cambio») y lo que
// DEVUELVE va en la columna Y: {"devuelve":[…],"aFavor":n}. Así la caja de efectivo, Mercado Pago, los cierres y la venta
// del día siguen igual. Leen la columna Y: local-ventas, local-ticket-mail, scripts/local-rentabilidad.mjs (descuenta el
// costo de lo que vuelve a la venta) y scripts/ventas-producto-mes.ts (descuenta las unidades).
export type Devuelto = {
  nombre: string; cant: number; precio: number; // precio = lo que se le reconoce por unidad, a precio de lista
  local: boolean; n: string; v: string;
  vuelve: boolean; // true: vuelve a la venta · false: fallado o usado
  orig: number; idx: number; origTxt: string; // venta original (N° interno y renglón) o de dónde es si no es de la caja
};
const n = (x: unknown) => Math.round(Number(x) || 0);
const txt = (x: unknown, max: number) => String(x ?? '').slice(0, max);

export const limpiarDevueltos = (x: unknown): Devuelto[] => (Array.isArray(x) ? x : []).slice(0, 30).map((d: Record<string, unknown>) => ({
  nombre: txt(d.nombre, 160), cant: Math.max(1, n(d.cant)), precio: Math.max(0, n(d.precio)), local: !!d.local, n: txt(d.n, 160), v: txt(d.v, 200),
  vuelve: d.vuelve !== false, orig: Math.max(0, n(d.orig)), idx: Math.max(0, n(d.idx)), origTxt: txt(d.origTxt, 60) })).filter((d) => d.nombre);

export function leerCambio(f: unknown[]): { dev: Devuelto[]; aFavor: number } {
  try { const y = JSON.parse(String(f[24] || '')); return { dev: limpiarDevueltos(y.devuelve), aFavor: n(y.aFavor) }; } catch { return { dev: [], aFavor: 0 }; }
}
