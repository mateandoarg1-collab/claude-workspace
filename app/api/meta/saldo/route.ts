import { conCache } from '@/lib/cache';

export const dynamic = 'force-dynamic';

// Saldo de las cuentas de Meta Ads PREPAGAS que usa el panel (Juampi, 1-dic-2026: "avisar cuando a Meta le queden menos
// de $300.000"). Hoy la única prepaga es MATEANDO 3 MP (act_1708459947053179); las demás se pagan con tarjeta y no tienen
// saldo que se acabe. Saldo disponible = tope de gasto − gastado (Meta lo da en centavos), que es lo mismo que muestra
// "Saldo disponible ($…)" en funding_source_details. Mismas cuentas y tokens que /api/meta.
type Cuenta = { id: string; nombre: string; saldo: number; gastoDia: number; horas: number | null };

async function cuentasDe(token: string | undefined, lista: string | undefined): Promise<Cuenta[]> {
  const ids = (lista ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!token || !ids.length) return [];
  const out = await Promise.all(ids.map(async (id) => {
    const [j, ins] = await Promise.all([
      fetch(`https://graph.facebook.com/v21.0/${id}?fields=name,is_prepay_account,spend_cap,amount_spent,funding_source_details&access_token=${token}`, { cache: 'no-store' }).then((r) => r.json()),
      fetch(`https://graph.facebook.com/v21.0/${id}/insights?fields=spend&date_preset=last_7d&access_token=${token}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
    ]);
    if (j.error) throw new Error(`Meta (${id}): ${j.error.message}`);
    if (!j.is_prepay_account) return null;
    const tope = Number(j.spend_cap) || 0, gastado = Number(j.amount_spent) || 0;
    let saldo = tope > 0 ? (tope - gastado) / 100 : NaN;
    if (!Number.isFinite(saldo)) { // sin tope: lo que dice el texto "Saldo disponible ($1.311.565,80 ARS)"
      const m = String(j.funding_source_details?.display_string ?? '').match(/\$\s?([\d.]+(?:,\d+)?)/);
      saldo = m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : NaN;
    }
    // Gasto diario promedio de los últimos 7 días: para avisar también cuando el saldo no llega a 1 día de pauta
    // (2-dic-2026: con $1,1 M por día, $300.000 alcanzaban para ~6 horas).
    const gastoDia = Number(ins?.data?.[0]?.spend ?? 0) / 7;
    return Number.isFinite(saldo)
      ? { id, nombre: String(j.name ?? id).trim(), saldo: Math.round(saldo), gastoDia: Math.round(gastoDia), horas: gastoDia ? Math.round((saldo / gastoDia) * 24) : null }
      : null;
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
}, 120);
