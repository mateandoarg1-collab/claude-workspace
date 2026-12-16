// Convierte a H.264 (lo único que la tele Samsung reproduce en la web) los videos que Nacho sube en otro formato
// (los iPhone graban en HEVC). Mantiene el orden: el nombre nuevo lleva la fecha de subida original.
// Uso: BLOB_READ_WRITE_TOKEN=... node scripts/convertir.mjs   (necesita ffmpeg y ffprobe)
import { list, put, del } from '@vercel/blob';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { blobs } = await list({ prefix: 'videos/', limit: 1000 });
const tmp = mkdtempSync(join(tmpdir(), 'pantalla-'));
let n = 0;
try {
  for (const b of blobs) {
    const nombre = b.pathname.slice('videos/'.length);
    if (/\.(jpe?g|png|webp|gif)$/i.test(nombre)) continue;
    if (nombre.startsWith('h264_')) continue; // ya convertido
    const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt', '-of', 'csv=p=0', b.url]).toString().trim();
    const [codec, pix] = info.split(',');
    if (codec === 'h264' && pix === 'yuv420p') continue;
    console.log(`Convirtiendo ${nombre} (${codec} ${pix}, ${(b.size / 1048576).toFixed(0)} MB)`);
    const ent = join(tmp, 'in'), sal = join(tmp, 'out.mp4');
    writeFileSync(ent, Buffer.from(await (await fetch(b.url)).arrayBuffer()));
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', ent,
      '-vf', "scale='if(gt(iw,ih),1920,1080)':'if(gt(iw,ih),1080,1920)':force_original_aspect_ratio=decrease,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-profile:v', 'high', '-level', '4.1',
      '-an', '-movflags', '+faststart', sal]);
    const base = nombre.replace(/\.[^.]+$/, '');
    const nuevo = `videos/h264_${new Date(b.uploadedAt).getTime()}_${base}.mp4`;
    const r = await put(nuevo, readFileSync(sal), { access: 'public', contentType: 'video/mp4', addRandomSuffix: false, allowOverwrite: true });
    await del(b.url);
    console.log(`  listo → ${r.pathname} (${(readFileSync(sal).length / 1048576).toFixed(0)} MB)`);
    n++;
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`Convertidos: ${n}`);
