export default function handler(req, res) {
  const b = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  console.log('TELE', (req.headers['user-agent'] || '').slice(0, 120), b);
  res.status(204).end();
}
