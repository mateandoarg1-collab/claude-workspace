import { del } from '@vercel/blob';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { pin, url } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (pin !== process.env.PANTALLA_PIN) return res.status(401).json({ error: 'PIN incorrecto' });
  await del(url);
  res.status(200).json({ ok: true });
}
