export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ v: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || '' });
}
