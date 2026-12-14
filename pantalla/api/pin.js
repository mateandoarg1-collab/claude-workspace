export default function handler(req, res) {
  const { pin } = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  res.status(pin === process.env.PANTALLA_PIN ? 200 : 401).json({ ok: pin === process.env.PANTALLA_PIN });
}
