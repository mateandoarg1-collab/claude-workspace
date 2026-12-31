import { google } from 'googleapis';
import nodemailer from 'nodemailer';
import { getAuth } from '@/lib/sheets';

export const maxDuration = 60;

// Vigía del tildador de comprobantes (cron de Vercel cada 10 min). 17-dic-2026: Google borró la contraseña de
// aplicación del Gmail del tildador (mateandoarg1) y el tildador estuvo ~6 h sin tildar sin que nadie se enterara:
// sus propias alertas salen por ese mismo Gmail, y la sesión vencida de Empretienda solo se veía en /canales.
// Este vigía corre fuera del servidor (si el servidor se cae, también avisa) y manda el mail por el Gmail del panel
// (info@mateando.com, el del ticket del local), que es otra cuenta. Lee la pestaña tildador_estado que escribe auto.py
// en cada pasada; guarda su propio estado en D1:E3 de esa pestaña (auto.py solo escribe A:B).
const ID = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const PARA = 'jpcipolletta@mateando.com';
const SIN_REVISAR_MIN = 45; // una pasada larga (+ esperar el navegador) puede pasar los 30 min sin estar trabada
const CONFIRMAR_MIN = 15; // el problema tiene que seguir en el chequeo siguiente (evita avisar por una falla suelta)
const REPETIR_MIN = 180; // mientras siga, recordatorio cada 3 h

const hace = (ms: number) => {
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};

function problema(v: Record<string, unknown>, ahora: number): string | null {
  const revision = Date.parse(String(v.revision ?? ''));
  const ultimo = Date.parse(String(v.ultimo_tildado ?? ''));
  const desde = Number.isFinite(ultimo) ? ` Último tildado hace ${hace(ahora - ultimo)}.` : '';
  if (v.sesion_vencida)
    return `Se cerró la sesión de Empretienda del servidor. ${process.env.INGRESO_CEL_URL ? `Iniciá sesión desde el celular o la compu, con tu PIN: ${process.env.INGRESO_CEL_URL}` : 'En la Mac abrí la Terminal y escribí loginempre.'}\n\n${desde.trim()}`;
  if (!Number.isFinite(revision) || ahora - revision > SIN_REVISAR_MIN * 60000)
    return `El tildador no revisa comprobantes hace ${Number.isFinite(revision) ? hace(ahora - revision) : 'mucho'} (¿servidor caído o trabado?).${desde}`;
  if (String(v.estado) === 'error') {
    const r = String(v.resumen ?? '');
    const pista = /aginco|imap|gmail|código/i.test(r)
      ? ' Si el log dice IMAP/AUTHENTICATIONFAILED: contraseña de aplicación de Gmail nueva (mateandoarg1) y en la Terminal escribí clavegmail.'
      : '';
    return `La última revisión del tildador falló: ${r}.${pista}${desde}`;
  }
  return null;
}

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.get('authorization') !== `Bearer ${secreto}`) return Response.json({ error: 'no' }, { status: 401 });
  try {
    if (new URL(req.url).searchParams.has('verificar')) {
      // Prueba que el Gmail del panel acepte el login, sin mandar nada
      const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
      if (!user || !pass) throw new Error('Falta configurar el mail de envío (GMAIL_USER / GMAIL_APP_PASSWORD)');
      await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }).verify();
      return Response.json({ smtp: 'ok', desde: process.env.GMAIL_FROM || user });
    }
    const s = google.sheets({ version: 'v4', auth: getAuth() }).spreadsheets.values;
    const filas = (await s.get({ spreadsheetId: ID, range: "'tildador_estado'!A1:E10", valueRenderOption: 'UNFORMATTED_VALUE' })).data.values ?? [];
    const v = Object.fromEntries(filas.map((f) => [String(f[0] ?? ''), f[1] ?? '']));
    const vig = Object.fromEntries(filas.map((f) => [String(f[3] ?? ''), f[4] ?? '']));
    const ahora = Date.now();
    const motivo = problema(v, ahora);
    const visto = Number(vig.vigia_desde) || 0; // desde cuándo hay problema (0 = todo bien)
    const avisado = Number(vig.vigia_aviso) || 0; // último mail de problema
    let desdeNuevo = visto, avisoNuevo = avisado, mail: { asunto: string; texto: string } | null = null;

    if (motivo) {
      if (!visto) desdeNuevo = ahora;
      else if (ahora - visto >= CONFIRMAR_MIN * 60000 && (!avisado || ahora - avisado >= REPETIR_MIN * 60000)) {
        mail = { asunto: '🚨 NO SE ESTÁN TILDANDO COMPROBANTES', texto: `${motivo}\n\nProblema desde hace ${hace(ahora - visto)}.` };
        avisoNuevo = ahora;
      }
    } else {
      if (avisado) mail = { asunto: '✅ El tildador volvió a tildar', texto: `El tildador de comprobantes volvió a andar (estuvo frenado ${hace(ahora - visto)}).` };
      desdeNuevo = 0;
      avisoNuevo = 0;
    }

    if (mail) {
      const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
      if (!user || !pass) throw new Error('Falta configurar el mail de envío (GMAIL_USER / GMAIL_APP_PASSWORD)');
      const desde = process.env.GMAIL_FROM || user;
      await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }).sendMail({
        from: `Vigía Mateando <${desde}>`, to: PARA, subject: mail.asunto,
        text: `${mail.texto}\n\nEstado en el panel: https://claude-workspace-virid.vercel.app/canales\n— Vigía del tildador (Vercel, cada 10 min)`,
      });
    }
    if (desdeNuevo !== visto || avisoNuevo !== avisado)
      await s.update({
        spreadsheetId: ID, range: "'tildador_estado'!D1:E3", valueInputOption: 'RAW',
        requestBody: { values: [['vigia_desde', desdeNuevo || ''], ['vigia_aviso', avisoNuevo || ''], ['vigia_motivo', motivo ?? '']] },
      });
    return Response.json({ problema: motivo, desde: desdeNuevo || null, mail: mail?.asunto ?? null });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
