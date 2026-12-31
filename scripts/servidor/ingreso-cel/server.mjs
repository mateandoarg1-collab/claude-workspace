// Ingreso a Empretienda desde el celular (31-dic-2026). Página con link secreto + PIN que abre en el servidor la ventana
// de login de Empretienda, en tamaño celular, y la muestra en el teléfono. Reemplaza a `loginempre` cuando no hay Mac.
// Caddy pone el HTTPS (443) y le pasa todo a este proceso, que solo escucha en 127.0.0.1:6090.
// Todo está apagado salvo mientras alguien inicia sesión: pantalla virtual :98 propia (nunca se ve la del tildador),
// x11vnc y websockify solo en 127.0.0.1. La clave la escribe Juampi: acá no se guarda ni se loguea nada de lo que tipea.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CFG = process.env.INGRESO_CFG || '/root/.ingreso-cel.json'; // { token, pin: { sal, hash } } — nunca en el repo
const PERFIL = process.env.EMPRETIENDA_PERFIL || '/root/tildar_profile';
const CANDADO = process.env.INGRESO_CANDADO || '/root/mateando/.navegador';
const TILDADOR = '/root/tildar_comprobantes';
const NOVNC = '/usr/share/novnc';
const PUERTO = Number(process.env.INGRESO_PUERTO || 6090);
const PANTALLA = Number(process.env.INGRESO_PANTALLA || 98);
const VNC = 5900 + PANTALLA, WS = 6000 + PANTALLA; // 5998 y 6098
const ANCHO = 500, ALTO = 800; // Chromium no baja de 500 de ancho
const ESPERA_CANDADO_S = 26 * 60; // una pasada del tildador se corta sola a los 25 min
const VENTANA_MS = 10 * 60_000; // tiempo para iniciar sesión desde que se abre la ventana
const SESION_MS = 60 * 60_000;

const cfg = () => JSON.parse(fs.readFileSync(CFG, 'utf8'));
const log = (...a) => console.log(new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }), ...a);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- PIN ----------
const sesiones = new Map(); // id de cookie → vence
// Los celulares que ya entraron una vez (cookie firmada) cuentan los intentos aparte: el botón está en el panel, que no
// tiene clave, y un desconocido probando PINes no tiene que poder dejar bloqueado a Juampi.
const intentos = { conocido: { fallos: 0, bloqueos: 0, hasta: 0 }, nuevo: { fallos: 0, bloqueos: 0, hasta: 0 } };
const firma = (id, pin) => createHmac('sha256', pin.hash).update(id).digest('hex');
function equipoConocido(req, pin) {
  const m = /(?:^|;\s*)equipo=([0-9a-f]{32})\.([0-9a-f]{64})/.exec(req.headers.cookie ?? '');
  return !!m && timingSafeEqual(Buffer.from(m[2]), Buffer.from(firma(m[1], pin)));
}

function probarPin(req, pin) {
  const guardado = cfg().pin;
  if (!guardado) return { error: 'Todavía no hay un PIN elegido. En la Mac: Terminal → pincelu.' };
  const quien = equipoConocido(req, guardado) ? 'conocido' : 'nuevo', i = intentos[quien];
  const espera = () => ({ error: `Demasiados intentos. Probá de nuevo en ${Math.ceil((i.hasta - Date.now()) / 60000)} min.` });
  if (Date.now() < i.hasta) return espera();
  const hash = scryptSync(String(pin ?? '').slice(0, 64), guardado.sal, 32);
  if (timingSafeEqual(hash, Buffer.from(guardado.hash, 'hex'))) {
    Object.assign(i, { fallos: 0, bloqueos: 0, hasta: 0 });
    const id = randomBytes(32).toString('hex'), equipo = randomBytes(16).toString('hex');
    sesiones.set(id, Date.now() + SESION_MS);
    log(`PIN correcto (equipo ${quien})`);
    return { id, equipo: `${equipo}.${firma(equipo, guardado)}` };
  }
  log(`PIN incorrecto (equipo ${quien})`);
  if (++i.fallos >= 5) {
    i.fallos = 0;
    i.hasta = Date.now() + 15 * 60_000 * 2 ** Math.min(i.bloqueos++, 6); // 15 min, 30, 60… hasta 16 h
    return espera();
  }
  return { error: `PIN incorrecto. ${i.fallos === 4 ? 'Te queda 1 intento' : `Te quedan ${5 - i.fallos} intentos`}.` };
}

function conSesion(req) {
  const id = /(?:^|;\s*)ingreso=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
  const vence = id && sesiones.get(id);
  if (!vence) return false;
  if (vence < Date.now()) { sesiones.delete(id); return false; }
  return true;
}

// ---------- ventana ----------
let fase = 'apagada', mensaje = '', hijos = {}, reloj = null, desde = 0;
const ACTIVA = ['esperando', 'lista', 'guardando'];

