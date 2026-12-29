import { put } from '@vercel/blob';
// La tele reporta su estado cada 15 s: se registra en logs y se guarda el último para la página /envivo
export default async function handler(req, res) {
  const d = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const ua = req.headers['user-agent'] || '';
  console.log('TELE', ua.slice(0, 120), JSON.stringify(d));
  if (/SMART-TV|Tizen/i.test(ua)) {
    const local = ['palermo', 'mostrador'].includes(d.local) ? d.local : 'mdp';
    await put(local === 'mdp' ? 'estado/tele.json' : `estado/tele-${local}.json`, JSON.stringify({ ...d, recibido: Date.now() }),
      { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 0 }).catch(() => {});
  }
  res.status(204).end();
}
