import { list } from '@vercel/blob';
// Cada local tiene su carpeta: MDP = videos/, Palermo = palermo/
export const PREFIJOS = { mdp: 'videos/', palermo: 'palermo/' };
// Orden: fecha de subida original (los convertidos la llevan en el nombre: v720_<ms>_...)
const orden = b => { const m = b.pathname.match(/^[^/]+\/(?:h264|v720)_(\d+)_/); return m ? +m[1] : new Date(b.uploadedAt).getTime(); };
export default async function handler(req, res) {
  const prefijo = PREFIJOS[req.query.local] || PREFIJOS.mdp;
  const { blobs } = await list({ prefix: prefijo, limit: 1000 });
  blobs.sort((a, b) => orden(a) - orden(b));
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(blobs.map(b => ({ url: b.url, nombre: b.pathname.replace(/^[^/]+\/((?:h264|v720)_\d+_)?/, ''), fecha: new Date(orden(b)).toISOString(), peso: b.size })));
}
