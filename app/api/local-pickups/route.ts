// Solapa «Pickups» de la caja del local (mateando-local.vercel.app): retiros en el local de la tienda, cada sucursal los
// suyos (Juampi, 23-dic-2026). Es solo el puente con la app de despacho del DonWeb (scripts/servidor/pickups.py), que tiene
// la lista de Empretienda y el permiso para marcarlos; acá no se guarda nada.
//   GET  ?sucursal=palermo|guemes                                → { minutos, pickups, retirados }
//   POST { n, accion: preparado|deshacer|retirado, quien, sucursal } → { ok, empre }
// «preparado» lo pasa a Empretienda («Colocar como retirada», lo único que tiene para los retiros). «retirado» = el cliente se
// lo llevó: solo en la caja, y «deshacer» lo vuelve a la lista de listos.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DESPACHO = 'http://201.32.131.251';
const ORIGENES = ['https://mateando-local.vercel.app', 'http://localhost:5199']; // 5199 = vista previa en la Mac
const cors = (req: Request) => {
  const o = req.headers.get('origin') ?? '';
  return { 'access-control-allow-origin': ORIGENES.includes(o) ? o : ORIGENES[0], 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin', 'cache-control': 'no-store' };
};
// trae datos de clientes: solo contesta a la caja
const ajeno = (req: Request) => !ORIGENES.includes(req.headers.get('origin') ?? '');

async function pedir(req: Request, ruta: string, init: RequestInit, ms: number) {
  const headers = cors(req);
  if (ajeno(req)) return Response.json({ error: 'Solo desde la caja del local' }, { status: 403, headers });
  try {
    const r = await fetch(DESPACHO + ruta, { ...init, cache: 'no-store', signal: AbortSignal.timeout(ms) });
    const d = await r.json().catch(() => ({ error: `El servidor contestó ${r.status}` }));
    return Response.json(d, { status: r.status, headers });
  } catch {
    return Response.json({ error: 'No contesta el servidor de despacho. Probá de nuevo en un minuto.' }, { status: 502, headers });
  }
}

export async function OPTIONS(req: Request) { return new Response(null, { headers: cors(req) }); }

export async function GET(req: Request) {
  const suc = new URL(req.url).searchParams.get('sucursal') === 'guemes' ? 'guemes' : 'palermo';
  return pedir(req, `/pickups?sucursal=${suc}`, {}, 15000);
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const n = String(b.n ?? ''), accion = String(b.accion ?? '');
  if (!/^\d{1,9}$/.test(n) || !['preparado', 'deshacer', 'retirado'].includes(accion))
    return Response.json({ error: 'Pedido inválido' }, { status: 400, headers: cors(req) });
  return pedir(req, `/pickups/${n}/${accion}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quien: b.quien, sucursal: b.sucursal }),
  }, 50000);
}
