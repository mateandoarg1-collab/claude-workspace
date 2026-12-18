// Arma la carga de productos de Empretienda para Shopify (copia de prueba, productos OCULTOS).
// No escribe nada en ninguna tienda: solo lee el catálogo ya bajado y deja archivos listos.
//
//   node armar-carga.mjs <catalogo-emp.json> <home-secciones.json> <carpeta-salida>
//
// Salida:
//   productos.jsonl   una línea por producto, con la entrada de productSet de Shopify
//   listas.json       categorías (con subcategorías), filas de la home y "todos", con ids de Empretienda
//   resumen.json      números de control
//
// Reglas (ver ../README.md):
//   - Estado UNLISTED: no sale en buscador ni categorías de la tienda real; solo por enlace directo.
//   - Enlace = "emp-" + enlace de Empretienda. Etiquetas: copia-empretienda y emp-<id>.
//   - SKU vacío (el SKU maestro es el de Shopify; el de Empretienda no sirve).
//   - Hasta 3 opciones por producto: si Empretienda tiene 4 o 5 atributos, los últimos se unen en una
//     sola opción "A + B" con valores "va · vb" (el theme los vuelve a separar al mostrarlos).
//   - Variante sin stock en Empretienda => inventario controlado en 0 (se ve agotada). El resto sin control.
import { readFileSync, writeFileSync, mkdirSync } from 'fs';

const [, , rutaCat, rutaHome, salida] = process.argv;
if (!rutaCat || !rutaHome || !salida) { console.error('uso: node armar-carga.mjs catalogo.json home-secciones.json salida/'); process.exit(1); }
const CDN = 'https://d22fxaf9t8d39k.cloudfront.net/';
const cat = JSON.parse(readFileSync(rutaCat, 'utf8'));
const home = JSON.parse(readFileSync(rutaHome, 'utf8'));
// Se dejan afuera los productos de precio simbólico (menos de $100): no son productos reales para vender.
const precioMax = (p) => Math.max(...p.stock.map((s) => Number(s.s_precio) || 0), Number(p.p_precio) || 0);
const excluidos = cat.lista.filter((p) => !p.p_desactivado && precioMax(p) < 100).map((p) => ({ emp: p.idProductos, nombre: p.p_nombre, precio: precioMax(p) }));
const activos = cat.lista.filter((p) => !p.p_desactivado && precioMax(p) >= 100);
const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const plata = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);

// ---------- categorías ----------
const planas = [];
(function andar(lista, padre) {
  for (const c of [...lista].sort((a, b) => a.c_orden - b.c_orden || a.idCategorias - b.idCategorias)) {
    const nodo = { id: c.idCategorias, nombre: limpio(c.c_nombre), link: c.c_link, orden: c.c_orden, padre, hijos: [] };
    nodo.handle = padre ? `${padre.handle}-${c.c_link}` : c.c_link;
    nodo.ruta = [...(padre ? padre.ruta : []), { h: nodo.handle, n: nodo.nombre }];
    if (padre) padre.hijos.push(nodo);
    planas.push(nodo);
    andar(c.subcategorias ?? [], nodo);
  }
})(cat.categorias.data, null);
const repetidos = planas.map((c) => c.handle).filter((h, i, a) => a.indexOf(h) !== i);
if (repetidos.length) throw new Error('categorías con el mismo enlace: ' + repetidos.join(', '));
const catPorId = new Map(planas.map((c) => [c.id, c]));
const descendientes = (c) => [c.id, ...c.hijos.flatMap(descendientes)];
const nuevoPrimero = (a, b) => b.idProductos - a.idProductos;

