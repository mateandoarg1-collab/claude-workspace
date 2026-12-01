import { conCache } from '@/lib/cache';

export const dynamic = 'force-dynamic';

// Saldo de las cuentas de Meta Ads PREPAGAS que usa el panel (Juampi, 1-dic-2026: "avisar cuando a Meta le queden menos
// de $300.000"). Hoy la única prepaga es MATEANDO 3 MP (act_1708459947053179); las demás se pagan con tarjeta y no tienen
// saldo que se acabe. Saldo disponible = tope de gasto − gastado (Meta lo da en centavos), que es lo mismo que muestra
// "Saldo disponible ($…)" en funding_source_details. Mismas cuentas y tokens que /api/meta.
type Cuenta = { id: string; nombre: string; saldo: number };

async function cuentasDe(token: string | undefined, lista: string | undefined): Promise<Cuenta[]> {
  const ids = (lista ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!token || !ids.length) return [];
  const out = await Promise.all(ids.map(async (id) => {
    const r = await fetch(`https://graph.facebook.com/v21.0/${id}?fields=name,is_prepay_account,spend_cap,amount_spent,funding_source_details&access_token=${token}`, { cache: 'no-store' });
    const j = await r.json();
    if (j.error) throw new Error(`Meta (${id}): ${j.error.message}`);
    if (!j.is_prepay_account) return null;
    const tope = Number(j.spend_cap) || 0, gastado = Number(j.amount_spent) || 0;
    let saldo = tope > 0 ? (tope - gastado) / 100 : NaN;
    if (!Number.isFinite(saldo)) { // sin tope: lo que dice el texto "Saldo disponible ($1.311.565,80 ARS)"
      const m = String(j.funding_source_details?.display_string ?? '').match(/\$\s?([\d.]+(?:,\d+)?)/);
      saldo = m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : NaN;
    }
    return Number.isFinite(saldo) ? { id, nombre: String(j.name ?? id).trim(), saldo: Math.round(saldo) } : null;
  }));
  return out.filter((c): c is Cuenta => !!c);
}

export const GET = conCache(async () => {
  try {
    const t = process.env.META_ACCESS_TOKEN;
    const grupos = await Promise.all([
      cuentasDe(t, [process.env.META_AD_ACCOUNTS ?? process.env.META_AD_ACCOUNT, process.env.META_SHOPIFY_ACCOUNTS].filter(Boolean).join(',')),
      cuentasDe(process.env.META_MAYORISTA_TOKEN, process.env.META_MAYORISTA_ACCOUNTS),
    ]);
    const vistas = new Set<string>();
    const cuentas = grupos.flat().filter((c) => !vistas.has(c.id) && vistas.add(c.id));
    return Response.json({ cuentas, umbral: 300_000, actualizado: new Date().toISOString() });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}, 600);
