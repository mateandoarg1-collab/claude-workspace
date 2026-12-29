// Prepara la versión "continua" de cada video/foto: todos con formato IDÉNTICO y fragmentados, para que la tele
// los pegue uno atrás del otro en una sola reproducción (sin el negro de cambiar de archivo).
// Salida: continuo1/<carpeta>/<archivo>.mp4 y su primer cuadro en .jpg. Borra las que ya no tienen original.
// Uso: BLOB_READ_WRITE_TOKEN=... node scripts/continuo.mjs   (después de convertir.mjs)
import { list, put, del } from '@vercel/blob';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codificar, poster } from './codificar.mjs';

const RAIZ = 'continuo1/';
const todos = async prefix => { const r = []; let cursor; do { const p = await list({ prefix, limit: 1000, cursor }); r.push(...p.blobs); cursor = p.hasMore ? p.cursor : null; } while (cursor); return r; };
const originales = [...await todos('videos/'), ...await todos('palermo/'), ...await todos('mostrador/')];
const hechos = await todos(RAIZ);
const ya = new Set(hechos.map(b => b.pathname));
const validos = new Set();
const tmp = mkdtempSync(join(tmpdir(), 'continuo-'));
let n = 0, fallos = 0;
try {
  for (const b of originales) {
    const mp4 = `${RAIZ}${b.pathname}.mp4`, jpg = `${RAIZ}${b.pathname}.jpg`;
    validos.add(mp4); validos.add(jpg);
    if (ya.has(mp4) && ya.has(jpg)) continue;
    try {
      const ent = join(tmp, 'in'), sal = join(tmp, 'out.mp4'), img = join(tmp, 'out.jpg');
      writeFileSync(ent, Buffer.from(await (await fetch(b.url)).arrayBuffer()));
      await codificar(ent, sal, /\.(jpe?g|png|webp|gif)$/i.test(b.pathname), b.pathname.startsWith('mostrador/'));
      await poster(sal, img);
      const op = { access: 'public', addRandomSuffix: false, allowOverwrite: true };
      await put(jpg, readFileSync(img), { ...op, contentType: 'image/jpeg' });
      await put(mp4, readFileSync(sal), { ...op, contentType: 'video/mp4' });
      console.log('listo', mp4); n++;
    } catch (e) { fallos++; console.error('falló', b.pathname, e.message.slice(0, 300)); }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
// Solo se borran copias generadas acá cuyo original ya no está
const sobran = hechos.filter(b => !validos.has(b.pathname));
if (sobran.length) await del(sobran.map(b => b.url));
console.log(`Continuos: ${n} nuevos, ${sobran.length} borrados, ${fallos} con error`);