// ---------- productos ----------
const problemas = [];
const lineas = [];
let nVar = 0, nImg = 0, nSinStock = 0, nUnidos = 0;
for (const p of activos) {
  const titulo = limpio(p.p_nombre);
  const imgs = [...p.imagenes].sort((a, b) => a.i_orden - b.i_orden || a.idImagenes - b.idImagenes);
  const urlImg = new Map(imgs.map((i) => [i.idImagenes, CDN + i.i_link]));
  const attrs = p.atributos.map((a) => ({ id: a.idAtributos, nombre: limpio(a.at_nombre) }));
  // grupos de atributos -> opciones de Shopify (máximo 3)
  const grupos = attrs.length <= 3 ? attrs.map((a) => [a]) : [[attrs[0]], [attrs[1]], attrs.slice(2)];
  if (attrs.length > 3) nUnidos++;
  const nombreOpcion = (g) => g.map((a) => a.nombre).join(' + ');
  const valorDe = (s, a) => {
    const v = s.valoratributo.find((x) => x.idAtributos === a.id);
    if (!v || !limpio(v.valor?.vat_valor)) { problemas.push(`${titulo}: variante ${s.idStock} sin valor para ${a.nombre}`); return '-'; }
    return limpio(v.valor.vat_valor);
  };
  const opciones = grupos.map((g) => ({ name: nombreOpcion(g), values: [] }));
  const vistas = new Set();
  const variantes = [];
  for (const s of p.stock) {
    const valores = grupos.map((g) => g.map((a) => valorDe(s, a)).join(' · '));
    const clave = valores.join(' | ');
    if (vistas.has(clave)) { problemas.push(`${titulo}: combinación repetida ${clave}`); continue; }
    vistas.add(clave);
    valores.forEach((v, i) => { if (!opciones[i].values.includes(v)) opciones[i].values.push(v); });
    const enOferta = Number(s.s_oferta) === 1 && Number(s.s_precio_oferta) > 0 && Number(s.s_precio_oferta) < Number(s.s_precio);
    const sinStock = !s.s_ilimitado && Number(s.s_cantidad) <= 0;
    if (sinStock) nSinStock++;
    const peso = Number(s.s_peso || p.p_peso || 0);
    const v = {
      optionValues: attrs.length ? valores.map((name, i) => ({ optionName: opciones[i].name, name })) : [{ optionName: 'Title', name: 'Default Title' }],
      price: plata(enOferta ? s.s_precio_oferta : s.s_precio),
      compareAtPrice: enOferta ? plata(s.s_precio) : null,
      inventoryPolicy: 'DENY',
      taxable: true,
      inventoryItem: { tracked: sinStock, requiresShipping: !p.p_producto_digital, ...(peso > 0 ? { measurement: { weight: { value: peso, unit: 'KILOGRAMS' } } } : {}) },
    };
    if (s.s_imagen && urlImg.has(s.s_imagen)) v.file = { originalSource: urlImg.get(s.s_imagen), contentType: 'IMAGE' };
    variantes.push(v);
  }
  if (!variantes.length) { problemas.push(`${titulo}: sin variantes`); continue; }
  if (opciones.some((o, i) => opciones.findIndex((x) => x.name.toLowerCase() === o.name.toLowerCase()) !== i)) problemas.push(`${titulo}: opciones con el mismo nombre`);
  const principal = catPorId.get(p.Categorias_idCategorias) ?? catPorId.get(p.categorias_productos?.[0]?.idCategorias);
  if (!principal) problemas.push(`${titulo}: sin categoría principal`);
  nVar += variantes.length; nImg += imgs.length;
  lineas.push({
    emp: p.idProductos,
    input: {
      title: titulo,
      handle: `emp-${p.p_link}`,
      descriptionHtml: p.p_descripcion ?? '',
      vendor: 'Mateando Argentina',
      status: 'UNLISTED',
      tags: ['copia-empretienda', `emp-${p.idProductos}`, ...(principal ? [`empcat-${principal.handle}`] : [])],
      productOptions: attrs.length ? opciones.map((o, i) => ({ name: o.name, position: i + 1, values: o.values.map((name) => ({ name })) })) : [{ name: 'Title', position: 1, values: [{ name: 'Default Title' }] }],
      variants: variantes,
      files: imgs.map((i) => ({ originalSource: CDN + i.i_link, alt: titulo, contentType: 'IMAGE' })),
      metafields: [
        { namespace: 'emp', key: 'id', type: 'number_integer', value: String(p.idProductos) },
        ...(principal ? [{ namespace: 'emp', key: 'cat', type: 'single_line_text_field', value: principal.handle }, { namespace: 'emp', key: 'catn', type: 'single_line_text_field', value: principal.nombre }] : []),
      ],
    },
  });
}

// ---------- listas ----------
const porLink = new Map(activos.map((p) => [p.p_link, p]));
const listas = [];
for (const c of planas) {
  const ids = new Set(descendientes(c));
  const prods = activos.filter((p) => p.categorias_productos.some((x) => ids.has(x.idCategorias))).sort(nuevoPrimero);
  listas.push({ handle: c.handle, tipo: 'categoria', nombre: c.nombre, orden: c.orden, nivel: c.ruta.length, ruta: c.ruta, hijos: c.hijos.map((h) => ({ h: h.handle, n: h.nombre })), productos: prods.map((p) => p.idProductos) });
}
home.forEach((s, i) => {
  const prods = s.links.map((l) => porLink.get(l)).filter(Boolean);
  if (prods.length !== s.links.length) problemas.push(`home fila ${i + 1}: ${s.links.length - prods.length} productos ya no están activos`);
  listas.push({ handle: `home-${i + 1}`, tipo: 'home', nombre: s.titulo || `Fila ${i + 1} de la home`, orden: i + 1, nivel: 0, ruta: [], hijos: [], productos: prods.map((p) => p.idProductos) });
});
const todos = [...activos].sort(nuevoPrimero).map((p) => p.idProductos);
for (let i = 0; i * 50 < todos.length; i++) listas.push({ handle: `todos-${i + 1}`, tipo: 'todos', nombre: `Todos ${i + 1}`, orden: i + 1, nivel: 0, ruta: [], hijos: [], productos: todos.slice(i * 50, i * 50 + 50) });
const maxLista = Math.max(...listas.map((l) => l.productos.length));
if (maxLista > 150) problemas.push(`hay una lista con ${maxLista} productos (máximo 150)`);

