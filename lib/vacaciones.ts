import { randomInt } from 'crypto';
import { google } from 'googleapis';
import { getAuth } from './sheets';

// Vacaciones del equipo (app aparte mateando-vacaciones.vercel.app → /api/vacaciones). Juampi, 22-dic-2026.
// Cada empleado pide sus fechas con su PIN y Mateando (admin) aprueba o rechaza. Reglas:
//  - Días según la ley (LCT art. 150) por antigüedad al 31-dic del período: 14 / 21 / 28 / 35 corridos;
//    con menos de 6 meses, 1 día cada 20 trabajados (art. 153). La columna "Días a mano" pisa el cálculo.
//  - Empiezan un lunes, o el día hábil siguiente si ese lunes es feriado (art. 151).
//  - Se toman de a semanas enteras (7, 14, 21…) o todo el saldo junto.
//  - Meses bloqueados de Mateando: mayo y junio (Hot Sale, Día del Padre), septiembre (preparación Q4),
//    octubre (Cyber Monday, Día de la Madre), noviembre y diciembre.
//    También las 2 semanas antes de cada tramo: 17 al 30 de abril y 18 al 31 de agosto.
//  - Dos personas del mismo equipo no pueden estar de vacaciones a la vez (cuenta lo pendiente y lo aprobado).
//  - Quien tiene "Libre" = SI (Tote) no tiene meses bloqueados ni choca con nadie.
// Los datos viven en dos pestañas de la planilla de Empretienda: "Vacaciones Equipo" y "Vacaciones Pedidos".

export const ID = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const HOJAS = {
  equipo: { t: 'Vacaciones Equipo', cols: ['Nombre', 'Equipo', 'Ingreso (AAAA-MM-DD)', 'PIN', 'Admin (SI)', 'Libre (SI)', 'Días a mano', 'Activo (NO = baja)'] },
  pedidos: { t: 'Vacaciones Pedidos', cols: ['Id', 'Cargado', 'Nombre', 'Equipo', 'Desde', 'Hasta', 'Días', 'Estado', 'Resolvió', 'Resuelto', 'Nota'] },
} as const;
type Hoja = keyof typeof HOJAS;
const col = (i: number) => String.fromCharCode(65 + i);
const sheets = () => google.sheets({ version: 'v4', auth: getAuth() });

// Equipo inicial (lista de Juampi, 22-dic-2026). Los PIN se sortean al crear la pestaña y quedan solo en la planilla.
const INICIAL: [string, string, boolean][] = [
  ['Wachin', 'Depósito', false], ['Alejo', 'Depósito', false], ['Ángel', 'Depósito', false],
  ['Tote', 'Tote', true],
  ['Valen', 'Local Palermo', false], ['Mati', 'Local Palermo', false], ['Magui', 'Local Palermo', false],
  ['Debora', 'Láser Ecommerce', false], ['Lara', 'Láser Ecommerce', false],
];
function semilla(): string[][] {
  const usados = new Set<string>();
  const pin = (largo: number) => { for (;;) { const p = String(randomInt(10 ** (largo - 1), 10 ** largo)); if (!usados.has(p)) { usados.add(p); return p; } } };
  return [['Mateando', 'Administración', '', pin(6), 'SI', '', '', ''], ...INICIAL.map(([n, e, libre]) => [n, e, '', pin(4), '', libre ? 'SI' : '', '', ''])];
}