const matar = (h, senal = 'SIGTERM') => { if (h && h.exitCode === null && h.signalCode === null) try { process.kill(-h.pid, senal); } catch {} };
function lanzar(cmd, args, env = {}, salida = 'ignore') {
  const h = spawn(cmd, args, { detached: true, stdio: ['ignore', salida, salida], env: { ...process.env, ...env } });
  h.on('error', (e) => log(`No arrancó ${cmd}:`, e.message));
  return h;
}
function cortarVista() { matar(hijos.ws); matar(hijos.vnc); hijos.ws = hijos.vnc = null; }

async function apagar(nueva, texto = '') {
  clearTimeout(reloj);
  fase = nueva; mensaje = texto;
  cortarVista();
  const { login, xvfb } = hijos;
  hijos = {};
  matar(login); // el navegador guarda la sesión y cierra solo
  for (let i = 0; i < 40 && login && login.exitCode === null && login.signalCode === null; i++) await dormir(500);
  matar(login, 'SIGKILL');
  matar(xvfb);
  log(`Ventana cerrada: ${nueva}`);
}

const puertoAbierto = (p) => new Promise((ok) => {
  const s = net.connect(p, '127.0.0.1', () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false));
});
async function esperar(prueba, ms) { for (let t = 0; t < ms; t += 150) { if (await prueba()) return true; await dormir(150); } return false; }

async function prenderVista() {
  // Ctrl, Alt, Super y F1-F12 anulados y todos los botones = clic izquierdo: desde el celular solo se usa el formulario
  const nulas = ['Control_L', 'Control_R', 'Alt_L', 'Alt_R', 'Meta_L', 'Meta_R', 'Super_L', 'Super_R', 'Menu',
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)].map((k) => `${k}-NoSymbol`).join(',');
  hijos.vnc = lanzar('x11vnc', ['-display', `:${PANTALLA}`, '-localhost', '-rfbport', String(VNC), '-nopw', '-forever', '-shared', '-quiet',
    '-noxdamage', '-nosel', '-remap', nulas, '-buttonmap', '123-111']);
  hijos.ws = lanzar('websockify', [`127.0.0.1:${WS}`, `127.0.0.1:${VNC}`]);
  return (await esperar(() => puertoAbierto(VNC), 8000)) && (await esperar(() => puertoAbierto(WS), 8000));
}

async function abrir() {
  if (ACTIVA.includes(fase)) return;
  fase = 'esperando'; mensaje = ''; desde = Date.now();
  log('Abriendo la ventana de ingreso');
  try { fs.rmSync(`/tmp/.X${PANTALLA}-lock`, { force: true }); } catch {}
  hijos.xvfb = lanzar('Xvfb', [`:${PANTALLA}`, '-screen', '0', `${ANCHO}x${ALTO}x24`, '-nolisten', 'tcp']);
  if (!(await esperar(() => fs.existsSync(`/tmp/.X11-unix/X${PANTALLA}`), 8000))) return apagar('error', 'No se pudo prender la pantalla del servidor.');
  const login = hijos.login = lanzar('flock', ['-w', String(ESPERA_CANDADO_S), CANDADO, process.execPath, path.join(AQUI, 'login.mjs')],
    { DISPLAY: `:${PANTALLA}`, EMPRETIENDA_PERFIL: PERFIL, ANCHO, ALTO }, 'pipe');
  let resto = '';
  const linea = async (l) => {
    log('login:', l);
    if (hijos.login !== login) return;
    if (l === 'LISTA' && fase === 'esperando') {
      if (!(await prenderVista())) return apagar('error', 'No se pudo mostrar la ventana.');
      fase = 'lista'; desde = Date.now();
      reloj = setTimeout(() => apagar('vencio', 'Pasaron 10 minutos sin iniciar sesión y la ventana se cerró.'), VENTANA_MS);
    } else if (l === 'ADENTRO') {
      clearTimeout(reloj); cortarVista(); // desde acá no se muestra nada más: el panel no queda a la vista
      fase = 'guardando';
    } else if (l === 'OK') hijos.ok = true;
  };
  const leer = (d) => { const p = (resto + d).split('\n'); resto = p.pop(); p.map((x) => x.trim()).filter(Boolean).forEach(linea); };
  login.stdout.on('data', leer); login.stderr.on('data', leer);
  login.on('close', (codigo) => {
    if (hijos.login !== login) return;
    if (hijos.ok) apagar('ok');
    else apagar('error', codigo === 1 && fase === 'esperando' ? 'El tildador no soltó el navegador. Probá de nuevo en unos minutos.' : 'La ventana se cerró sin iniciar sesión. Probá de nuevo.');
  });
}

const leerArchivo = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const estado = () => ({
  fase, mensaje, desde, vencida: fs.existsSync(`${TILDADOR}/.sesion_vencida`), ultimoTildado: leerArchivo(`${TILDADOR}/.ultimo_tildado`),
  ancho: ANCHO, alto: ALTO,
});

