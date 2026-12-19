import Anthropic from '@anthropic-ai/sdk';
import { google } from 'googleapis';
import { getAuth } from '@/lib/sheets';

// Asistente del equipo (app aparte mateando-asistente.vercel.app, rewrite de /api/asistente a esta ruta). 19-dic-2026.
// Los chicos preguntan en castellano ("¿la 211529 la despaché?", "¿anda el tildador?") y Claude contesta leyendo las mismas
// fuentes que usa Juampi. Cada persona entra con su PIN (env ASISTENTE_PINES = {"123456":"Alejo",...}).
//   POST {pin}                          → {nombre}                    (entrar)
//   POST {pin, mensajes:[{role,content}]} → {texto, acciones:[...]}   (preguntar; Claude usa las herramientas de abajo)
//   POST {pin, confirmar:{tipo:'marcar_enviado', venta}} → {ok, texto} (el botón que confirma una acción propuesta)
// Regla: Claude NUNCA ejecuta una acción; solo la propone y la persona la confirma con un botón. Lo que mueve plata no está.
// Cada pregunta y cada acción quedan en la pestaña `asistente` de la planilla de Empretienda (fecha, quién, qué).

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

const MODELO = 'claude-opus-5-5';
const DESPACHO = 'http://201.32.131.251';   // app de despacho (servidor DonWeb), la misma que ve mateando-despacho.vercel.app
const PLANILLA = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const TAB = 'asistente';

const SISTEMA = `Sos el asistente interno de Mateando (mates, termos y sets; tienda online en Empretienda, Mercado Libre, local).
Te escribe alguien del equipo desde el depósito o la oficina. Contestá en castellano rioplatense, corto y directo, como un
compañero que sabe: primero la respuesta ("Sí, la despachaste ayer 17:08"), después el detalle justo. Sin tecnicismos, sin
nombres de archivos ni de sistemas internos. Nunca inventes: si las herramientas no traen el dato, decí que no lo tenés.

CÓMO LEER UNA VENTA (herramienta buscar_venta)
- etiqueta = null: nadie le imprimió etiqueta en la app de despacho.
- etiqueta con datos y enviado_en_la_app = null: se imprimió la etiqueta pero NADIE tocó "Enviado".
- enviado_en_la_app: cuándo y quién tocó "Enviado" (si dice "Andreani (auto)", lo marcó el sistema porque Andreani ya escaneó la caja).
- paso_a_empretienda.estado: "ok" = ya figura enviada en la tienda y el cliente recibió el aviso. "pendiente" = está en la
  cola, pasa sola (normal: de 5 minutos a 1 hora). "error…" = falló, hay que avisarle a Juampi. "no aplica (…)" = esa venta
  no se pasa a propósito (compra OCA, retiro en el local, o ya estaba archivada/enviada a mano): es normal, no es un problema.
- sigue_como_pagada_sin_enviar_en_empretienda: si es true y el estado es "ok", fijate hace cuántos minutos se leyó la tienda;
  si la lectura es anterior al pase, todavía no se refrescó y está bien.
- andreani.eventos: si lo único que hay es "ENVIO INGRESADO AL SISTEMA", Andreani todavía NO retiró la caja (solo existe la
  etiqueta). Cualquier evento posterior significa que ya la tienen ellos.
- Si la venta no aparece: no está entre las pagadas sin enviar de los últimos 30 días y nunca tuvo etiqueta. Puede estar sin
  pagar, archivada o enviada a mano en Empretienda. Decilo así, sin adivinar cuál.

CÓMO LEER EL ESTADO DEL SISTEMA (herramienta estado_del_sistema)
- Cada parte trae hace cuántos minutos anduvo por última vez y hasta cuánto es normal. Si está dentro de lo normal, decí que
  anda. Si se pasó, decí cuál está frenada, hace cuánto, y que le avisen a Juampi.
- El tildador marca como pagadas las ventas por transferencia cuando verifica el comprobante. "Mismas pendientes" en su
  registro es normal: quiere decir que revisó y no había nada nuevo para tildar.

ACCIONES
- Marcar una venta como Enviado: solo si la persona te lo pide Y te confirma que el paquete ya salió o está embalado para
  salir, la venta tiene etiqueta y todavía no está marcada. Usá proponer_marcar_enviado: a la persona le aparece un botón
  para confirmar; vos no marcás nada. Si no tiene etiqueta, decile que primero la imprima en la app de despacho.
- No podés hacer nada más que eso por ahora. Si te piden otra cosa (devolver plata, cambiar precios, dar de baja una
  publicación, tildar un pago), decí que todavía no lo tenés habilitado y que se lo pidan a Juampi.`;

