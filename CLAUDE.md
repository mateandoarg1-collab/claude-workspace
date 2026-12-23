@AGENTS.md

# Claude Workspace

Este es el workspace principal para proyectos con Claude.

## Flujo de trabajo

Después de hacer cambios con Claude, guardar en la nube:

```bash
git add .
git commit -m "descripción del cambio"
git push
```

Vercel despliega automáticamente en cada `git push` a `main`.

## Trabajo de a dos (Juampi y Mauro, desde el 23-dic-2026)
Este proyecto lo modifican los dos, cada uno con su Claude. Un `git push` a `main` va directo a producción.
- **Antes de tocar nada:** `git pull --rebase`. Subir solo los archivos del cambio (`git add archivo`), con un commit en español que diga
  qué cambia. Nunca `git push --force`.
- **Antes de subir:** `npx tsc --noEmit -p .` sin errores nuevos. Después mirar `gh run list --limit 1` y probar que lo cambiado contesta bien.
- **Lo del local** está en `app/api/local-*` y `lib/local*`. `lib/sheets.ts`, `lib/mercadopago.ts` y el resto de `lib/` los usan
  también el panel, los costos y las métricas: si hay que cambiarlos, buscar antes quién más los usa.
- **`scripts/`** corre solo en el servidor (DonWeb), que toma `main` cada hora: tilda comprobantes, calcula rentabilidad y marca pedidos.
  Mauro: no cambiarlo sin avisarle a Juampi.
- **Planillas:** no mover ni borrar columnas. El código las lee por posición (por ejemplo, «Ventas Caja» usa de la A a la X); lo nuevo va al final.
- **No probar con ventas, facturas ni pedidos reales.** Las facturas y notas de crédito las emite siempre una persona.
- **Repositorio público:** nunca claves ni datos de clientes. Las claves están cargadas en Vercel y no hacen falta en la compu.
- **Si algo sale mal:** `git revert HEAD` y `git push`.

## Links
- **GitHub**: https://github.com/mateandoarg1-collab/claude-workspace
- **App en vivo**: https://claude-workspace-virid.vercel.app

## Estructura
- `app/` — páginas y componentes Next.js
- `public/` — archivos estáticos

## Diseño del panel
- Tema **oscuro** único. La escala `slate` está redefinida en `app/globals.css` como neutro oscuro con tinte verde (950 = fondo, 900 = tarjetas, 800 = bordes, 100/300 = textos). Acento de marca: `emerald`.
- Todas las páginas usan `<AppHeader title subtitle width />` (`app/components/AppHeader.tsx`) — el menú se edita en un solo lugar (`NAV`).
- Mobile primero: padding `px-4 sm:px-6`, grids `grid-cols-1 sm:grid-cols-2`, tablas anchas con `overflow-x-auto` o columnas `hidden sm:table-cell`.
