const $ = (id) => document.getElementById(id);
const pedir = async (ruta, datos) => {
  const r = await fetch(ruta, datos === undefined ? {} : { method: 'POST', body: JSON.stringify(datos) });
  return { codigo: r.status, ...(await r.json().catch(() => ({}))) };
};
const mostrar = (id) => ['s-pin', 's-inicio', 's-espera', 'vista'].forEach((s) => { $(s).hidden = s !== id; });
const AYUDA = $('ayuda').textContent;
// iPhone fuera de Chrome (link del mail o de WhatsApp): ofrece pasar a Chrome, donde el celular ya quedó reconocido
if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS/.test(navigator.userAgent)) {
  $('a-chrome').href = location.href.replace(/^https:/, 'googlechromes:'); $('a-chrome').hidden = false;
}
// El botón del panel y el link del mail terminan en #abrir: si la sesión está vencida, la ventana se abre sola
let abrirSola = location.hash === '#abrir';
if (abrirSola) history.replaceState(null, '', location.pathname);
let rfb = null, conectando = false, reloj, luz = null;

const hace = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

function desconectar() { if (rfb) { const r = rfb; rfb = null; try { r.disconnect(); } catch {} } $('pantalla').replaceChildren(); }

async function conectar(e) {
  if (rfb || conectando) return;
  conectando = true;
  try {
    const { default: RFB } = await import('./novnc/core/rfb.js');
    mostrar('vista'); $('titulo').hidden = true;
    const caja = $('pantalla'), ancho = caja.clientWidth;
    // alto fijo: que el teclado del celular no achique la ventana
    const libre = innerHeight - caja.getBoundingClientRect().top - 12;
    caja.style.height = `${Math.round(Math.min(ancho * e.alto / e.ancho, Math.max(libre, 420)))}px`;
    const url = new URL('ws', location.href); url.protocol = url.protocol.replace('http', 'ws');
    const nuevo = new RFB(caja, url.href);
    nuevo.scaleViewport = true; nuevo.showDotCursor = false; nuevo.background = '#ddd6c8';
    nuevo.addEventListener('disconnect', () => { if (rfb === nuevo) { rfb = null; caja.replaceChildren(); } });
    rfb = nuevo;
  } finally { conectando = false; }
}

function pintar(e) {
  if (e.codigo === 401) { desconectar(); $('titulo').hidden = false; mostrar('s-pin'); return; }
  if (e.codigo !== 200) return;
  if (e.fase === 'lista') { conectar(e); return; }
  desconectar(); $('titulo').hidden = false;
  if (e.fase === 'esperando' || e.fase === 'guardando') {
    const g = e.fase === 'guardando';
    $('w-titulo').textContent = g ? 'Guardando la sesión…' : 'Preparando la ventana…';
    $('w-texto').textContent = g ? 'Ya entraste. Dame unos segundos.' : 'Si el tildador está en medio de una pasada, hay que esperar a que termine: pueden ser unos minutos. Dejá esta página abierta.';
    $('w-tiempo').textContent = g ? '' : `Esperando hace ${hace(Date.now() - e.desde)}`;
    $('b-cancelar').hidden = g;
    mostrar('s-espera'); return;
  }
  const ok = e.fase === 'ok';
  $('i-titulo').textContent = ok ? '✅ Listo, ya entraste' : e.mensaje ? 'No se inició la sesión' : e.vencida ? '🔴 La sesión está vencida' : '🟢 La sesión está abierta';
  $('i-texto').textContent = ok ? 'El tildador vuelve a tildar en la próxima pasada. El cartel rojo del panel tarda unos minutos en irse. Podés cerrar esta página.'
    : e.mensaje || (e.vencida ? 'El tildador está frenado hasta que inicies sesión.' : 'No hace falta que hagas nada.');
  $('b-abrir').hidden = ok; $('b-abrir').className = e.vencida || e.mensaje ? 'ancho' : 'gris ancho';
  const u = Date.parse(e.ultimoTildado);
  $('i-ultimo').textContent = u ? `Último comprobante tildado hace ${hace(Date.now() - u)}.` : '';
  mostrar('s-inicio');
}

async function mirar() {
  clearTimeout(reloj);
  let e = {};
  try {
    e = await pedir('estado');
    if (abrirSola && e.codigo === 200) { abrirSola = false; if (e.vencida && !['esperando', 'lista', 'guardando'].includes(e.fase)) { despierto(); e = await pedir('abrir', {}); } }
    pintar(e);
  } catch { /* sin señal: reintenta */ }
  if (e.codigo !== 401) reloj = setTimeout(mirar, ['esperando', 'lista', 'guardando'].includes(e.fase) ? 2000 : 15000);
}
const despierto = async () => { try { luz ??= await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', () => { if (!document.hidden) { luz = null; mirar(); } });

$('b-pin').onclick = async () => {
  $('b-pin').disabled = true; $('e-pin').textContent = '';
  try {
    const r = await pedir('pin', { pin: $('pin').value });
    $('pin').value = '';
    if (r.ok) await mirar(); else $('e-pin').textContent = r.error || 'No se pudo entrar. Probá de nuevo.';
  } catch { $('e-pin').textContent = 'Sin conexión. Probá de nuevo.'; }
  $('b-pin').disabled = false;
};
$('pin').oninput = () => { if ($('pin').value.length === 4) $('b-pin').click(); };
$('pin').onkeydown = (ev) => { if (ev.key === 'Enter') $('b-pin').click(); };
$('b-abrir').onclick = async () => { $('b-abrir').disabled = true; despierto(); try { pintar(await pedir('abrir', {})); } catch {} $('b-abrir').disabled = false; mirar(); };
$('b-cancelar').onclick = $('b-cerrar').onclick = async () => { try { pintar(await pedir('cerrar', {})); } catch {} mirar(); };

// ---------- teclado ----------
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const tecla = (sym, code) => rfb?.sendKey(sym, code);
$('b-escribir').onclick = async () => {
  const t = $('texto').value;
  // x11vnc se come la ñ y las tildes sin avisar: mejor no escribir una clave incompleta
  if (/[^\x20-\x7e]/.test(t)) { $('ayuda').textContent = '⚠️ Esta ventana no puede escribir ñ, tildes ni emojis. Sacalos y probá de nuevo.'; return; }
  $('ayuda').textContent = AYUDA; $('texto').value = '';
  for (const c of t) { tecla(c.charCodeAt(0), null); await pausa(25); }
};
$('texto').onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('b-escribir').click(); } };
$('b-borrar').onclick = () => tecla(0xff08, 'Backspace');
$('b-enter').onclick = () => tecla(0xff0d, 'Enter');
$('b-ver').onclick = () => { const oculto = $('texto').type === 'password'; $('texto').type = oculto ? 'text' : 'password'; $('b-ver').textContent = oculto ? 'Ocultar' : 'Ver'; };
mirar();
