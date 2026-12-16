// Sucursales de la caja del local (Juampi, 5-dic-2026): Palermo Hollywood (CABA) y Güemes (Mar del Plata, abre a
// mediados de diciembre). Cada venta de "Ventas Caja" guarda su sucursal en la columna U; vacía = Palermo (todo lo
// anterior). El N° de pedido sigue siendo uno solo y correlativo para las dos (así nunca se repite); se muestra con la
// letra de la sucursal adelante: P412 (Palermo), M413 (Mar del Plata).
export type Sucursal = 'palermo' | 'guemes';

export const SUCURSALES: Record<Sucursal, {
  letra: string; nombre: string; direccion: string; zona: string; movimientos: string; maps?: string; resena?: string;
}> = {
  palermo: {
    letra: 'P', nombre: 'Palermo Hollywood', direccion: 'Costa Rica 5651', zona: 'Palermo Hollywood', movimientos: 'Movimientos',
    maps: 'https://maps.google.com/?cid=2895189545321051882',
    resena: 'https://search.google.com/local/writereview?placeid=ChIJrXklNJq1vJUR6jZJVo3HLSg',
  },
  // Sin ficha de Google todavía: el ticket va sin link al mapa ni QR de reseña hasta que exista.
  guemes: { letra: 'M', nombre: 'Güemes', direccion: 'Güemes 2763', zona: 'Mar del Plata', movimientos: 'Movimientos Güemes' },
};

export const sucursalDe = (x: unknown): Sucursal => (String(x ?? '').trim().toLowerCase() === 'guemes' ? 'guemes' : 'palermo');
// N° propio de cada sucursal (Juampi, 16-dic-2026: «que Güemes tenga sus propios números empezando del 1, que no se
// intercale con Palermo»). La columna A sigue siendo el N° interno, único para las dos (con ése se anula, se factura, se
// manda el ticket y se cruza la rentabilidad); la columna W guarda el N° que se muestra con la letra. Palermo sin W = su
// N° interno de siempre (y sigue desde el último de Palermo); Güemes arrancó de nuevo en M1 el 16-dic-2026.
export const nroTxt = (nro: unknown, suc: unknown, nroSuc?: unknown) =>
  `${SUCURSALES[sucursalDe(suc)].letra}${Math.round(Number(nroSuc)) || nro}`;
export function siguienteNroSuc(filas: unknown[][], suc: Sucursal) {
  let max = 0;
  for (const f of filas) {
    if (!f[0] || sucursalDe(f[20]) !== suc) continue;
    max = Math.max(max, Math.round(Number(f[22])) || (suc === 'palermo' ? Math.round(Number(f[0])) || 0 : 0));
  }
  return max + 1;
}