// ---------- CSV para Productos > Importar de Shopify ----------
// Entran como BORRADOR (no se ven) y publicados en la tienda online; después se pasan a "oculto" (unlisted).
// --ya=handle1,handle2 deja afuera productos que ya están cargados.
const ya = new Set((process.argv.find((a) => a.startsWith('--ya=')) ?? '--ya=').slice(5).split(',').filter(Boolean));
const COLS = ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Type', 'Tags', 'Published', 'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Option3 Name', 'Option3 Value', 'Variant SKU', 'Variant Grams', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy', 'Variant Fulfillment Service', 'Variant Price', 'Variant Compare At Price', 'Variant Requires Shipping', 'Variant Taxable', 'Image Src', 'Image Position', 'Image Alt Text', 'Gift Card', 'Variant Image', 'Variant Weight Unit', 'Status'];
const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const filasCsv = [COLS.map(celda).join(',')];
let nCsv = 0;
for (const { input: x } of lineas) {
  if (ya.has(x.handle)) continue;
  nCsv++;
  const n = Math.max(x.variants.length, x.files.length);
  for (let i = 0; i < n; i++) {
    const v = x.variants[i], f = x.files[i], r = { Handle: x.handle };
    if (i === 0) Object.assign(r, { Title: x.title, 'Body (HTML)': x.descriptionHtml, Vendor: x.vendor, Type: '', Tags: x.tags.join(', '), Published: 'TRUE', 'Gift Card': 'FALSE', Status: 'draft' });
    if (v) {
      v.optionValues.forEach((o, k) => { if (i === 0) r[`Option${k + 1} Name`] = o.optionName; r[`Option${k + 1} Value`] = o.name; });
      const peso = v.inventoryItem.measurement?.weight?.value ?? 0;
      Object.assign(r, { 'Variant SKU': '', 'Variant Grams': Math.round(peso * 1000), 'Variant Inventory Tracker': v.inventoryItem.tracked ? 'shopify' : '', 'Variant Inventory Qty': v.inventoryItem.tracked ? 0 : '', 'Variant Inventory Policy': 'deny', 'Variant Fulfillment Service': 'manual', 'Variant Price': v.price, 'Variant Compare At Price': v.compareAtPrice ?? '', 'Variant Requires Shipping': v.inventoryItem.requiresShipping ? 'TRUE' : 'FALSE', 'Variant Taxable': 'TRUE', 'Variant Image': v.file?.originalSource ?? '', 'Variant Weight Unit': 'kg' });
    }
    if (f) Object.assign(r, { 'Image Src': f.originalSource, 'Image Position': i + 1, 'Image Alt Text': f.alt });
    filasCsv.push(COLS.map((c) => celda(r[c])).join(','));
  }
}
mkdirSync(salida, { recursive: true });
writeFileSync(`${salida}/productos-shopify.csv`, filasCsv.join('\n') + '\n');
writeFileSync(`${salida}/productos.jsonl`, lineas.map((l) => JSON.stringify({ input: l.input })).join('\n') + '\n');
writeFileSync(`${salida}/orden-productos.json`, JSON.stringify(lineas.map((l) => ({ emp: l.emp, handle: l.input.handle, titulo: l.input.title }))));
writeFileSync(`${salida}/listas.json`, JSON.stringify(listas));
const resumen = { catalogo_del: cat.fecha, en_el_csv: nCsv, filas_csv: filasCsv.length - 1, excluidos, productos: lineas.length, variantes: nVar, fotos: nImg, variantes_sin_stock: nSinStock, productos_con_atributos_unidos: nUnidos, categorias: planas.length, listas: listas.length, lista_mas_larga: maxLista, problemas };
writeFileSync(`${salida}/resumen.json`, JSON.stringify(resumen, null, 1));
console.log(JSON.stringify(resumen, null, 1));
