// Cambiar cómo se pagó una venta ya guardada de la caja (Juampi, 23-dic-2026: «el cliente se arrepintió, edito y queda en
// transferencia»). Acá va solo la cuenta, sin tocar la planilla: qué celdas cambian y qué plata entra o sale de la caja de
// efectivo. Lo usa app/api/local-ventas (POST {editar, pago}).
export type Parte = { medio: string; pesos: number; cotiz?: number; monto?: number };
export const MEDIOS = ['Efectivo', 'Transferencia', 'Débito', 'Crédito', 'QR MP', 'USD', 'EUR', 'Mixto'];
export const CON_MP = new Set(['Débito', 'Crédito', 'QR MP']);
const EN_CAJA = new Set(['Efectivo', 'USD', 'EUR']);
const n = (x: unknown) => Math.round(Number(x) || 0);
const plata = (x: unknown) => '$' + n(x).toLocaleString('es-AR');

// Partes del pago (col R, JSON): [{medio, pesos, cotiz?, monto?}]. Ventas viejas sin R: una sola parte con el total.
export function leerPagos(f: unknown[]): Parte[] {
  try { const p = JSON.parse(String(f[17] || '')); if (Array.isArray(p) && p.length) return p; } catch {}
  return [{ medio: String(f[5]), pesos: n(f[10]) }];
}
export const limpiarPagos = (x: unknown): Parte[] => (Array.isArray(x) ? x : []).slice(0, 4).map((p: Record<string, unknown>) => ({
  medio: String(p.medio ?? '').slice(0, 20), pesos: n(p.pesos), ...(p.cotiz ? { cotiz: Number(p.cotiz) || 0, monto: Math.round((Number(p.monto) || 0) * 100) / 100 } : {}) }));
export const pesosMP = (p: Parte[]) => p.filter((x) => CON_MP.has(x.medio)).reduce((s, x) => s + x.pesos, 0);
const describir = (medio: string, p: Parte[], total: unknown) => (p.length > 1 ? p.map((x) => `${x.medio} ${plata(x.pesos)}`).join(' + ') : `${medio} ${plata(total)}`);

// Columna X «cambio_pago»: un renglón por cambio, "2026-12-23 20:10 · Transferencia $37.425 → Crédito $49.900 · LUCIA".
// La última hora sirve para buscar el pago de Mercado Pago, que se hace al cambiar y no a la hora de la venta.
export const horasCambio = (x: unknown) => [...String(x ?? '').matchAll(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d)/gm)].map((m) => Date.parse(`${m[1]}T${m[2]}:00-03:00`));

export type Pago = { medio?: unknown; pagos?: unknown; total?: unknown; sub?: unknown; dTransf?: unknown; conDesc?: unknown; d?: unknown; antes?: { medio?: unknown; total?: unknown } };
export function cambiarPago(f: unknown[], b: Pago, cajera: string, ahora: number) {
  const medio = String(b.medio ?? ''), pagos = limpiarPagos(b.pagos), total = n(b.total);
  const antes = leerPagos(f), totalAntes = n(f[10]);
  if (f[14] === 'anulada') return { error: 'El pedido está anulado' };
  // dos equipos, doble toque o un reintento: nunca se mueve dos veces la caja de efectivo
  if (String(b.antes?.medio ?? '') !== String(f[5]) || Math.abs(n(b.antes?.total) - totalAntes) > 1)
    return { error: 'Este pedido ya cambió. Actualizá el Historial y fijate cómo quedó.' };
  if (!MEDIOS.includes(medio) || !pagos.length || pagos.some((p) => p.medio === 'Mixto' || !MEDIOS.includes(p.medio) || p.pesos < 0)) return { error: 'Medio de pago inválido' };
  if (Math.abs(pagos.reduce((s, p) => s + p.pesos, 0) - total) > 2) return { error: 'Los medios de pago no suman el total' };
  if (pagos.some((p) => (p.medio === 'USD' || p.medio === 'EUR') && !p.monto)) return { error: 'Falta la cotización' };

  const mpAntes = pesosMP(antes), mpAhora = pesosMP(pagos);
  // ya facturado: la factura salió por otro monto (o por un cobro de MP que ya no va) y hay que resolverla primero
  let fac: { numero?: string } | null = null; try { fac = f[19] ? JSON.parse(String(f[19])) : null; } catch {}
  if (fac && (Math.abs(total - totalAntes) > 1 || Math.abs(mpAhora - mpAntes) > 1))
    return { error: `Ya tiene la factura ${fac.numero ?? ''} por ${plata(totalAntes)}: no se puede cambiar el pago. Avisale a Juampi.` };

  // Pago de Mercado Pago ya encontrado (col Q): si sigue habiendo una parte con MP es ese mismo; si no, se suelta.
  let mp = String(f[16] ?? ''), suelto = '';
  if (mp && !mpAhora) { suelto = mp.match(/MP \d+/)?.[0] ?? ''; mp = ''; }
  else if (mp) {
    const cobro = n(mp.match(/cobró \$(\d+)/)?.[1]) || mpAntes;
    mp = mp.replace(/ \(cobró .*\)$/, '') + (Math.abs(cobro - mpAhora) > 1 ? ` (cobró $${cobro})` : '');
  }
  const hora = new Date(ahora - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const renglon = `${hora} · ${describir(String(f[5]), antes, totalAntes)} → ${describir(medio, pagos, total)} · ${cajera}${suelto ? ` · tenía ${suelto}` : ''}`;
  const cambio = [String(f[23] ?? ''), renglon].filter(Boolean).join('\n');
  // La caja de efectivo solo se mueve si cambió lo que entró en billetes
  const enCaja = (p: Parte[]) => p.filter((x) => EN_CAJA.has(x.medio) && (x.medio === 'Efectivo' ? x.pesos : x.monto));
  const clave = (p: Parte[]) => JSON.stringify(enCaja(p).map((x) => [x.medio, x.medio === 'Efectivo' ? x.pesos : x.monto]).sort());
  const mueve = clave(antes) !== clave(pagos);
  return { medio, pagos, total, mp, cambio, celdas: { FaK: [medio, n(b.sub), n(b.dTransf), n(b.conDesc), Number(b.d) || 0, total], Q: mp, R: JSON.stringify(pagos), X: cambio },
    sale: mueve ? enCaja(antes) : [], entra: mueve ? enCaja(pagos) : [] };
}
