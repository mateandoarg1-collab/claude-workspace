// Verifica que las credenciales de ~/.claude estén y funcionen. No imprime secretos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = path.join(os.homedir(), '.claude');
const env = (f) => {
  try {
    return Object.fromEntries(fs.readFileSync(path.join(dir, f), 'utf8').split('\n')
      .filter((l) => l.includes('=') && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
  } catch { return null; }
};

async function probar(nombre, fn) {
  try { console.log(`✅ ${nombre}: ${await fn()}`); }
  catch (e) { console.log(`❌ ${nombre}: ${e.message}`); }
}
async function get(url, headers = {}) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const need = (f, k) => {
  const e = env(f);
  if (!e) throw new Error(`falta ~/.claude/${f}`);
  if (!e[k]) throw new Error(`falta ${k} en ~/.claude/${f}`);
  return e[k];
};

await probar('Meta', async () => {
  const t = need('.meta', 'META_ACCESS_TOKEN');
  const d = await get(`https://graph.facebook.com/v21.0/me?access_token=${t}`);
  return d.name;
});
for (const [bot, k] of [['IG+FB', 'MANYCHAT_IGFB_TOKEN'], ['WhatsApp', 'MANYCHAT_WA_TOKEN'], ['Comprobantes', 'MANYCHAT_COMP_TOKEN']]) {
  await probar(`ManyChat ${bot}`, async () => {
    const d = await get('https://api.manychat.com/fb/page/getInfo', { Authorization: `Bearer ${need('.manychat', k)}` });
    return d.data?.name;
  });
}
await probar('Make', async () => {
  const d = await get('https://us2.make.com/api/v2/users/me', { Authorization: `Token ${need('.make', 'MAKE_API_TOKEN')}` });
  return d.authUser?.email ?? 'ok';
});
await probar('Mercado Pago', async () => {
  const d = await get('https://api.mercadopago.com/users/me', { Authorization: `Bearer ${need('.mercadopago', 'MERCADOPAGO_ACCESS_TOKEN')}` });
  return d.nickname;
});
await probar('Clarity', async () => {
  need('.mateando-clarity', 'CLARITY_API_TOKEN');
  return 'token presente (no se prueba para no gastar el límite diario)';
});
await probar('Google service account', async () => {
  const j = JSON.parse(fs.readFileSync(path.join(dir, '.mateando-credentials.json'), 'utf8'));
  return j.client_email;
});
await probar('Mercado Libre', async () => {
  if (!env('.mercadolibre')) throw new Error('falta ~/.claude/.mercadolibre (autorizar desde tu PC)');
  return 'archivo presente';
});
for (const f of ['.oca', '.shopify', '.despacho']) {
  await probar(f.slice(1), async () => { if (!fs.existsSync(path.join(dir, f))) throw new Error(`falta ~/.claude/${f}`); return 'archivo presente'; });
}
