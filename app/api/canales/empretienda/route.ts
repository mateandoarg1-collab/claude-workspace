import { conCache } from '@/lib/cache';
import { getEmpretiendaDiario } from '@/lib/sheets';
import { desdeAR, hastaAR, parsePeriodo } from '@/lib/periodo';

// Empretienda para un rango del calendario de /canales (?periodo=YYYY-MM-DD_YYYY-MM-DD): suma la pestaña
// empretienda_diario (Métricas de Empretienda día por día, la llena scripts/empretienda-metricas.mjs).
// Devuelve lo mismo que una fila de dashboard_manual: total y Acordar (Local hasta el 8-nov).
async function obtener(req: Request) {
  try {
    const p = parsePeriodo(new URL(req.url).searchParams.get('periodo'));
    const desde = desdeAR(p), hasta = hastaAR(p);
    const dias = (await getEmpretiendaDiario()).filter((d) => d.dia >= desde && d.dia <= hasta);
    const s = (k: 'totalMonto' | 'totalCant' | 'acordarMonto' | 'acordarCant') => dias.reduce((t, d) => t + d[k], 0);
    const primero = dias.map((d) => d.dia).sort()[0] ?? null;
    return Response.json({ desde, hasta, dias: dias.length, primerDia: primero, totalMonto: s('totalMonto'), totalCant: s('totalCant'), acordarMonto: s('acordarMonto'), acordarCant: s('acordarCant') });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = conCache(obtener, 300);
