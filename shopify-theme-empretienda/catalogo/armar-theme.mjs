// Vuelca las listas de Empretienda en los archivos del theme (no toca ninguna tienda):
//   templates/index.json     cada fila de la home recibe su lista fija de productos
//   templates/search.json    un bloque por categoría + "todos" (para el buscador)
//   snippets/emp-cats-*.liquid   menú de categorías (escritorio y celular)
//
//   node armar-theme.mjs <listas.json> <orden-productos.json> <carpeta-del-theme>
import { readFileSync, writeFileSync } from 'fs';
const [, , rutaListas, rutaOrden, theme] = process.argv;
if (!rutaListas || !rutaOrden || !theme) { console.error('uso: node armar-theme.mjs listas.json orden-productos.json carpeta-theme'); process.exit(1); }
const listas = JSON.parse(readFileSync(rutaListas, 'utf8'));
const handleDe = new Map(JSON.parse(readFileSync(rutaOrden, 'utf8')).map((p) => [p.emp, p.handle]));
const hs = (ids) => ids.map((id) => handleDe.get(id)).filter(Boolean);
const tanda = (a, n) => a.slice(n * 50, n * 50 + 50);
const pares = (a) => a.map((x) => `${x.h}|${x.n}`).join(';');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = (h) => `{{ routes.search_url }}?q=cat-${h}`;

const cats = listas.filter((l) => l.tipo === 'categoria');
const porHandle = new Map(cats.map((c) => [c.handle, c]));
const padreDe = (c) => (c.ruta.length > 1 ? porHandle.get(c.ruta[c.ruta.length - 2].h) : null);

// ----- home -----
const idx = JSON.parse(readFileSync(`${theme}/templates/index.json`, 'utf8'));
const filas = idx.order.filter((k) => idx.sections[k].type === 'emp-products');
const home = listas.filter((l) => l.tipo === 'home');
if (filas.length !== home.length) throw new Error(`la home del theme tiene ${filas.length} filas y Empretienda ${home.length}`);
filas.forEach((k, i) => { idx.sections[k].settings.productos = hs(home[i].productos); });
writeFileSync(`${theme}/templates/index.json`, JSON.stringify(idx, null, 2) + '\n');

// ----- categorías y buscador -----
const bloque = (c) => {
  const p = hs(c.productos);
  const padre = padreDe(c);
  const s = { handle: c.handle, nombre: c.nombre, ruta: pares(c.ruta), hijos: pares(c.hijos.length ? c.hijos : padre ? padre.hijos : []) };
  ['p1', 'p2', 'p3'].forEach((k, n) => { if (tanda(p, n).length) s[k] = tanda(p, n); });
  return { type: 'lista', settings: s };
};
const seccion = (modo, ls, extra = {}) => {
  const blocks = {}, order = [];
  ls.forEach((c) => { const id = c.handle.replace(/[^a-z0-9]/g, '_').slice(0, 60); blocks[id] = bloque(c); order.push(id); });
  return { type: 'emp-listas', blocks, block_order: order, settings: { modo, ...extra } };
};
const mitad = Math.ceil(cats.length / 2);
const todos = listas.filter((l) => l.tipo === 'todos').map((l) => ({ ...l, ruta: [], hijos: [] }));
const tops = pares(cats.filter((c) => c.nivel === 1).map((c) => ({ h: c.handle, n: c.nombre })));
const search = {
  sections: { cats1: seccion('categorias', cats.slice(0, mitad)), cats2: seccion('categorias', cats.slice(mitad)), buscar: seccion('buscar', todos, { tops }) },
  order: ['cats1', 'cats2', 'buscar'],
};
for (const s of Object.values(search.sections)) if (s.block_order.length > 50) throw new Error('más de 50 bloques en una sección');
writeFileSync(`${theme}/templates/search.json`, JSON.stringify(search, null, 2) + '\n');

// ----- menú -----
const hijosDe = (c) => c.hijos.map((h) => porHandle.get(h.h));
const desk = (c) => {
  const h = hijosDe(c);
  return h.length ? `<li class="has-sub"><a href="${url(c.handle)}">${esc(c.nombre)}</a><ul class="sub">${h.map(desk).join('')}</ul></li>` : `<li><a href="${url(c.handle)}">${esc(c.nombre)}</a></li>`;
};
const mob = (c) => {
  const h = hijosDe(c);
  return h.length ? `<li><details><summary>${esc(c.nombre)}</summary><ul><li><a href="${url(c.handle)}">Ver todo en ${esc(c.nombre)}</a></li>${h.map(mob).join('')}</ul></details></li>` : `<li><a href="${url(c.handle)}">${esc(c.nombre)}</a></li>`;
};
const raices = cats.filter((c) => c.nivel === 1);
const aviso = '{%- comment -%} Generado por catalogo/armar-theme.mjs con las categorías de Empretienda. No editar a mano. {%- endcomment -%}\n';
writeFileSync(`${theme}/snippets/emp-cats-desk.liquid`, aviso + raices.map(desk).join('\n') + '\n');
writeFileSync(`${theme}/snippets/emp-cats-mob.liquid`, aviso + raices.map(mob).join('\n') + '\n');
writeFileSync(`${theme}/snippets/emp-cat-nombre.liquid`, aviso + '{%- case h -%}' + cats.map((c) => `{%- when '${c.handle}' -%}${esc(c.nombre)}`).join('') + '{%- endcase -%}\n');
console.log(JSON.stringify({ filas_home: filas.length, categorias: cats.length, bloques: Object.values(search.sections).map((s) => s.block_order.length), productos_en_home: home.reduce((n, l) => n + hs(l.productos).length, 0) }));
