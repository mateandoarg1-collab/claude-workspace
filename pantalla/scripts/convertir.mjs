// Convierte a H.264 (lo único que la tele Samsung reproduce en la web) los videos que Nacho sube en otro formato
// (los iPhone graban en HEVC). Mantiene el orden: el nombre nuevo lleva la fecha de subida original.
// Uso: BLOB_READ_WRITE_TOKEN=... node scripts/convertir.mjs   (necesita ffmpeg y ffprobe)
import { list, put, del } from '@vercel/blob';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Una carpeta por local: MDP = videos/, Palermo = palermo/, mostrador de MDP (horizontal) = mostrador/
const blobs = [];
for (const prefix of ['videos/', 'palermo/', 'mostrador/']) blobs.push(...(await list({ prefix, limit: 1000 })).blobs);
const tmp = mkdtempSync(join(tmpdir(), 'pantalla-'));
let n = 0;
try {
  for (const b of blobs) {
    const carpeta = b.pathname.slice(0, b.pathname.indexOf('/') + 1);
    const nombre = b.pathname.slice(carpeta.length);
    if (/\.(jpe?g|png|webp|gif)$/i.test(nombre)) continue;
    if (nombre.startsWith('v720_')) continue; // ya convertido a 720p
    // La tele (Tizen 7, reproductor web) solo pasa fluido H.264 de hasta 720x1280: 1080x1920 va en cámara lenta
    const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,width,height', '-of', 'csv=p=0', b.url]).toString().trim();
    const [codec, w, h, pix] = info.split(',');
    if (codec === 'h264' && pix === 'yuv420p' && Math.max(+w, +h) <= 1280) continue;
    console.log(`Convirtiendo ${nombre} (${codec} ${pix}, ${(b.size / 1048576).toFixed(0)} MB)`);
    const ent = join(tmp, 'in'), sal = join(tmp, 'out.mp4');
    writeFileSync(ent, Buffer.from(await (await fetch(b.url)).arrayBuffer()));
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', ent,
      '-vf', "scale='if(gt(iw,ih),1280,720)':'if(gt(iw,ih),720,1280)':force_original_aspect_ratio=decrease,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-r', '30', '-profile:v', 'main', '-level', '3.1', '-maxrate', '4M', '-bufsize', '8M',
      '-an', '-movflags', '+faststart', sal]);
    const m = nombre.match(/^h264_(\d+)_(.*)$/);
    const ts = m ? m[1] : new Date(b.uploadedAt).getTime();
    const base = (m ? m[2] : nombre).replace(/\.[^.]+$/, '');
    const nuevo = `${carpeta}v720_${ts}_${base}.mp4`;
    const r = await put(nuevo, readFileSync(sal), { access: 'public', contentType: 'video/mp4', addRandomSuffix: false, allowOverwrite: true });
    await del(b.url);
    console.log(`  listo → ${r.pathname} (${(readFileSync(sal).length / 1048576).toFixed(0)} MB)`);
    n++;
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`Convertidos: ${n}`);
