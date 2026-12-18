import { chatsDelBot } from '@/lib/telegram';

export const dynamic = 'force-dynamic';

// Para conectar el aviso de ventas por Telegram (lib/telegram.ts): lista los chats que le escribieron al bot, así se
// carga su id en TELEGRAM_CHAT_ID. Ya conectado (TELEGRAM_CHAT_ID cargado) no muestra nada.
export async function GET() {
  if (process.env.TELEGRAM_CHAT_ID) return Response.json({ conectado: true });
  return Response.json(await chatsDelBot(), { headers: { 'cache-control': 'no-store' } });
}
