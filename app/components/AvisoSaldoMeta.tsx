'use client';

import { useEffect, useState } from 'react';

type Cuenta = { id: string; nombre: string; saldo: number; gastoDia?: number; horas?: number | null };

// Aviso arriba del dashboard cuando a una cuenta PREPAGA de Meta Ads (hoy MATEANDO 3 MP) le quedan menos de $300.000
// (Juampi, 1-dic-2026) o menos de 1 día de su gasto promedio (2-dic). Va en el encabezado de todas las páginas.
// Si todas tienen saldo, no muestra nada. ?umbralMeta=… en la URL lo prueba con otro monto.
export default function AvisoSaldoMeta() {
  const [d, setD] = useState<{ cuentas: Cuenta[]; umbral: number } | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch('/api/meta/saldo')
      .then((r) => r.json())
      .then((j) => vivo && !j.error && setD(j))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  if (!d) return null;
  const prueba = Number(new URLSearchParams(window.location.search).get('umbralMeta'));
  const umbral = prueba > 0 ? prueba : d.umbral;
  const bajas = d.cuentas.filter((c) => c.saldo < umbral || (c.gastoDia ? c.saldo < c.gastoDia : false));
  if (!bajas.length) return null;
  const plata = (n: number) => '$' + Math.round(n).toLocaleString('es-AR');
  return (
    <div role="alert" className="flex items-center gap-x-4 gap-y-1 flex-wrap rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-3">
      <span className="text-lg font-bold text-rose-200">⚠️ CARGAR SALDO EN META</span>
      {bajas.map((c) => (
        <span key={c.id} className="text-sm text-rose-100">
          {c.nombre}: <b className="tabular-nums">{plata(c.saldo)}</b> disponibles
          {c.horas != null && <> · alcanza para <b>~{c.horas < 48 ? `${c.horas} h` : `${Math.round(c.horas / 24)} días`}</b> (gasta {plata(c.gastoDia ?? 0)}/día)</>}
        </span>
      ))}
    </div>
  );
}
