import { leer, agregar, reemplazar, aPersona, dePersona, aPedido, dePedido, saldo, periodoDe, motivoDeRechazo, inicios, mas, hoyAR, ahoraAR, ACTIVOS, BLOQUEADOS, type Persona } from '@/lib/vacaciones';
import { avisarTelegram } from '@/lib/telegram';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// API de la app de vacaciones (mateando-vacaciones.vercel.app, rewrite a esta ruta). Reglas y planilla: lib/vacaciones.ts.
// Cada persona entra con su PIN (header x-pin, pestaña "Vacaciones Equipo"); la fila con Admin = SI aprueba y administra.
//   GET                                   → { yo, saldos, inicios, pedidos, equipo, bloqueados }
//   POST {accion:'pedir', desde, dias}     → carga un pedido Pendiente (valida todas las reglas)
//   POST {accion:'cancelar', id}           → el dueño cancela uno suyo que todavía no empezó; el admin, cualquiera
//   POST {accion:'resolver', id, estado, nota}   (admin) Aprobado | Rechazado
//   POST {accion:'persona', original?, nombre, equipo, ingreso, pin, libre, diasMano, activo}   (admin) alta o cambio
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,x-pin' };
const ok = (d: unknown, status = 200) => Response.json(d, { status, headers: { ...CORS, 'cache-control': 'no-store' } });
const txt = (x: unknown, max = 200) => String(x ?? '').trim().slice(0, max);
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function cargar(req: Request) {
  const equipo = (await leer('equipo')).map(aPersona);
  const pin = txt(req.headers.get('x-pin'), 20);
  const yo = pin ? equipo.find((p) => p.nombre && p.activo && p.pin === pin) ?? null : null;
  return { equipo, yo };
}

async function estado(yo: Persona, equipo: Persona[]) {
  const hoy = hoyAR();
  const todos = (await leer('pedidos')).filter((f) => f[0]).map(aPedido);
  const activos = equipo.filter((p) => p.nombre && p.activo && !p.admin);
  // Períodos a mostrar: el que se está tomando ahora y el siguiente.
  const periodos = [periodoDe(hoy), periodoDe(hoy) + 1];
  const saldosDe = (p: Persona) => periodos.map((per) => saldo(p, per, todos));
  const visibles = todos.filter((x) => x.estado !== 'Cancelado' && (yo.admin || x.estado !== 'Rechazado' || x.nombre === yo.nombre) && (yo.admin || x.hasta >= mas(hoy, -60) || x.nombre === yo.nombre))
    .map((x) => (yo.admin || x.nombre === yo.nombre ? x : { ...x, nota: '', resolvio: '', resuelto: '', cargado: '' }))
    .sort((a, b) => a.desde.localeCompare(b.desde));
  return {
    yo: { nombre: yo.nombre, equipo: yo.equipo, admin: yo.admin, libre: yo.libre },
    hoy,
    bloqueados: BLOQUEADOS,
    saldos: yo.admin ? [] : saldosDe(yo),
    inicios: yo.admin ? [] : inicios(yo, todos, hoy),
    pedidos: visibles,
    equipo: activos.map((p) => (yo.admin
      ? { nombre: p.nombre, equipo: p.equipo, libre: p.libre, ingreso: p.ingreso, pin: p.pin, diasMano: p.diasMano, saldos: saldosDe(p) }
      : { nombre: p.nombre, equipo: p.equipo, libre: p.libre })),
  };
}

export async function OPTIONS() { return new Response(null, { headers: CORS }); }