// ---------- web ----------
const TIPOS = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8' };
const CABECERAS = {
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow', 'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' WSS; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};
// Safari viejo no incluye wss en 'self': se nombra el host
const responder = (res, codigo, cuerpo, extra = {}) => {
  const host = /^[\w.-]+(:\d+)?$/.exec(res.req.headers.host ?? '')?.[0] ?? 'localhost';
  const csp = CABECERAS['Content-Security-Policy'].replace('WSS', `wss://${host}`);
  res.writeHead(codigo, { ...CABECERAS, 'Content-Security-Policy': csp, ...extra }); res.end(cuerpo);
};
const json = (res, codigo, o, extra = {}) => responder(res, codigo, JSON.stringify(o), { 'Content-Type': 'application/json; charset=utf-8', ...extra });
const archivo = (res, f) => fs.readFile(f, (e, d) => (e ? responder(res, 404, '') : responder(res, 200, d, { 'Content-Type': TIPOS[path.extname(f)] ?? 'application/octet-stream' })));

/** Lo que sigue al token secreto, o null si el link no es el bueno. */
function ruta(req) {
  const m = /^\/([A-Za-z0-9_-]{20,64})(\/[^?]*)?(?:\?.*)?$/.exec(req.url ?? '');
  if (!m) return null;
  const a = Buffer.from(m[1]), b = Buffer.from(cfg().token);
  return a.length === b.length && timingSafeEqual(a, b) ? { token: m[1], resto: m[2] ?? '' } : null;
}
const mismoOrigen = (req) => { try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; } };
const cuerpo = (req) => new Promise((ok, mal) => {
  let d = '';
  req.on('data', (x) => { d += x; if (d.length > 1000) { req.destroy(); mal(new Error('largo')); } });
  req.on('end', () => ok(d)); req.on('error', mal);
});

const servidor = http.createServer(async (req, res) => {
  try {
    const r = ruta(req);
    if (!r) return responder(res, 404, '');
    if (r.resto === '') return responder(res, 302, '', { Location: `/${r.token}/` });
    if (req.method === 'GET') {
      if (r.resto === '/') return archivo(res, path.join(AQUI, 'pagina.html'));
      if (r.resto === '/pagina.js') return archivo(res, path.join(AQUI, 'pagina.js'));
      if (!conSesion(req)) return json(res, 401, { error: 'pin' });
      if (r.resto === '/estado') return json(res, 200, estado());
      if (/^\/novnc\/(core|vendor)\/[\w./-]+\.js$/.test(r.resto) && !r.resto.includes('..')) return archivo(res, NOVNC + r.resto.slice(6));
    } else if (req.method === 'POST' && mismoOrigen(req)) {
      if (r.resto === '/pin') {
        const { pin } = JSON.parse(await cuerpo(req));
        const p = probarPin(req, pin);
        if (!p.id) return json(res, 403, { error: p.error });
        const comun = `Path=/${r.token}/; HttpOnly; Secure; SameSite=Lax; Max-Age=`;
        return json(res, 200, { ok: true }, { 'Set-Cookie': [`ingreso=${p.id}; ${comun}${SESION_MS / 1000}`, `equipo=${p.equipo}; ${comun}${300 * 86400}`] });
      }
      if (!conSesion(req)) return json(res, 401, { error: 'pin' });
      if (r.resto === '/abrir') { abrir().catch((e) => apagar('error', e.message)); return json(res, 200, estado()); }
      if (r.resto === '/cerrar') { if (ACTIVA.includes(fase)) apagar('apagada'); return json(res, 200, estado()); }
    }
    responder(res, 404, '');
  } catch { if (!res.headersSent) responder(res, 400, ''); }
});

servidor.on('upgrade', (req, socket, cabeza) => {
  let ok = false;
  try { ok = ruta(req)?.resto === '/ws' && conSesion(req) && mismoOrigen(req) && fase === 'lista'; } catch {}
  if (!ok) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  const a = net.connect(WS, '127.0.0.1', () => {
    const h = Object.entries(req.headers).filter(([k]) => k !== 'cookie').map(([k, v]) => `${k}: ${v}`).join('\r\n');
    a.write(`GET / HTTP/1.1\r\n${h}\r\n\r\n`); if (cabeza.length) a.write(cabeza);
    a.pipe(socket); socket.pipe(a);
  });
  const fin = () => { a.destroy(); socket.destroy(); };
  a.on('error', fin); socket.on('error', fin); a.on('close', fin); socket.on('close', fin);
});

setInterval(() => { for (const [id, v] of sesiones) if (v < Date.now()) sesiones.delete(id); }, 600_000).unref();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { if (ACTIVA.includes(fase)) await apagar('apagada'); process.exit(0); });
servidor.listen(PUERTO, '127.0.0.1', () => log(`Ingreso desde el celular en 127.0.0.1:${PUERTO}`));