const HERRAMIENTAS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'buscar_venta',
    description:
      'Busca una venta de la tienda online en la app de despacho, por número de venta (ej. 211529) o por nombre o apellido del cliente. Devuelve si tiene etiqueta, si se marcó Enviado (cuándo y quién), si pasó a Empretienda, el link de seguimiento y, si salió por Andreani, los últimos movimientos del correo. Usala siempre que pregunten por un pedido, un despacho o un cliente.',
    input_schema: {
      type: 'object',
      properties: { q: { type: 'string', description: 'Número de venta sin # o parte del nombre del cliente (mínimo 3 letras)' } },
      required: ['q'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'estado_del_sistema',
    description:
      'Dice si están andando las partes automáticas: la lectura de ventas de Empretienda, el tildador de comprobantes de transferencia, el paso de "Enviado" a Empretienda, y qué cajas de Andreani marcadas Enviado todavía no fueron retiradas. Usala cuando pregunten si algo anda, si el tildador funciona, o por qué una venta no aparece o no se tildó.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'proponer_marcar_enviado',
    description:
      'Le muestra a la persona un botón para marcar una venta como Enviado en la app de despacho (eso después avisa al cliente por Empretienda). NO la marca: solo propone. Usala únicamente si la persona lo pidió, confirmó que el paquete salió, y buscar_venta mostró que tiene etiqueta y no está marcada.',
    input_schema: {
      type: 'object',
      properties: { venta: { type: 'string', description: 'Número de venta, solo dígitos' } },
      required: ['venta'],
      additionalProperties: false,
    },
    strict: true,
  },
];

type Accion = { tipo: 'marcar_enviado'; venta: string; texto: string };

function quienEs(pin: unknown): string | null {
  try {
    const pines = JSON.parse(process.env.ASISTENTE_PINES || '{}') as Record<string, string>;
    const p = String(pin ?? '').trim();
    return p.length >= 4 && Object.prototype.hasOwnProperty.call(pines, p) ? pines[p] : null;
  } catch {
    return null;
  }
}

async function despacho(ruta: string, init?: RequestInit) {
  const r = await fetch(`${DESPACHO}${ruta}`, { ...init, cache: 'no-store', signal: AbortSignal.timeout(25000) });
  return { status: r.status, texto: await r.text() };
}

async function tildadorPlanilla() {
  try {
    const r = await google.sheets({ version: 'v4', auth: getAuth() }).spreadsheets.values.get({
      spreadsheetId: PLANILLA, range: "'tildador_estado'!A1:B10", valueRenderOption: 'UNFORMATTED_VALUE',
    });
    return Object.fromEntries((r.data.values ?? []).map(([k, x]) => [String(k), x ?? '']));
  } catch {
    return null;
  }
}

async function anotar(quien: string, pregunta: string, respuesta: string, accion = '') {
  try {
    const s = google.sheets({ version: 'v4', auth: getAuth() });
    const fila = [[new Date().toISOString(), quien, pregunta.slice(0, 500), respuesta.slice(0, 1500), accion]];
    const agregar = () => s.spreadsheets.values.append({ spreadsheetId: PLANILLA, range: `'${TAB}'!A:E`, valueInputOption: 'RAW', requestBody: { values: fila } });
    try {
      await agregar();
    } catch {
      await s.spreadsheets.batchUpdate({ spreadsheetId: PLANILLA, requestBody: { requests: [{ addSheet: { properties: { title: TAB } } }] } });
      await s.spreadsheets.values.update({ spreadsheetId: PLANILLA, range: `'${TAB}'!A1`, valueInputOption: 'RAW', requestBody: { values: [['fecha', 'quien', 'pregunta', 'respuesta', 'accion']] } });
      await agregar();
    }
  } catch {
    // el registro no puede frenar la respuesta
  }
}

async function usar(nombre: string, entrada: unknown, acciones: Accion[]): Promise<{ contenido: string; error?: boolean }> {
  const e = (entrada ?? {}) as Record<string, unknown>;
  try {
    if (nombre === 'buscar_venta') {
      const q = String(e.q ?? '').trim();
      if (q.length < 3) return { contenido: 'Hace falta el número de venta o al menos 3 letras del nombre.', error: true };
      const r = await despacho(`/estado?q=${encodeURIComponent(q)}`);
      return { contenido: r.texto.slice(0, 20000), error: r.status !== 200 };
    }
    if (nombre === 'estado_del_sistema') {
      const [r, t] = await Promise.all([despacho('/salud'), tildadorPlanilla()]);
      return { contenido: JSON.stringify({ servidor: r.status === 200 ? JSON.parse(r.texto) : `no respondió (${r.status})`, tildador_segun_planilla: t }).slice(0, 20000) };
    }
    if (nombre === 'proponer_marcar_enviado') {
      const venta = String(e.venta ?? '').replace(/\D/g, '');
      if (!venta) return { contenido: 'Falta el número de venta.', error: true };
      if (!acciones.some((a) => a.venta === venta)) acciones.push({ tipo: 'marcar_enviado', venta, texto: `Marcar #${venta} como Enviado` });
      return { contenido: `Se le mostró a la persona el botón "Marcar #${venta} como Enviado". Todavía NO está marcada: decile que toque el botón para confirmar.` };
    }
    return { contenido: `Herramienta desconocida: ${nombre}`, error: true };
  } catch (err) {
    return { contenido: `No se pudo consultar: ${err instanceof Error ? err.message : String(err)}`, error: true };
  }
}

