import { list } from '@vercel/blob';
// Orden: fecha de subida original (los convertidos a H.264 la llevan en el nombre: h264_<ms>_...)
const orden = b => { const m = b.pathname.match(/^videos\/(?:h264|v720)_(\d+)_/); return m ? +m[1] : new Date(b.uploadedAt).getTime(); };
export default async function handler(req, res) {
  const { blobs } = await list({ prefix: 'videos/', limit: 1000 });
  blobs.sort((a, b) => orden(a) - orden(b));
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(blobs.map(b => ({ url: b.url, nombre: b.pathname.replace(/^videos\/((?:h264|v720)_\d+_)?/, ''), fecha: new Date(orden(b)).toISOString(), peso: b.size })));
}
