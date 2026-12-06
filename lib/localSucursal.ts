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
export const nroTxt = (nro: unknown, suc: unknown) => `${SUCURSALES[sucursalDe(suc)].letra}${nro}`;
