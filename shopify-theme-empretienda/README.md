# Copia de la Empretienda en Shopify (theme de prueba)

Copia del diseño de https://www.mateandoarg.com (Empretienda) armada sobre un theme **nuevo y sin publicar** de la tienda Shopify `mateando-argentina.myshopify.com`.

- **Theme**: "Copia Empretienda (Claude - prueba)" — id `163193749575` — estado: sin publicar.
- **Vista previa**: https://mateando-argentina.myshopify.com/?preview_theme_id=163193749575 (hay que estar logueado en Shopify).
- **Base**: Dawn 15.2.0. Esta carpeta guarda solo los archivos propios que se pisan o se agregan arriba de Dawn.

## Reglas

- No publicar este theme ni tocar el theme principal ni los otros themes.
- No modificar productos, colecciones ni los menús existentes (`main-menu`, `footer`). Los menús de la copia son nuevos: `emp-productos` y `emp-principal`.
- Nada de claves ni tokens en esta carpeta.

## Qué hay

| Archivo | Para qué |
|---|---|
| `assets/emp.css` | Todos los estilos (prefijo `.emp-`) |
| `assets/emp.js` | Carrito lateral, menú de celular, ventanas, ficha, aviso de cookies |
| `snippets/emp-card.liquid` | Tarjeta de producto (estilo home y estilo categoría) |
| `sections/emp-header.liquid` | Barra negra, buscador, logo, menú con desplegable Productos |
| `sections/emp-footer.liquid` | Pie, carrito lateral "Mi carrito", WhatsApp, cookies |
| `sections/emp-slider.liquid` | Carrusel de banners |
| `sections/emp-countdown.liquid` | Contador navideño (copiado tal cual) |
| `sections/emp-products.liquid` | Grillas de la home |
| `sections/emp-reviews.liquid` | Reseñas de clientes (copiadas tal cual) |
| `sections/emp-product.liquid` | Ficha de producto |
| `sections/emp-related.liquid` | "También te puede gustar" |
| `sections/emp-collection.liquid` | Categoría con subcategorías, filtros y orden |
| `sections/emp-listas.liquid` | Categorías y buscador del catálogo copiado de Empretienda (plantilla del buscador) |
| `sections/emp-search.liquid` | Resultados del buscador de Shopify (ya no se usa en la plantilla; queda de respaldo) |
| `catalogo/` | Programas que arman la carga de productos y las listas del theme; `catalogo/datos/` guarda lo generado |
| `sections/emp-page.liquid`, `snippets/emp-faq.liquid` | Páginas de texto; las preguntas frecuentes copiadas de Empretienda |
| `templates/*.json`, `sections/*-group.json` | Qué secciones lleva cada página |
| `config/settings_schema.json` | Ajustes de Dawn + grupo "Copia Empretienda" |
| `assets-remotos.json` | Imágenes que van en `assets/` del theme y de dónde salen (logo, marco navideño, banners, medios de pago) |

## Catálogo copiado de Empretienda (productos ocultos)

Decisión de Juampi (18-dic-2026): los productos de Empretienda se cargan en Shopify **ocultos** (estado *Unlisted*): no salen en el buscador, las categorías ni el mapa del sitio de la tienda real; solo se ven por enlace directo y en este theme.

- Enlace de cada producto: `emp-` + el enlace de Empretienda. Etiquetas: `copia-empretienda`, `emp-<id de Empretienda>` y `empcat-<categoría principal>`. Para borrarlos todos: filtrar por la etiqueta `copia-empretienda`.
- SKU vacío a propósito (el SKU maestro es el de Shopify). Inventario sin control, salvo las variantes agotadas en Empretienda, que van controladas en 0 para que se vean "SIN STOCK".
- Empretienda permite más de 3 atributos y Shopify no: los últimos se unen en una opción "A + B" con valores "va · vb", y la ficha los vuelve a mostrar separados.
- No se copia el producto "black friday" de $1 (precio simbólico).
- El theme los muestra con **listas fijas** (ajustes `product_list`), no con colecciones ni con el buscador de Shopify, porque un producto oculto no aparece en ninguno de los dos:
  - `templates/index.json`: cada fila de la home tiene su lista, en el mismo orden que Empretienda.
  - `templates/search.json` + `sections/emp-listas.liquid`: un bloque por categoría. `/search?q=cat-<categoría>` muestra la categoría (más nuevo primero, incluye subcategorías, con el mismo selector de orden); `/search?q=cat-todos` muestra todo; cualquier otra búsqueda filtra por nombre entre los productos copiados.
  - `snippets/emp-cats-desk.liquid`, `emp-cats-mob.liquid`, `emp-cat-nombre.liquid`: menú y nombres de las 53 categorías.
- Interruptor: Personalizar → Configuración del tema → Copia Empretienda → **Usar el catálogo copiado de Empretienda**. Apagado, la copia muestra el catálogo de Shopify como antes.

### Cómo se rearma (carpeta `catalogo/`)

1. Bajar el listado de hoy (en el servidor, 7 pedidos livianos): `scripts/servidor/bajar-lista-empretienda.mjs`.
2. `node catalogo/armar-carga.mjs <catalogo.json> catalogo/datos/home-secciones.json <salida> [--ya=enlaces,ya,cargados]` → `productos-shopify.csv` (para Productos → Importar), `productos.jsonl` (una entrada de `productSet` por producto), `listas.json`, `resumen.json`.
3. `node catalogo/armar-theme.mjs <salida>/listas.json <salida>/orden-productos.json .` → plantillas y menú.
4. Subir los archivos del theme (ver abajo).

Carga de productos: el conector de Shopify no permite operaciones masivas y la clave del panel solo lee pedidos, así que el grueso entra por **Productos → Importar** con `catalogo/datos/productos-shopify.csv` (entran como borrador y después se pasan a oculto). De a uno sí se puede con `productSet`.

Los precios y el stock son una foto del día de la bajada (`catalogo/datos/resumen.json`): no se actualizan solos.

## Ajustes que se cambian desde el editor de Shopify

Personalizar → Configuración del tema → **Copia Empretienda**: % de transferencia (25), cuotas (3, o 6 arriba de $160.000), desde qué descuento aparece "OFERTA RELÁMPAGO" (30%), cartelito de regalo, aviso de Navidad y su fecha, marco navideño.

## Cómo se sube

Con la API de Shopify (`themeFilesUpsert`) apuntando al theme de prueba. Las imágenes de `assets-remotos.json` se suben con cuerpo tipo URL.

## Diferencias conocidas con la Empretienda

- Con el catálogo copiado apagado, las grillas muestran los productos que hoy existen en Shopify y las categorías sin colección enlazan a una búsqueda.
- Con el catálogo copiado prendido, las categorías tienen direcciones del tipo `/search?q=cat-mates` (Shopify no deja copiar las de Empretienda) y los precios/stock son los del día de la copia.
- El cálculo de envío está en el carrito (Shopify cotiza sobre el carrito, no sobre un producto suelto).
- El checkout y las cuentas de cliente son los de Shopify; no se diseñan desde el theme.
- No se copiaron los widgets de terceros ("Historial", "Más vendidos 🔥") ni el marco "Oferta relámpago" con reloj que era de un solo producto.
