import { conCache } from '@/lib/cache';
import { getRentabilidadTienda, getShopifyParaMachado, type VentaTienda } from '@/lib/tienda';
import { adicionalDelDia, getCostosAdicionales, type CostoAdicional } from '@/lib/costosMeli';
import { desdeAR, hastaAR } from '@/lib/periodo';
import { margenConCosto } from '@/lib/margenConCosto';

export const maxDuration = 30;

// Rentabilidad de la tienda de Empretienda (?periodo=hoy|ayer|semana|mes|mesant o ?desde&hasta, &canal=online|local|todo).
// La pauta (Meta de la tienda + Google Ads + TikTok) va solo contra la venta online, como en /canales.
function rango(p: string | null): [string, string] {
  if (p === 'hoy' || p === 'ayer' || p === 'semana') return [desdeAR(p), hastaAR(p)];
  const inicio = desdeAR('mes');
  if (p !== 'mesant') return [inicio, hastaAR('mes')];
  const fin = new Date(`${inicio}T12:00:00Z`);
  fin.setUTCDate(0);
  return [fin.toISOString().slice(0, 8) + '01', fin.toISOString().slice(0, 10)];
}

function listaDias(desde: string, hasta: string) {
  const out: string[] = [];
  for (const d = new Date(`${desde}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

const CAMPOS = ['venta', 'descuentos', 'envio_cobrado', 'comision', 'envio_tienda', 'impuestos', 'deb_cred', 'costo', 'packaging', 'neto'] as const;
type Totales = Record<(typeof CAMPOS)[number], number> & { ventas: number; unidades: number };

function sumar(vs: VentaTienda[]): Totales {
  const t = Object.fromEntries(CAMPOS.map((k) => [k, 0])) as Totales;
  for (const v of vs) for (const k of CAMPOS) t[k] += v[k];
  t.ventas = vs.length;
  t.unidades = vs.reduce((s, v) => s + v.unidades, 0);
  return t;
}

// Comisión de cobro abierta por concepto (31-dic-2026, Juampi: ver aparte el % de MP y el de las cuotas). La suma de
// los montos da t.comision. `base` = lo cobrado por ese medio (venta + envío, sin IVA lo facturado): el % del medio
// es monto ÷ base. Las filas de Mercado Pago anteriores al desglose van enteras a `mpSinAbrir`.
function abrirComision(vs: VentaTienda[]) {
  const c = { mp: 0, cuotas: 0, cupon: 0, mpSinAbrir: 0, gocuotas: 0, transferencia: 0, local: 0, otros: 0,
    baseMp: 0, baseMpSinAbrir: 0, baseGocuotas: 0, baseTransferencia: 0, baseLocal: 0 };
  const porCuotas = new Map<number, { cuotas: number; ventas: number; base: number; mp: number; costo: number }>();
  for (const v of vs) {
    const base = v.venta + v.envio_cobrado;
    if (v.pago === 'mercadopago') {
      if (v.com_cuotas == null) {
        c.mpSinAbrir += v.comision;
        c.baseMpSinAbrir += base;
        continue;
      }
      const cupon = v.com_cupon ?? 0;
      const mp = v.comision - v.com_cuotas - cupon;
      c.mp += mp;
      c.cuotas += v.com_cuotas;
      c.cupon += cupon;
      c.baseMp += base;
      const n = v.cuotas ?? 1;
      const g = porCuotas.get(n) ?? { cuotas: n, ventas: 0, base: 0, mp: 0, costo: 0 };
      g.ventas++;
      g.base += base;
      g.mp += mp;
      g.costo += v.com_cuotas;
      porCuotas.set(n, g);
    } else if (v.pago === 'gocuotas') {
      c.gocuotas += v.comision;
      c.baseGocuotas += base;
    } else if (v.pago === 'transferencia' || v.pago === 'local-transferencia') {
      c.transferencia += v.comision;
      c.baseTransferencia += base;
    } else if (v.pago === 'local-tarjeta') {
      c.local += v.comision;
      c.baseLocal += base;
    } else c.otros += v.comision;
  }
  return { ...c, porCuotas: [...porCuotas.values()].sort((a, b) => a.cuotas - b.cuotas) };
}

// Honorario de Machado (ads manager): 2% de (venta online de Empretienda + venta de Shopify, con IVA, − toda la pauta).
// Es la cuenta de su planilla. De la pauta se tiene Meta (tienda y Shopify), Google y TikTok; faltan email y MP Ads.
const MACHADO_TASA = 0.02;
const IVA = 1.21;
const cobrado = (v: VentaTienda) => (v.facturada ? (v.venta + v.envio_cobrado) * IVA : v.venta + v.envio_cobrado);

// ROAS = facturación ÷ inversión; CPA = inversión por venta; TACOS = inversión ÷ facturación (todo sin IVA).
function indicadores(t: Totales, pauta: number, machado: number, adicionales: number) {
  const ganancia = t.neto - pauta - machado - adicionales;
  return {
    pauta,
    machado,
    adicionales,
    ganancia,
    margen: t.venta ? ganancia / t.venta : null,
    roas: pauta ? t.venta / pauta : null,
    cpa: t.ventas && pauta ? pauta / t.ventas : null,
    tacos: t.venta ? pauta / t.venta : null,
    ticket: t.ventas ? t.venta / t.ventas : null,
  };
}

// Análisis variable por canal: la Ganancia resta solo lo que se mueve con la venta (pauta, Machado y adicionales
// variables). Los costos fijos (Doppler, Manychat, Empretienda, Titanpush, envíos manuales de OCA, sueldos, alquiler…)
// no entran: van a la cuenta general de la empresa. Igual se devuelven aparte (`aparte`, `resultado`).
const esFijo = (c: CostoAdicional) => c.tipo === 'fijo';

// Costos adicionales (sueldos, alquiler, apps…) cargados en la pantalla de costos para la tienda o el local.
function resumen(ventas: VentaTienda[], ads: { fecha: string; meta: number; google: number; total: number; tiktok: number }[], desde: string, hasta: string, conPauta: boolean, machadoDia: Map<string, number>, todos: CostoAdicional[]) {
  const costos = todos.filter((c) => !esFijo(c));
  const aparteCostos = todos.filter(esFijo);
  const vs = ventas.filter((v) => v.fecha >= desde && v.fecha <= hasta);
  const pautaDia = new Map(ads.map((a) => [a.fecha, conPauta ? a.total : 0]));
  const dias = listaDias(desde, hasta).map((fecha) => {
    const t = sumar(vs.filter((v) => v.fecha === fecha));
    const pauta = pautaDia.get(fecha) ?? 0;
    const otros = costos.map((c) => adicionalDelDia(c, fecha, { venta: t.venta, pauta, ordenes: t.ventas }));
    return { fecha, ...t, otros, ...indicadores(t, pauta, conPauta ? machadoDia.get(fecha) ?? 0 : 0, otros.reduce((a, b) => a + b, 0)) };
  });
  const t = sumar(vs);
  const pauta = dias.reduce((s, d) => s + d.pauta, 0);
  const machado = dias.reduce((s, d) => s + d.machado, 0);
  const otros = costos.map((c, i) => ({ ...c, total: dias.reduce((s, d) => s + d.otros[i], 0) })).filter((c) => c.total);
  const adicionales = otros.reduce((s, c) => s + c.total, 0);
  // los fijos, sumados por nombre (Titanpush tiene una fila por cada precio)
  const porNombre = new Map<string, number>();
  for (const c of aparteCostos) {
    const total = dias.reduce((s, d) => s + adicionalDelDia(c, d.fecha, { venta: d.venta, pauta: d.pauta, ordenes: d.ventas }), 0);
    if (total) porNombre.set(c.nombre, (porNombre.get(c.nombre) ?? 0) + total);
  }
  const aparte = [...porNombre].map(([nombre, total]) => ({ nombre, total }));
  const enRango = ads.filter((a) => conPauta && a.fecha >= desde && a.fecha <= hasta);
  const meta = enRango.reduce((s, a) => s + a.meta, 0);
  const googleAds = enRango.reduce((s, a) => s + a.google, 0);
  const tiktok = enRango.reduce((s, a) => s + a.tiktok, 0);
  const ind = indicadores(t, pauta, machado, adicionales);
  const resultado = ind.ganancia - aparte.reduce((s, c) => s + c.total, 0);
  return { total: { ...t, ...ind, otros, aparte, resultado, meta, google: googleAds, tiktok, sinCosto: vs.reduce((s, v) => s + v.sin_costo, 0),
    conCosto: margenConCosto(vs.map((v) => ({ venta: v.venta, neto: v.neto, sinCosto: v.sin_costo > 0 })), t.venta, t.neto, ind.ganancia), sinComision: vs.filter((v) => v.sin_comision).length,
    comisiones: abrirComision(vs) }, dias, ventas: vs };
}

async function obtener(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const dia = /^\d{4}-\d{2}-\d{2}$/;
    const [desde, hasta] = dia.test(q.get('desde') ?? '') && dia.test(q.get('hasta') ?? '') ? [q.get('desde')!, q.get('hasta')!] : rango(q.get('periodo'));
    const canal = q.get('canal') === 'local' ? 'local' : q.get('canal') === 'todo' ? 'todo' : 'online';
    const largo = listaDias(desde, hasta).length;
    const finAnt = new Date(`${desde}T12:00:00Z`);
    finAnt.setUTCDate(finAnt.getUTCDate() - 1);
    const iniAnt = new Date(finAnt);
    iniAnt.setUTCDate(iniAnt.getUTCDate() - (largo - 1));
    const [desdeAnt, hastaAnt] = [iniAnt.toISOString().slice(0, 10), finAnt.toISOString().slice(0, 10)];

    const [{ actualizado, ventas: todas, ads, fotos }, adicionales] = await Promise.all([getRentabilidadTienda(), getCostosAdicionales()]);
    const costos = adicionales.filter((c) => (canal === 'todo' ? c.canal === 'tienda' || c.canal === 'local' : c.canal === (canal === 'online' ? 'tienda' : 'local')));
    const ventas = canal === 'todo' ? todas : todas.filter((v) => v.canal === canal);
    const conPauta = canal !== 'local';
    const primerDia = todas.reduce((m, v) => (v.fecha < m ? v.fecha : m), '9999-12-31');

    // Machado por día (los dos períodos): sobre la venta online, aunque se mire el canal "todo".
    const machadoDia = new Map<string, number>();
    let machadoInfo: { shopify: number; metaShopify: number; motivo?: string } = { shopify: 0, metaShopify: 0 };
    if (conPauta) {
      try {
        const { shopify, metaShopify } = await getShopifyParaMachado(desdeAnt, hasta);
        const adsDia = new Map(ads.map((a) => [a.fecha, a.total]));
        for (const fecha of listaDias(desdeAnt, hasta)) {
          const online = todas.filter((v) => v.canal === 'online' && v.fecha === fecha).reduce((s, v) => s + cobrado(v), 0);
          const base = online + (shopify.get(fecha) ?? 0) - (adsDia.get(fecha) ?? 0) - (metaShopify.get(fecha) ?? 0);
          machadoDia.set(fecha, base * MACHADO_TASA);
          if (fecha >= desde) {
            machadoInfo.shopify += shopify.get(fecha) ?? 0;
            machadoInfo.metaShopify += metaShopify.get(fecha) ?? 0;
          }
        }
      } catch (e) {
        machadoInfo = { shopify: 0, metaShopify: 0, motivo: e instanceof Error ? e.message : String(e) };
      }
    }
    const actual = resumen(ventas, ads, desde, hasta, conPauta, machadoDia, costos);
    const anterior = desdeAnt >= primerDia ? resumen(ventas, ads, desdeAnt, hastaAnt, conPauta, machadoDia, costos).total : null;

    // Por producto: el costo y el neto de cada venta se reparten entre sus productos según el precio.
    const porProducto = new Map<string, { id: string; nombre: string; foto: string | null; link: string | null; unidades: number; venta: number; costo: number; neto: number; ventas: number }>();
    for (const v of actual.ventas) {
      const bruto = v.productos.reduce((s, p) => s + p.p * p.q, 0) || 1;
      for (const p of v.productos) {
        const parte = (p.p * p.q) / bruto;
        const x = porProducto.get(p.id) ?? { id: p.id, nombre: p.n, foto: fotos.get(p.id)?.foto ?? null, link: fotos.get(p.id)?.link ?? null, unidades: 0, venta: 0, costo: 0, neto: 0, ventas: 0 };
        x.unidades += p.q;
        x.venta += v.venta * parte;
        x.costo += (v.costo + v.packaging) * parte;
        x.neto += v.neto * parte;
        x.ventas += 1;
        porProducto.set(p.id, x);
      }
    }
    const agrupar = (clave: (v: VentaTienda) => string) => {
      const m = new Map<string, VentaTienda[]>();
      for (const v of actual.ventas) m.set(clave(v), [...(m.get(clave(v)) ?? []), v]);
      return [...m.entries()].map(([nombre, vs]) => ({ nombre, ...sumar(vs) })).sort((a, b) => b.venta - a.venta);
    };

    return Response.json({
      desde,
      hasta,
      canal,
      actualizado,
      total: { ...actual.total, machadoShopify: machadoInfo.shopify, machadoMetaShopify: machadoInfo.metaShopify, machadoMotivo: machadoInfo.motivo ?? null },
      anterior: anterior && { ...anterior, desde: desdeAnt, hasta: hastaAnt },
      serie: actual.dias,
      productos: [...porProducto.values()].sort((a, b) => b.venta - a.venta),
      pagos: agrupar((v) => v.pago),
      envios: agrupar((v) => v.envio || 'Sin envío'),
      ventas: [...actual.ventas]
        .sort((a, b) => (b.creada || b.fecha).localeCompare(a.creada || a.fecha))
        .map((v) => ({ ...v, productos: v.productos.map((p) => ({ ...p, foto: fotos.get(p.id)?.foto ?? null })) })),
    });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = conCache(obtener, 300);
