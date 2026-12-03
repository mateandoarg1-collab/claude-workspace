import { conCache } from '@/lib/cache';
import { tokenPara } from '@/lib/anuncios';
import { anunciosDeCampana } from '@/lib/cpaCampanas';

export const maxDuration = 60;

// GET ?cuenta=act_…&campana=ID&desde=YYYY-MM-DD&hasta=YYYY-MM-DD → anuncios activos de la campaña con miniatura y métricas.
async function obtener(req: Request) {
  const sp = new URL(req.url).searchParams;
  const cuenta = sp.get('cuenta') ?? '';
  const campana = sp.get('campana') ?? '';
  const desde = sp.get('desde') ?? '';
  const hasta = sp.get('hasta') ?? desde;
  if (!cuenta || !tokenPara(cuenta)) return Response.json({ error: 'Elegí una cuenta' }, { status: 400 });
  if (!/^\d+$/.test(campana) || !/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    return Response.json({ error: 'Faltan datos' }, { status: 400 });
  }
  try {
    return Response.json({ anuncios: await anunciosDeCampana(cuenta, campana, desde, hasta) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

export const GET = conCache(obtener, 120);
