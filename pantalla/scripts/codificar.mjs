import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
// Mismos parámetros para todo: si cambia algo acá, cambiar también la carpeta continuoN/ para regenerar todos.
// Negro (o fundido a negro) al principio o al final del video: se recorta, hasta 2 s por punta.
export async function puntas(ent) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', ent, '-an', '-vf', 'fps=30,blackdetect=d=0.03:pic_th=0.97:pix_th=0.08', '-f', 'null', '-'], { maxBuffer: 1 << 26 });
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration:format=duration', '-of', 'csv=p=0', ent]);
  const total = Math.min(...stdout.split(/\s+/).map(parseFloat).filter(x => x > 0));
  let desde = 0, hasta = total;
  for (const m of stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)) {
    const [a, b] = [+m[1], +m[2]];
    if (a < 0.05) desde = Math.min(b, 2);
    if (b > total - 0.1) hasta = Math.max(a, total - 2);
  }
  return hasta - desde > 1 ? { desde, hasta, total } : { desde: 0, hasta: total, total };
}
async function esVertical(ent) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', ent]);
  const s = JSON.parse(stdout).streams[0], giro = Math.abs((s.side_data_list || []).find(x => x.rotation)?.rotation || 0);
  return giro % 180 === 90 ? s.width > s.height : s.height > s.width;
}
// horizontal: para el mostrador (1280x720). Un video vertical ahí va entero, con el fondo desenfocado del mismo video.
export async function codificar(ent, sal, foto, horizontal = false) {
  const [W, H] = horizontal ? [1280, 720] : [720, 1280];
  const llenar = `scale=${W}:${H}:force_original_aspect_ratio=increase:out_range=tv:out_color_matrix=bt709,crop=${W}:${H},setsar=1`;
  const cuadro = horizontal && await esVertical(ent)
    ? `split[a][b];[a]${llenar},boxblur=30:2[f];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:out_range=tv:out_color_matrix=bt709,setsar=1[e];[f][e]overlay=(W-w)/2:(H-h)/2` : llenar;
  const p = foto ? null : await puntas(ent);
  const corte = !p ? '' : `trim=${p.desde.toFixed(3)}:${(p.hasta < p.total ? p.hasta - 0.01 : p.total + 1).toFixed(3)},setpts=PTS-STARTPTS,`;
  await run('ffmpeg', ['-y', '-v', 'error', ...(foto ? ['-loop', '1', '-framerate', '30', '-t', '10'] : []), '-i', ent,
  '-map', '0:v:0', '-vf', 'fps=30,' + corte + cuadro + ',format=yuv420p',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-profile:v', 'main', '-level', '3.1', '-maxrate', '4M', '-bufsize', '8M',
  '-bf', '0', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-video_track_timescale', '30000',
  '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-map_metadata', '-1',
  '-an', '-movflags', '+frag_keyframe+empty_moov+default_base_moof', sal]);
  return p;
}
export const poster = (ent, sal) => run('ffmpeg', ['-y', '-v', 'error', '-i', ent, '-frames:v', '1', '-q:v', '4', sal]);
