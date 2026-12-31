// Ventana de login de Empretienda en tamaño celular. La abre server.mjs (con el candado del navegador tomado) en la
// pantalla :98. Avisa por stdout: LISTA (formulario a la vista) → ADENTRO (se ve el panel) → OK (sesión guardada).
import { chromium } from 'playwright';

const ancho = Number(process.env.ANCHO), alto = Number(process.env.ALTO);
const INICIO = 'https://panel.empretienda.com/';
const permitida = (u) => u === 'about:blank' || /^https:\/\/([\w-]+\.)*empretienda\.com(\.ar)?\//.test(u);
const context = await chromium.launchPersistentContext(process.env.EMPRETIENDA_PERFIL, {
  headless: false, viewport: null, timezoneId: 'America/Argentina/Buenos_Aires',
  args: ['--kiosk', '--window-position=0,0', `--window-size=${ancho},${alto}`],
});
const page = context.pages()[0] ?? (await context.newPage());
context.on('page', (p) => p.close().catch(() => {})); // nada de pestañas nuevas
page.on('framenavigated', (f) => { if (f === page.mainFrame() && !permitida(f.url())) page.goto(INICIO).catch(() => {}); });
await page.goto(INICIO, { waitUntil: 'domcontentloaded', timeout: 60000 });

const cdp = await context.newCDPSession(page);
const host = () => { try { return new URL(page.url()).host; } catch { return ''; } };
let avisada = false, enPanel = 0, grande = false;
const hasta = Date.now() + 15 * 60000;
while (Date.now() < hasta) {
  if (host() === 'panel.empretienda.com') {
    // El panel se dibuja como en la compu para reconocerlo igual que loginempre (por «Gestión de ventas»)
    enPanel ||= Date.now();
    const quiero = Date.now() - enPanel < 20000;
    if (quiero !== grande) {
      grande = quiero;
      await (quiero ? cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        : cdp.send('Emulation.clearDeviceMetricsOverride')).catch(() => {});
    }
    if (await page.getByText('Gestión de ventas').first().isVisible().catch(() => false)) {
      console.log('ADENTRO');
      await page.waitForTimeout(5000);
      await context.close();
      console.log('OK');
      process.exit(0);
    }
  } else {
    enPanel = 0;
    if (grande) { grande = false; await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {}); }
    if (!avisada && (await page.locator('input:visible').count().catch(() => 0))) { avisada = true; console.log('LISTA'); }
  }
  await page.waitForTimeout(400);
}
await context.close();
process.exit(2);