export async function leer(h: Hoja): Promise<string[][]> {
  const { t, cols } = HOJAS[h];
  const s = sheets();
  const r = await s.spreadsheets.values.get({ spreadsheetId: ID, range: `'${t}'!A2:${col(cols.length - 1)}`, valueRenderOption: 'UNFORMATTED_VALUE' }).catch(() => null);
  if (r) return (r.data.values ?? []).map((f) => f.map((x) => (x == null ? '' : String(x))));
  await s.spreadsheets.batchUpdate({ spreadsheetId: ID, requestBody: { requests: [{ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }] } });
  const filas = h === 'equipo' ? semilla() : [];
  // RAW: los PIN y las fechas quedan como texto (un PIN "0412" no pierde el cero).
  await s.spreadsheets.values.update({ spreadsheetId: ID, range: `'${t}'!A1`, valueInputOption: 'RAW', requestBody: { values: [[...cols], ...filas] } });
  return filas;
}
export async function agregar(h: Hoja, fila: (string | number)[]) {
  await sheets().spreadsheets.values.append({ spreadsheetId: ID, range: `'${HOJAS[h].t}'!A1`, valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS', requestBody: { values: [fila] } });
}
// i = índice en el array de leer() (fila i+2 de la hoja)
export async function reemplazar(h: Hoja, i: number, fila: (string | number)[]) {
  await sheets().spreadsheets.values.update({ spreadsheetId: ID, range: `'${HOJAS[h].t}'!A${i + 2}`, valueInputOption: 'RAW', requestBody: { values: [fila] } });
}

export type Persona = { nombre: string; equipo: string; ingreso: string; pin: string; admin: boolean; libre: boolean; diasMano: number | null; activo: boolean };
export type Pedido = { id: string; cargado: string; nombre: string; equipo: string; desde: string; hasta: string; dias: number; estado: string; resolvio: string; resuelto: string; nota: string };
export const aPersona = (f: string[]): Persona => ({
  nombre: (f[0] ?? '').trim(), equipo: (f[1] ?? '').trim(), ingreso: /^\d{4}-\d{2}-\d{2}$/.test(f[2] ?? '') ? f[2] : '', pin: (f[3] ?? '').trim(),
  admin: f[4] === 'SI', libre: f[5] === 'SI', diasMano: f[6] !== undefined && f[6] !== '' && Number(f[6]) >= 0 ? Math.round(Number(f[6])) : null, activo: f[7] !== 'NO',
});
export const dePersona = (p: Persona): (string | number)[] => [p.nombre, p.equipo, p.ingreso, p.pin, p.admin ? 'SI' : '', p.libre ? 'SI' : '', p.diasMano ?? '', p.activo ? '' : 'NO'];
export const aPedido = (f: string[]): Pedido => ({
  id: f[0] ?? '', cargado: f[1] ?? '', nombre: f[2] ?? '', equipo: f[3] ?? '', desde: f[4] ?? '', hasta: f[5] ?? '', dias: Number(f[6]) || 0,
  estado: f[7] ?? '', resolvio: f[8] ?? '', resuelto: f[9] ?? '', nota: f[10] ?? '',
});
export const dePedido = (p: Pedido): (string | number)[] => [p.id, p.cargado, p.nombre, p.equipo, p.desde, p.hasta, p.dias, p.estado, p.resolvio, p.resuelto, p.nota];

// ───────── Reglas (sin planilla: solo fechas) ─────────

export const BLOQUEADOS: Record<number, string> = {
  5: 'mayo está bloqueado (Hot Sale)', 6: 'junio está bloqueado (Día del Padre)', 9: 'septiembre está bloqueado (preparación Q4)',
  10: 'octubre está bloqueado (Cyber Monday y Día de la Madre)', 11: 'noviembre está bloqueado (fecha clave)', 12: 'diciembre está bloqueado (fiestas)',
};
export const ANTES = 14; // días bloqueados antes de cada tramo de meses bloqueados
const MES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Feriados nacionales 2027 (para "si el lunes es feriado, arranca el día hábil siguiente"). Agregar los de 2028 cuando salgan.
export const FERIADOS = new Set([
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-24', '2027-03-26', '2027-04-02', '2027-05-01', '2027-05-25', '2027-06-21',
  '2027-07-09', '2027-08-16', '2027-10-11', '2027-11-22', '2027-12-08', '2027-12-25',
]);

const f = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const mas = (iso: string, dias: number) => new Date(f(iso).getTime() + dias * 864e5).toISOString().slice(0, 10);
const dow = (iso: string) => f(iso).getUTCDay(); // 0 = domingo, 1 = lunes
export const ahoraAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
export const hoyAR = () => ahoraAR().slice(0, 10);
export const ACTIVOS = ['Pendiente', 'Aprobado'];

// El día en que arranca la semana de ese lunes: el lunes, o el primer día hábil siguiente si es feriado.
export function inicioDeSemana(lunes: string): string {
  let d = lunes;
  while (FERIADOS.has(d) || dow(d) === 0 || dow(d) === 6) d = mas(d, 1);
  return d;
}
export const lunesDe = (iso: string) => mas(iso, -((dow(iso) + 6) % 7));

// Las vacaciones del período P (antigüedad al 31-dic-P) se toman de octubre de P a septiembre de P+1.
export const periodoDe = (desde: string) => Number(desde.slice(0, 4)) - (Number(desde.slice(5, 7)) < 10 ? 1 : 0);

// Días que corresponden por ley en ese período. sinIngreso = no hay fecha cargada y se asume el mínimo de 14.
export function diasQueCorresponden(p: Persona, periodo: number): { dias: number; detalle: string } {
  if (p.diasMano != null) return { dias: p.diasMano, detalle: 'cargados a mano por Mateando' };
  if (!p.ingreso) return { dias: 14, detalle: 'falta cargar tu fecha de ingreso: se toman 14' };
  const fin = `${periodo}-12-31`;
  if (p.ingreso > fin) return { dias: 0, detalle: `entraste después del 31-dic-${periodo}` };
  const anios = (f(fin).getTime() - f(p.ingreso).getTime()) / 864e5 / 365.25;
  if (anios > 20) return { dias: 35, detalle: 'más de 20 años de antigüedad' };
  if (anios > 10) return { dias: 28, detalle: 'más de 10 años de antigüedad' };
  if (anios > 5) return { dias: 21, detalle: 'más de 5 años de antigüedad' };
  // Menos de 6 meses al 31-dic (y entró ese mismo año): 1 día cada 20 trabajados (se cuentan lunes a viernes).
  if (mas(p.ingreso, 182) > fin) {
    let habiles = 0;
    for (let d = p.ingreso; d <= fin; d = mas(d, 1)) if (dow(d) >= 1 && dow(d) <= 5 && !FERIADOS.has(d)) habiles++;
    return { dias: Math.floor(habiles / 20), detalle: `menos de 6 meses al 31-dic-${periodo}: 1 día cada 20 trabajados` };
  }
  return { dias: 14, detalle: 'hasta 5 años de antigüedad' };
}

export function saldo(p: Persona, periodo: number, pedidos: Pedido[], sinContar = '') {
  const c = diasQueCorresponden(p, periodo);
  const usados = pedidos.filter((x) => x.id !== sinContar && x.nombre === p.nombre && ACTIVOS.includes(x.estado) && periodoDe(x.desde) === periodo).reduce((s, x) => s + x.dias, 0);
  return { periodo, corresponden: c.dias, detalle: c.detalle, usados, quedan: Math.max(0, c.dias - usados) };
}

// null = se puede; si no, el motivo en castellano.
export function motivoDeRechazo(p: Persona, desde: string, dias: number, pedidos: Pedido[], hoy = hoyAR()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || Number.isNaN(f(desde).getTime())) return 'Fecha inválida';
  if (desde <= hoy) return 'Esa fecha ya pasó';
  if (inicioDeSemana(lunesDe(desde)) !== desde) return 'Las vacaciones empiezan un lunes (o el día hábil siguiente si es feriado)';
  if (!Number.isInteger(dias) || dias < 1) return 'Cantidad de días inválida';
  const s = saldo(p, periodoDe(desde), pedidos);
  if (s.quedan === 0) return s.corresponden === 0 ? 'Todavía no generaste días para ese período' : 'Ya usaste todos tus días de ese período';
  if (dias > s.quedan) return `Te quedan ${s.quedan} días de ese período`;
  if (dias % 7 !== 0 && dias !== s.quedan) return 'Se toman de a semanas enteras o todo lo que te queda junto';
  const hasta = mas(desde, dias - 1);
  if (!p.libre) for (let d = desde; d <= hasta; d = mas(d, 1)) {
    const b = BLOQUEADOS[Number(d.slice(5, 7))];
    if (b) return b[0].toUpperCase() + b.slice(1);
    // Las 2 semanas antes de cada tramo bloqueado tampoco (Juampi, 22-dic-2026): 17 al 30 de abril y 18 al 31 de agosto.
    const m = Number(mas(d, ANTES).slice(5, 7));
    if (BLOQUEADOS[m]) return `Las 2 semanas antes de ${MES[m]} también están bloqueadas`;
  }
  for (const x of pedidos) {
    if (!ACTIVOS.includes(x.estado) || x.desde > hasta || x.hasta < desde) continue;
    if (x.nombre === p.nombre) return 'Se pisa con otro pedido tuyo';
    if (!p.libre && x.equipo === p.equipo) return `Se pisa con ${x.nombre} (${x.estado === 'Aprobado' ? 'aprobado' : 'pedido, esperando aprobación'})`;
  }
  return null;
}

// Las semanas que puede elegir una persona, desde la próxima hasta fin del año que viene, con las duraciones posibles.
export function inicios(p: Persona, pedidos: Pedido[], hoy = hoyAR()) {
  const fin = `${Number(hoy.slice(0, 4)) + 1}-12-31`;
  const out: { desde: string; opciones: { dias: number; hasta: string; vuelve: string; motivo: string | null }[] }[] = [];
  for (let lunes = mas(lunesDe(hoy), 7); lunes <= fin; lunes = mas(lunes, 7)) {
    const desde = inicioDeSemana(lunes);
    const q = saldo(p, periodoDe(desde), pedidos).quedan;
    const largos = new Set<number>();
    for (let d = 7; d <= q; d += 7) largos.add(d);
    if (q > 0) largos.add(q);
    if (!largos.size) largos.add(7);
    out.push({ desde, opciones: [...largos].sort((a, b) => a - b).map((dias) => ({ dias, hasta: mas(desde, dias - 1), vuelve: mas(desde, dias), motivo: motivoDeRechazo(p, desde, dias, pedidos, hoy) })) });
  }
  return out;
}
