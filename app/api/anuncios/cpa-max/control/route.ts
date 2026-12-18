import { meta, tokensDisponibles } from '@/lib/anuncios';
import { controlar } from '@/lib/cpaMax';
import { controlarCampanas, leerCpaCampanas, reglasCpa } from '@/lib/cpaCampanas';

export const maxDuration = 120;

// Control del CPA máximo en TODAS las cuentas que tengan uno configurado. Lo llama el servidor de DonWeb
// cada 30 min (/etc/cron.d/mateando). ?dry=1 = solo muestra qué apagaría.
export async function POST(req: Request) {
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  // Reglas apagadas desde /anuncios/campanas: no se pausa nada (los CPA máx quedan guardados).
  const reglas = await reglasCpa();
  if (!reglas.activas) return Response.json({ dry, fecha: new Date().toISOString(), pausado: true, desde: reglas.desde, resultado: [] });
  const cuentas = new Set<string>();
  for (const t of tokensDisponibles()) {
    const j = await meta('me/adaccounts?fields=account_status&limit=100', t);
    for (const c of j.data ?? []) if (c.account_status === 1) cuentas.add(c.id);
  }
  const config = await leerCpaCampanas();
  const conCampana = new Set(config.map((c) => c.id));
  const resultado = [];
  for (const c of cuentas) {
    try {
      const r = await controlar(c, dry, undefined, conCampana);
      if (r.cpaMax) resultado.push({ cuenta: c, ...r });
      const rc = await controlarCampanas(c, dry, config);
      if (rc.campanas) resultado.push({ cuenta: c, porCampana: true, ...rc });
    } catch (e) {
      resultado.push({ cuenta: c, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return Response.json({ dry, fecha: new Date().toISOString(), resultado });
}
