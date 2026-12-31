// Guarda (con hash) el PIN del ingreso desde el celular. Lo recibe por stdin desde scripts/servidor/pin-celu.sh.
// La primera vez crea también el link secreto. No imprime el PIN.
import fs from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
const CFG = process.env.INGRESO_CFG || '/root/.ingreso-cel.json';
const cfg = fs.existsSync(CFG) ? JSON.parse(fs.readFileSync(CFG, 'utf8')) : {};
cfg.token ||= randomBytes(24).toString('base64url');
if (process.argv[2] !== '--solo-link') {
  const pin = fs.readFileSync(0, 'utf8').trim();
  if (!/^\d{4}$/.test(pin)) { console.log('❌ El PIN tiene que tener 4 números. Volvé a escribir pincelu.'); process.exit(1); }
  if (/^(\d)\1+$/.test(pin) || /^(19|20)\d\d$/.test(pin) || '01234567890123456789'.includes(pin) || '98765432109876543210'.includes(pin)) { console.log('❌ Ese PIN es muy fácil de adivinar (nada de 1234, 1111 ni años). Volvé a escribir pincelu.'); process.exit(1); }
  const sal = randomBytes(16).toString('hex');
  cfg.pin = { sal, hash: scryptSync(pin, sal, 32).toString('hex') };
}
fs.writeFileSync(CFG, JSON.stringify(cfg), { mode: 0o600 }); fs.chmodSync(CFG, 0o600);
if (process.argv[2] !== '--solo-link') console.log('✅ PIN guardado.');
