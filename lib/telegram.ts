// Avisos por Telegram al celular de Juampi (18-dic-2026: «un ringtone cada vez que entra una venta»). Bot propio creado
// por Juampi con @BotFather. Variables de Vercel: TELEGRAM_BOT_TOKEN (la pega Juampi en Vercel, nunca por chat) y
// TELEGRAM_CHAT_ID (uno o varios separados por coma: su chat con el bot o un grupo). Sin las dos no hace nada.
// Nunca frena ni rompe lo que la llama: 5 s como máximo y los errores se ignoran.
export async function avisarTelegram(texto: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chats = (process.env.TELEGRAM_CHAT_ID ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!token || !chats.length) return;
  await Promise.all(chats.map((chat_id) => fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id, text: texto, disable_web_page_preview: true }), signal: AbortSignal.timeout(5000),
  }).catch(() => null)));
}

// Chats que le escribieron al bot (para conectar el TELEGRAM_CHAT_ID la primera vez). Solo id y nombre.
export async function chatsDelBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { error: 'Falta TELEGRAM_BOT_TOKEN en Vercel' };
  const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(8000) }).then((x) => x.json()).catch(() => null);
  if (!r?.ok) return { error: 'Telegram no aceptó el token' };
  const chats = new Map<number, string>();
  for (const u of r.result ?? []) {
    const c = (u.message ?? u.my_chat_member ?? u.channel_post)?.chat;
    if (c?.id) chats.set(c.id, c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || '');
  }
  return { chats: [...chats].map(([id, nombre]) => ({ id, nombre })) };
}
