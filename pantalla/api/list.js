import { list } from '@vercel/blob';
export default async function handler(req, res) {
  const { blobs } = await list({ prefix: 'videos/', limit: 1000 });
  blobs.sort((a, b) => new Date(a.uploadedAt) - new Date(b.uploadedAt));
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(blobs.map(b => ({ url: b.url, nombre: b.pathname.replace(/^videos\//, ''), fecha: b.uploadedAt, peso: b.size })));
}