export async function GET(req: Request) {
  try {
    const { equipo, yo } = await cargar(req);
    if (!yo) return ok({ error: 'PIN incorrecto' }, 401);
    return ok(await estado(yo, equipo));
  } catch (e) {
    return ok({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

export async function POST(req: Request) {
  try {
    const { equipo, yo } = await cargar(req);
    if (!yo) return ok({ error: 'PIN incorrecto' }, 401);
    const b = await req.json();
    const filas = await leer('pedidos');
    const pedidos = filas.filter((f) => f[0]).map(aPedido);
    const buscar = (id: unknown) => {
      const i = filas.findIndex((f) => f[0] && f[0] === txt(id, 40));
      if (i < 0) throw new Error('No existe ese pedido');
      return { i, p: aPedido(filas[i]) };
    };

    if (b.accion === 'pedir') {
      if (yo.admin) return ok({ error: 'El usuario de Mateando aprueba; cada uno carga lo suyo con su PIN' }, 400);
      const desde = txt(b.desde, 10), dias = Number(b.dias);
      const motivo = motivoDeRechazo(yo, desde, dias, pedidos);
      if (motivo) return ok({ error: motivo }, 400);
      const hasta = mas(desde, dias - 1);
      await agregar('pedidos', dePedido({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, cargado: ahoraAR(), nombre: yo.nombre, equipo: yo.equipo, desde, hasta, dias, estado: 'Pendiente', resolvio: '', resuelto: '', nota: '' }));
      await avisarTelegram(`🌴 ${yo.nombre} pidió vacaciones: del ${fecha(desde)} al ${fecha(hasta)} (${dias} días). Para aprobar: mateando-vacaciones.vercel.app`);
    } else if (b.accion === 'cancelar') {
      const { i, p } = buscar(b.id);
      if (!yo.admin && p.nombre !== yo.nombre) return ok({ error: 'Ese pedido es de otra persona' }, 403);
      if (!ACTIVOS.includes(p.estado)) return ok({ error: 'Ese pedido ya no está activo' }, 400);
      if (!yo.admin && p.desde <= hoyAR()) return ok({ error: 'Esas vacaciones ya empezaron: hablalo con Mateando' }, 400);
      await reemplazar('pedidos', i, dePedido({ ...p, estado: 'Cancelado', resolvio: yo.nombre, resuelto: ahoraAR() }));
      if (!yo.admin) await avisarTelegram(`🌴 ${yo.nombre} canceló sus vacaciones del ${fecha(p.desde)} al ${fecha(p.hasta)} (estaban: ${p.estado.toLowerCase()}).`);
    } else if (b.accion === 'resolver') {
      if (!yo.admin) return ok({ error: 'Solo Mateando aprueba' }, 403);
      const { i, p } = buscar(b.id);
      const nuevo = txt(b.estado, 20);
      if (!['Aprobado', 'Rechazado'].includes(nuevo)) return ok({ error: 'Estado inválido' }, 400);
      if (p.estado !== 'Pendiente') return ok({ error: `Ese pedido ya está ${p.estado.toLowerCase()}` }, 400);
      await reemplazar('pedidos', i, dePedido({ ...p, estado: nuevo, resolvio: yo.nombre, resuelto: ahoraAR(), nota: txt(b.nota, 300) }));
    } else if (b.accion === 'persona') {
      if (!yo.admin) return ok({ error: 'Solo Mateando administra el equipo' }, 403);
      const nombre = txt(b.nombre, 40), original = txt(b.original, 40), pin = txt(b.pin, 8), ingreso = txt(b.ingreso, 10);
      if (!nombre || !txt(b.equipo, 60)) return ok({ error: 'Falta el nombre o el equipo' }, 400);
      if (!/^\d{4,8}$/.test(pin)) return ok({ error: 'El PIN son 4 a 8 números' }, 400);
      if (ingreso && !/^\d{4}-\d{2}-\d{2}$/.test(ingreso)) return ok({ error: 'Fecha de ingreso inválida' }, 400);
      const i = equipo.findIndex((p) => p.nombre.toLowerCase() === (original || nombre).toLowerCase());
      if (original && i < 0) return ok({ error: 'No existe esa persona' }, 400);
      if (!original && i >= 0) return ok({ error: 'Ya hay alguien con ese nombre' }, 400);
      if (equipo.some((p, j) => j !== i && p.pin === pin)) return ok({ error: 'Ese PIN ya lo usa otra persona' }, 400);
      if (original && nombre.toLowerCase() !== original.toLowerCase()) return ok({ error: 'El nombre no se cambia (los pedidos quedan a ese nombre): dala de baja y creala de nuevo' }, 400);
      const dm = b.diasMano === '' || b.diasMano == null ? null : Math.max(0, Math.round(Number(b.diasMano) || 0));
      const p: Persona = { nombre: i >= 0 ? equipo[i].nombre : nombre, equipo: txt(b.equipo, 60), ingreso, pin, admin: i >= 0 ? equipo[i].admin : false, libre: !!b.libre, diasMano: dm, activo: b.activo !== false };
      if (i >= 0) await reemplazar('equipo', i, dePersona(p)); else await agregar('equipo', dePersona(p));
    } else return ok({ error: 'Acción desconocida' }, 400);

    const fresco = await cargar(req);
    return ok(await estado(fresco.yo ?? yo, fresco.equipo));
  } catch (e) {
    return ok({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
