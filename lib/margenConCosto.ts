// Margen del Profit de /canales sin las ventas que tienen productos sin costo (Juampi, 28-nov-2026): esas ventas no
// entran ni con su venta ni con su costo. Ej.: 15.000 (costo 8.000) + 10.000 (sin costo) → 7.000 / 15.000.
// Lo que no es de una venta (pauta, honorarios, adicionales = neto total − ganancia) se reparte según la parte de la
// venta que sí tiene costo.
export type ItemMargen = { venta: number; neto: number; sinCosto: boolean };

export function margenConCosto(items: ItemMargen[], ventaTotal: number, netoTotal: number, ganancia: number) {
  const con = items.filter((i) => !i.sinCosto);
  const venta = con.reduce((s, i) => s + i.venta, 0);
  const neto = con.reduce((s, i) => s + i.neto, 0);
  const otros = netoTotal - ganancia;
  const parte = ventaTotal ? venta / ventaTotal : 0;
  return { margen: venta ? (neto - otros * parte) / venta : null, venta, excluidas: items.length - con.length };
}
