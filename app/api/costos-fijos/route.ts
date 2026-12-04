import { conCache } from '@/lib/cache';
import { costosFijosDelMes, registrarPlanilla } from '@/lib/costosFijos';

export const maxDuration = 60;

// GET ?mes=YYYY-MM → sueldos (por grupo) + otros fijos del mes. POST { mes, link } registra la planilla de sueldos de ese mes.
async function obtener(req: Request) {
  const mes = new URL(req.url).searchParams.get('mes') ?? '';
  if (!/^\d{4}-\d{2}$/.test(mes)) return Response.json({ error: 'Mes inválido' }, { status: 400 });
  try {
    return Response.json(await costosFijosDelMes(mes));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
export const GET = conCache(obtener, 120);

export async function POST(req: Request) {
  const b = (await req.json()) as { mes?: string; link?: string };
  const id = String(b.link ?? '').match(/\/d\/([\w-]{20,})/)?.[1] ?? (/^[\w-]{20,}$/.test(String(b.link)) ? String(b.link) : '');
  if (!/^\d{4}-\d{2}$/.test(b.mes ?? '') || !id) return Response.json({ error: 'Pegá el link de la planilla de sueldos' }, { status: 400 });
  try {
    await registrarPlanilla(b.mes!, id);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
