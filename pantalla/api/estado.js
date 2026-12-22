import { head } from '@vercel/blob';
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const h = await head(req.query.local === 'palermo' ? 'estado/tele-palermo.json' : 'estado/tele.json');
    const r = await fetch(h.url + '?t=' + Date.now(), { cache: 'no-store' });
    res.status(200).json(await r.json());
  } catch (e) { res.status(200).json(null); }
}