async function confirmar(quien: string, c: { tipo?: string; venta?: string }) {
  if (c.tipo !== 'marcar_enviado') return Response.json({ error: 'Acción no habilitada' }, { status: 400 });
  const venta = String(c.venta ?? '').replace(/\D/g, '');
  if (!venta) return Response.json({ error: 'Falta la venta' }, { status: 400 });
  const antes = await despacho(`/estado?q=${venta}`);
  const v = antes.status === 200 ? (JSON.parse(antes.texto).ventas ?? []).find((x: { venta: string }) => x.venta === venta) : null;
  if (!v?.etiqueta) return Response.json({ ok: false, texto: `La #${venta} no tiene etiqueta en la app de despacho: primero hay que imprimirla.` });
  if (v.enviado_en_la_app) return Response.json({ ok: true, texto: `La #${venta} ya estaba marcada Enviado (${v.enviado_en_la_app.cuando}, ${v.enviado_en_la_app.por || 'sin nombre'}).` });
  const cuerpo = new URLSearchParams({ p: venta, quien: `${quien} (asistente)` });
  const r = await despacho('/enviado', { method: 'POST', headers: { 'X-Boton': '1', 'content-type': 'application/x-www-form-urlencoded' }, body: cuerpo });
  const ok = r.status === 200;
  const texto = ok ? `Listo: la #${venta} quedó marcada Enviado. En un rato pasa sola a Empretienda y le avisa al cliente.` : `No se pudo marcar la #${venta}: ${r.texto.slice(0, 200)}`;
  await anotar(quien, `[botón] marcar enviado #${venta}`, texto, ok ? `marcar_enviado ${venta}` : 'falló');
  return Response.json({ ok, texto });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { pin?: string; mensajes?: { role: string; content: string }[]; confirmar?: { tipo?: string; venta?: string } };
  const quien = quienEs(b.pin);
  if (!quien) return Response.json({ error: 'PIN incorrecto' }, { status: 401 });
  if (b.confirmar) return confirmar(quien, b.confirmar);
  if (!b.mensajes) return Response.json({ nombre: quien });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'Falta ANTHROPIC_API_KEY' }, { status: 500 });

  const historial = b.mensajes
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-16)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 4000) }));
  while (historial.length && historial[0].role !== 'user') historial.shift();
  if (!historial.length || historial[historial.length - 1].role !== 'user') return Response.json({ error: 'Falta la pregunta' }, { status: 400 });
  const pregunta = historial[historial.length - 1].content;

  const ahora = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'full', timeStyle: 'short' });
  const mensajes: Anthropic.Beta.BetaMessageParam[] = [...historial];
  const acciones: Accion[] = [];
  const client = new Anthropic();

  try {
    let texto = '';
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      const msg = await client.beta.messages
        .stream({
          model: MODELO,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'low' },
          system: [
            { type: 'text', text: SISTEMA, cache_control: { type: 'ephemeral' } },
            { type: 'text', text: `Te escribe ${quien}. Ahora es ${ahora} (hora de Argentina).` },
          ],
          tools: HERRAMIENTAS,
          messages: mensajes,
        })
        .finalMessage();
      if (msg.stop_reason === 'refusal') throw new Error('Claude no pudo procesar este pedido.');
      texto = msg.content.filter((x): x is Anthropic.Beta.BetaTextBlock => x.type === 'text').map((x) => x.text).join('').trim() || texto;
      const usos = msg.content.filter((x): x is Anthropic.Beta.BetaToolUseBlock => x.type === 'tool_use');
      if (msg.stop_reason !== 'tool_use' || !usos.length) break;
      mensajes.push({ role: 'assistant', content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });
      const resultados = await Promise.all(
        usos.map(async (u): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
          const r = await usar(u.name, u.input, acciones);
          return { type: 'tool_result', tool_use_id: u.id, content: r.contenido, is_error: r.error || undefined };
        }),
      );
      mensajes.push({ role: 'user', content: resultados });
    }
    if (!texto) texto = 'No pude armar una respuesta. Probá preguntarlo de nuevo.';
    await anotar(quien, pregunta, texto, acciones.map((a) => `propuso ${a.tipo} ${a.venta}`).join(', '));
    return Response.json({ texto, acciones });
  } catch (e: unknown) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: 'Claude está saturado, probá en un minuto' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: 'El asistente no está disponible en este momento. Avisale a Juampi', detalle: `Claude ${e.status}: ${e.message}` }, { status: 502 });
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
