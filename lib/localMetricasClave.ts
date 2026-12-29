import { scryptSync, timingSafeEqual } from 'node:crypto';

// Claves de Métricas de la caja del local (Juampi, 28-dic-2026: «quiero una contraseña mía que no se me cierre»):
//  - LOCAL_METRICAS_CLAVE: la del equipo (Mauro). La caja la pide cada vez y nunca la guarda.
//  - LOCAL_METRICAS_CLAVE_DUENO: la de Juampi (la carga él con scripts/clave-dueno.sh). Al entrar con ella el servidor
//    devuelve un pase, y la caja lo guarda SOLO si él dice que el equipo es suyo. En el equipo queda el pase, nunca la
//    clave. Al cambiar la clave de dueño, los pases viejos dejan de servir en todos los equipos.
const huella = (t: string) => scryptSync(t.normalize('NFC').trim(), 'mateando-local-metricas', 32, { N: 4096 });
const igual = (a: string, b: string) => timingSafeEqual(huella(a), huella(b));
export const paseDueno = (clave: string) => `dueno-${huella(clave).toString('hex')}`;

// Un encabezado HTTP solo lleva ASCII: si la clave tiene otros caracteres, la caja la manda como «u8:» + encodeURIComponent.
const leer = (t: string) => { if (!t.startsWith('u8:')) return t; try { return decodeURIComponent(t.slice(3)); } catch { return ''; } };

/** null = clave incorrecta. `dueno` trae el pase cuando entró Juampi (con su clave o con el pase). */
export function revisarClave(recibida: string | null, equipo = process.env.LOCAL_METRICAS_CLAVE, dueno = process.env.LOCAL_METRICAS_CLAVE_DUENO): { dueno?: string } | null {
  recibida = leer(recibida ?? '');
  if (!recibida.trim()) return null;
  if (dueno) {
    const pase = paseDueno(dueno);
    if (recibida === pase || igual(recibida, dueno)) return { dueno: pase };
  }
  return equipo && igual(recibida, equipo) ? {} : null;
}
