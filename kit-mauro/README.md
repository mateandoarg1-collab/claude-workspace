# Setup Claude Mateando — Mauro

Con esto tu Claude va a tener los mismos accesos que el de Juampi: OCA, el local (Costa Rica y Güemes), Andreani, Empretienda, Meta, ManyChat, Mercado Libre, Mercado Pago y las demás integraciones.

> **Regla de oro:** las claves y tokens van **solo** en `~/.claude/.<servicio>` en tu compu. **Nunca** al repo, por WhatsApp ni por mail. Lo que haya que pasarte, va por el vault compartido (1Password o Bitwarden).

---

## Paso 1 — Instalar
1. Instalá **Claude Desktop** (claude.ai/download) y entrá con **tu cuenta**. Usás la pestaña **Code**.
2. Instalá **Node.js 20+** (nodejs.org), **Git** y **GitHub CLI** (`gh`).
3. Instalá **Vercel CLI**: `npm i -g vercel`

## Paso 2 — Repos
Juampi te invita a la organización `mateandoarg1-collab` de GitHub y al team de Vercel. Después:

```bash
gh auth login
cd ~ && gh repo clone mateandoarg1-collab/claude-workspace
gh repo clone mateandoarg1-collab/mateando-claude-config
cp ~/mateando-claude-config/CLAUDE.md ~/.claude/CLAUDE.md
cd ~/claude-workspace && npm install && vercel login && vercel link
```

Con `CLAUDE.md` en `~/.claude/`, tu Claude ya conoce los IDs, endpoints y scripts.
Para traer las variables de las apps: `vercel env pull .env.local`.

## Paso 3 — Credenciales (cada uno con las suyas)
Copiá las plantillas y completá los valores:

```bash
for f in ~/claude-workspace/kit-mauro/plantillas/*; do cp -n "$f" ~/.claude/.$(basename "$f"); done
chmod 600 ~/.claude/.*
```

| Servicio | Archivo | Cómo conseguirlo |
|---|---|---|
| Meta (FB/IG/Ads) | `.meta` | Juampi te suma como admin al Business Manager. Generás tu token en Graph API Explorer con la app 4506048106388543 y lo pasás a uno de 60 días |
| ManyChat (3 bots) | `.manychat` | Juampi te invita como admin a cada bot → Settings → API → Generate token |
| Make | `.make` | Juampi te invita a la org Mateando → Profile → API → Add token |
| Mercado Pago | `.mercadopago` | Va por el vault (el token de producción es de la cuenta) |
| Clarity | `.mateando-clarity` | clarity.ms → Settings → Data Export → generar token |
| Google (GA4/Sheets) | `.mateando-credentials.json` | El JSON de la service account va por el vault |
| **Mercado Libre** | `.mercadolibre` | **No copies el de Juampi**: el refresh token rota y se pisan. Hay que autorizar desde tu PC (como con Pichón, `kit-pichon-meli/`). Pedíselo a Claude |
| OCA / Andreani / Empretienda / Shopify / despacho | `.oca`, `.shopify`, `.despacho` | Van por el vault. Empretienda, OCA y Andreani corren en el servidor DonWeb: para reportes alcanza con los paneles |

## Paso 4 — Verificar
```bash
node ~/claude-workspace/kit-mauro/verificar.mjs
```
Te muestra ✅/❌ por cada servicio. Si algo da ❌, decíselo a Claude: "arreglá la conexión con X".

## Paneles (sin instalar nada)
- Panel general (canales, rentabilidad, envíos, costos fijos): https://claude-workspace-virid.vercel.app
- Local Costa Rica / Güemes: https://mateando-local.vercel.app
- Despacho (OCA, Andreani, Zeta): https://mateando-despacho.vercel.app
- Stock: https://mateando-stock.vercel.app
