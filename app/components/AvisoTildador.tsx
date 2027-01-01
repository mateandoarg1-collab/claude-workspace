'use client';

import { useEffect, useState } from 'react';

type Estado = { revision: string; ultimoTildado: string; estado: string; resumen: string; pendientes: number | null; sesionVencida?: boolean; ingreso?: string };

const hace = (iso: string, ahora: number) => {
  if (!iso) return 'nunca';
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `hace ${h} h${min % 60 && h < 6 ? ` ${min % 60} min` : ''}` : `hace ${Math.floor(h / 24)} días`;
};

// En el iPhone el botón abre Chrome directo: en la ventana de Safari que abre el panel la página no le cargaba a Juampi
// (1-ene-2027) y el celular queda reconocido (sin PIN) en Chrome. Si el panel ya está en Chrome, link común.
const enChrome = (url: string) => (/iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS/.test(navigator.userAgent) ? url.replace(/^https:/, 'googlechromes:') : url);

// Aviso para Machado y el equipo: si el tildador de comprobantes (servidor de DonWeb, cada 5 min) está andando.
// Rojo si la última revisión tiene más de 30 min o terminó con error.
export default function AvisoTildador() {
  const [e, setE] = useState<Estado | null>(null);
  const [ahora] = useState(() => Date.now());
  useEffect(() => {
    // Si Sheets frena la lectura (cuota por minuto al abrir el panel) reintenta a los 20 s; después, cada 2 min.
    let vivo = true;
    let t: ReturnType<typeof setTimeout>;
    const leer = () =>
      fetch('/api/tildador', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (!vivo) return;
          if (!d.error) setE(d);
          t = setTimeout(leer, d.error ? 20000 : 120000);
        })
        .catch(() => vivo && (t = setTimeout(leer, 20000)));
    leer();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, []);
  if (!e) return null;
  if (e.sesionVencida)
    return (
      <div className="rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-3 text-sm">
        <div className="font-bold text-rose-300 text-base">🚨 FALLÓ SESIÓN EMPRETIENDA, NO ESTAMOS TILDANDO COMPROBANTES!</div>
        <div className="text-rose-200/80 mt-0.5">
          {e.ingreso ? 'Iniciá sesión de nuevo desde acá.' : <>Abrí la Terminal y escribí <b>loginempre</b> para iniciar sesión de nuevo.</>} Último tildado{' '}
          {hace(e.ultimoTildado, ahora)}.
        </div>
        {e.ingreso ? (
          <a href={enChrome(e.ingreso)} target={enChrome(e.ingreso) === e.ingreso ? '_blank' : undefined} rel="noopener noreferrer" className="mt-3 block w-full sm:w-auto sm:inline-block rounded-lg bg-rose-600 px-5 py-3 text-center text-base font-bold text-white active:bg-rose-700">
            Iniciar sesión
          </a>
        ) : null}
      </div>
    );
  const minRev = e.revision ? (ahora - Date.parse(e.revision)) / 60000 : Infinity;
  const mal = e.estado === 'error' || minRev > 30;
  return (
    <div className={`flex items-center gap-x-4 gap-y-1 flex-wrap rounded-xl border px-4 py-2.5 text-sm ${mal ? 'border-rose-800/60 bg-rose-950/30' : 'border-slate-800 bg-slate-900'}`}>
      <span className={`font-semibold ${mal ? 'text-rose-300' : 'text-emerald-300'}`}>🧾 Comprobantes</span>
      <span>
        Último tildado <b>{hace(e.ultimoTildado, ahora)}</b>
      </span>
      <span className={mal ? 'text-rose-300' : 'text-slate-400'}>
        {mal ? (e.estado === 'error' ? `La última revisión falló (${hace(e.revision, ahora)})` : `Sin revisar ${hace(e.revision, ahora)}`) : `Revisado ${hace(e.revision, ahora)}`}
      </span>
      {e.pendientes ? <span className="text-xs text-slate-500">{e.pendientes} {e.pendientes === 1 ? 'orden esperando' : 'órdenes esperando'} el pago</span> : null}
    </div>
  );
}
