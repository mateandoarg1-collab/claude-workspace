// Períodos del selector de /canales (hora Argentina): hoy, ayer, semana (últimos 7 días con hoy), mes en curso
// o un rango elegido en el calendario: "YYYY-MM-DD_YYYY-MM-DD" (desde_hasta, inclusive).
export type Rango = `${string}_${string}`;
export type Periodo = 'hoy' | 'ayer' | 'semana' | 'mes' | Rango;

const RANGO = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/;
export const esRango = (p: string): p is Rango => RANGO.test(p);

export function parsePeriodo(v: string | null): Periodo {
  if (v && esRango(v)) {
    const [, d, h] = v.match(RANGO)!;
    return d <= h ? (v as Rango) : (`${h}_${d}` as Rango);
  }
  return v === 'hoy' || v === 'ayer' || v === 'semana' ? v : 'mes';
}

// Día AR (YYYY-MM-DD) en que arranca el período.
export function desdeAR(p: Periodo, now = new Date()): string {
  if (esRango(p)) return p.slice(0, 10);
  const ar = new Date(now.getTime() - 3 * 3600 * 1000);
  if (p === 'ayer') ar.setUTCDate(ar.getUTCDate() - 1);
  if (p === 'semana') ar.setUTCDate(ar.getUTCDate() - 6);
  if (p === 'mes') ar.setUTCDate(1);
  return ar.toISOString().slice(0, 10);
}

// Último día AR (YYYY-MM-DD, inclusive) del período: ayer termina ayer; un rango, en su último día (o hoy); el resto, hoy.
export function hastaAR(p: Periodo, now = new Date()): string {
  const hoy = desdeAR('hoy', now);
  if (esRango(p)) return p.slice(11) < hoy ? p.slice(11) : hoy;
  return desdeAR(p === 'ayer' ? 'ayer' : 'hoy', now);
}

// Medianoche AR de ese día, como Date.
export const inicioAR = (dia: string) => new Date(`${dia}T00:00:00-03:00`);

// Día siguiente a `dia` (YYYY-MM-DD).
export const diaSiguiente = (dia: string) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

// Fin (exclusivo) del período como Date: medianoche del día siguiente a hastaAR si ya terminó; si no, ahora.
export function finAR(p: Periodo, now = new Date()): Date {
  const hasta = hastaAR(p, now);
  return hasta < desdeAR('hoy', now) ? inicioAR(diaSiguiente(hasta)) : now;
}
