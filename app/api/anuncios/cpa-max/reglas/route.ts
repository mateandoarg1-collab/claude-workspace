import { guardarReglasCpa, reglasCpa } from '@/lib/cpaCampanas';

export const dynamic = 'force-dynamic';

// Interruptor general de las reglas automáticas de CPA (lib/cpaCampanas.ts). GET → { activas, desde }; POST { activas }.
export async function GET() {
  try {
    return Response.json(await reglasCpa());
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const { activas } = (await req.json()) as { activas: boolean };
    await guardarReglasCpa(!!activas);
    return Response.json(await reglasCpa());
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
