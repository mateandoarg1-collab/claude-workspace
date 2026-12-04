import { google } from 'googleapis';
import { getAuth } from './sheets';
import { getCostosAdicionales } from './costosMeli';
import { CANALES } from './costosAdicionales';

// Costos fijos del mes (Juampi, 4-dic-2026), para /costos-fijos: lo que NO restan las rentabilidades por canal.
//  - Sueldos: de la planilla de liquidación de cada mes (una planilla por mes, la arma Mauro). Se registran en la
//    pestaña sueldos_planillas de MATEANDO MAYORISTA 2026: mes (YYYY-MM) | id de la planilla. Se toma la pestaña
//    «Liquidación …»: Total a pagar (Sueldo+Aguinaldo) + Diferencial aumento. Si el mes no tiene planilla, se usa la
//    última cargada como estimado.
//  - Otros fijos: los «fijo» de costos_adicionales (se cargan en Rentabilidad MeLi/Tienda → Costos), prorrateados por
//    los días del mes en que rigen. Los que empiezan con «Sueldo» no se suman: ya están en la planilla de sueldos.

const MAYORISTA = '1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI';
const TAB = 'sueldos_planillas';
const sheets = () => google.sheets({ version: 'v4', auth: getAuth() });

const plata = (x: unknown) => {
  const t = String(x ?? '').replace(/[$\s]/g, '');
  if (!t || t === '-') return 0;
  // «$4,500,000.00» (formato EE.UU. de la planilla) o «$4.500.000,00»
  if (/,\d{2}$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.')) || 0;
  return Number(t.replace(/,/g, '')) || 0;
};

export async function planillasSueldos(): Promise<{ mes: string; id: string }[]> {
  const r = await sheets().spreadsheets.values.get({ spreadsheetId: MAYORISTA, range: `${TAB}!A2:B` }).catch(() => null);
  return (r?.data.values ?? []).map((f) => ({ mes: String(f[0] ?? '').trim(), id: String(f[1] ?? '').trim() })).filter((p) => /^\d{4}-\d{2}$/.test(p.mes) && p.id);
}

export async function registrarPlanilla(mes: string, id: string) {
  const s = sheets();
  const info = await s.spreadsheets.get({ spreadsheetId: MAYORISTA, fields: 'sheets.properties.title' });
  if (!info.data.sheets?.some((h) => h.properties?.title === TAB)) {
    await s.spreadsheets.batchUpdate({ spreadsheetId: MAYORISTA, requestBody: { requests: [{ addSheet: { properties: { title: TAB } } }] } });
  }
  const lista = (await planillasSueldos()).filter((p) => p.mes !== mes);
  lista.push({ mes, id });
  lista.sort((a, b) => a.mes.localeCompare(b.mes));
  await s.spreadsheets.values.update({
    spreadsheetId: MAYORISTA, range: `${TAB}!A1`, valueInputOption: 'RAW',
    requestBody: { values: [['mes', 'planilla'], ...lista.map((p) => [p.mes, p.id])] },
  });
}

export type GrupoSueldos = { grupo: string; personas: number; total: number };

// Lee la pestaña «Liquidación …» de una planilla de sueldos y devuelve los totales por grupo (sin nombres).
export async function leerSueldos(id: string) {
  const s = sheets();
  const info = await s.spreadsheets.get({ spreadsheetId: id, fields: 'properties.title,sheets.properties.title' });
  const tab = info.data.sheets?.map((h) => String(h.properties?.title ?? '')).find((t) => /^liquidaci/i.test(t));
  if (!tab) throw new Error('La planilla de sueldos no tiene una pestaña «Liquidación…»');
  const filas = (await s.spreadsheets.values.get({ spreadsheetId: id, range: `'${tab}'!A1:AD200` })).data.values ?? [];
  const h = filas.findIndex((f) => String(f[0] ?? '').trim().toLowerCase() === 'nombre');
  if (h < 0) throw new Error('No encontré la fila de títulos («Nombre») en la liquidación');
  const cab = filas[h].map((c) => String(c ?? '').toLowerCase());
  const col = (re: RegExp) => cab.findIndex((c) => re.test(c));
  const cTipo = col(/^tipo/), cTotal = col(/total a pagar/), cReal = col(/total real/), cDif = col(/diferencial/), cBlanco = col(/liquidaci[oó]n en blanco/);
  const grupos = new Map<string, GrupoSueldos>();
  let diferencial = 0;
  for (const f of filas.slice(h + 1)) {
    const nombre = String(f[0] ?? '').trim();
    if (!nombre) break; // la tabla termina en la primera fila sin nombre (abajo están los criterios)
    const tipo = String(f[cTipo] ?? '').toLowerCase();
    const total = plata(f[cTotal]) || plata(f[cReal]);
    const dif = cDif >= 0 ? plata(f[cDif]) : 0;
    if (!total && !dif) continue;
    // Quien cobra parte por recibo es empleado aunque la planilla diga «Freelance» (Débora, Juampi 4-dic-2026).
    const enBlanco = cBlanco >= 0 && plata(f[cBlanco]) > 0;
    const grupo = tipo.includes('socio') ? 'Retiro de socios' : !enBlanco && (!tipo || tipo.includes('freelance')) ? 'Freelance' : 'Empleados';
    const g = grupos.get(grupo) ?? { grupo, personas: 0, total: 0 };
    g.personas++;
    g.total += total + dif;
    diferencial += dif;
    grupos.set(grupo, g);
  }
  const orden = ['Empleados', 'Freelance', 'Retiro de socios'];
  return { titulo: String(info.data.properties?.title ?? ''), grupos: [...grupos.values()].sort((a, b) => orden.indexOf(a.grupo) - orden.indexOf(b.grupo)), diferencial };
}

const diasDelMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();

export async function costosFijosDelMes(mes: string) {
  const [planillas, adicionales] = await Promise.all([planillasSueldos(), getCostosAdicionales()]);
  const exacta = planillas.find((p) => p.mes === mes);
  const previa = [...planillas].reverse().find((p) => p.mes < mes);
  const fuente = exacta ?? previa ?? null;
  const sueldos = fuente ? await leerSueldos(fuente.id) : null;

  const dias = diasDelMes(mes);
  const ini = `${mes}-01`, fin = `${mes}-${String(dias).padStart(2, '0')}`;
  const otros = adicionales
    .filter((c) => c.tipo === 'fijo' && (!c.desde || c.desde <= fin) && (!c.hasta || c.hasta >= ini))
    .map((c) => {
      const d = c.desde && c.desde > ini ? c.desde : ini;
      const h = c.hasta && c.hasta < fin ? c.hasta : fin;
      const activos = Math.round((Date.parse(`${h}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5) + 1;
      const enSueldos = /^sueldo/i.test(c.nombre);
      return { nombre: c.nombre, canal: CANALES[c.canal], mensual: c.monto, monto: (c.monto * activos) / dias, parcial: activos < dias, enSueldos };
    })
    // Un mismo costo con dos precios en el mes (Titanpush) va en una sola línea.
    .reduce((acc, o) => {
      const y = acc.find((x) => x.nombre === o.nombre);
      if (y) { y.monto += o.monto; y.mensual = Math.max(y.mensual, o.mensual); y.parcial = false; } else acc.push({ ...o });
      return acc;
    }, [] as { nombre: string; canal: string; mensual: number; monto: number; parcial: boolean; enSueldos: boolean }[])
    .sort((a, b) => b.monto - a.monto);

  const totalSueldos = sueldos?.grupos.reduce((s, g) => s + g.total, 0) ?? 0;
  // Alquileres (Juampi, 4-dic): alquiler, expensas, servicios, ABL y AySA de local, depósitos y depto, juntos.
  const esAlquiler = (n: string) => /alquiler|expensas|servicios|\babl\b|aysa/i.test(n);
  const alquileres = otros.filter((o) => !o.enSueldos && esAlquiler(o.nombre));
  const resto = otros.filter((o) => o.enSueldos || !esAlquiler(o.nombre));
  const totalAlquileres = alquileres.reduce((s, o) => s + o.monto, 0);
  const totalOtros = resto.filter((o) => !o.enSueldos).reduce((s, o) => s + o.monto, 0);
  return {
    mes,
    sueldos: sueldos && { ...sueldos, mes: fuente!.mes, estimado: !exacta, link: `https://docs.google.com/spreadsheets/d/${fuente!.id}` },
    alquileres, otros: resto, totalSueldos, totalAlquileres, totalOtros, total: totalSueldos + totalAlquileres + totalOtros,
    planillas: planillas.map((p) => p.mes),
  };
}
