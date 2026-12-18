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
| `sections/emp-search.liquid` | Resultados del buscador |
| `sections/emp-page.liquid`, `snippets/emp-faq.liquid` | Páginas de texto; las preguntas frecuentes copiadas de Empretienda |
| `templates/*.json`, `sections/*-group.json` | Qué secciones lleva cada página |
| `config/settings_schema.json` | Ajustes de Dawn + grupo "Copia Empretienda" |
| `assets-remotos.json` | Imágenes que van en `assets/` del theme y de dónde salen (logo, marco navideño, banners, medios de pago) |

## Ajustes que se cambian desde el editor de Shopify

Personalizar → Configuración del tema → **Copia Empretienda**: % de transferencia (25), cuotas (3, o 6 arriba de $160.000), desde qué descuento aparece "OFERTA RELÁMPAGO" (30%), cartelito de regalo, aviso de Navidad y su fecha, marco navideño.

## Cómo se sube

Con la API de Shopify (`themeFilesUpsert`) apuntando al theme de prueba. Las imágenes de `assets-remotos.json` se suben con cuerpo tipo URL.

## Diferencias conocidas con la Empretienda

- El catálogo de Shopify es otro: las grillas muestran los productos que hoy existen en Shopify.
- Las categorías que no tienen colección en Shopify enlazan a una búsqueda.
- El cálculo de envío está en el carrito (Shopify cotiza sobre el carrito, no sobre un producto suelto).
- El checkout y las cuentas de cliente son los de Shopify; no se diseñan desde el theme.
- No se copiaron los widgets de terceros ("Historial", "Más vendidos 🔥") ni el marco "Oferta relámpago" con reloj que era de un solo producto.
