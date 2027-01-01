# Servidor de Empretienda (DonWeb)

Lee Métricas cada 30 min y corre el tildador de comprobantes (mateandobot) cada 5 min, sin depender de la Mac.
Cloud Server de DonWeb (Rosario, 2 vCPU / 2 GB, Ubuntu 24.04, ID 6561125, ~$14.400/mes), IP `201.32.131.251`.

Por qué DonWeb: Métricas carga las ventas desde `dashboard.empretienda.ar.ua.la`, detrás del firewall de Ualá (Imperva),
que bloquea hostings como Hetzner, Contabo y Cloudflare WARP (403 "Incapsula", probado 27-oct-2026). El 27-oct se
probó Hetzner manteniendo la sesión para que GitHub Actions leyera Métricas; se dio de baja al andar DonWeb. El workflow
`.github/workflows/empretienda.yml` quedó deshabilitado.

- Entrar: `ssh -i ~/.ssh/mateando_server -p 5175 root@201.32.131.251` (puerto 5175; solo con clave, sin contraseña).
- Repo en `/root/claude-workspace` (se pone igual a `origin/main` antes de cada lectura).
- Tildador en `/root/tildar_comprobantes` (copia del de la Mac, sin git) con su venv (`playwright` igual versión que el
  del repo, `gspread`, `google-api-python-client`, `google-auth-oauthlib`, `openpyxl`, `pandas`). Claves `config.json`,
  `credentials.json`, `token.json` copiadas por Juampi. `auto.py` con `MATEANDO_SERVIDOR=1` no lee Métricas (lo hace el
  lector del panel) y manda las alertas (ESTAFA, revisar a mano, FALLÓ) por mail a jpcipolletta@mateando.com.
- Un solo perfil de Empretienda para los dos: `/root/tildar_profile`, en la pantalla virtual `:99` (servicio
  `pantalla`). Se turnan con el candado `/root/mateando/.navegador`. Clave de Google (cuenta de servicio) del lector:
  `/root/mateando/sa.json`.
- `/etc/cron.d/mateando`: `auto.py` cada 5 min → `/var/log/tildador.log`; `leer-metricas.sh` a los 7 y 37 →
  `/var/log/empretienda.log`; `scripts/vencimientos.py` a las 10:20 y 15:20 → `/var/log/vencimientos.log`.
- Vencimientos (/vencimientos): lee por IMAP solo los mails de franmateando@gmail.com («Mateando Datos») en
  jpcipolletta@mateando.com, con la contraseña de aplicación de Google del mail de Stock Full
  (`/root/mateando/vencimientos.json`, la copió Juampi) → pestaña `vencimientos` de la planilla Egresos MP.
- Rentabilidad Tienda (`scripts/servidor/tienda-rentabilidad.sh`, a los 22 de cada hora → `/var/log/tienda-rentabilidad.log`):
  `scripts/tienda-rentabilidad.mjs` con las claves en `/root/mateando/claves` (`.mercadopago`, `.meta-ads`,
  `.mateando-oauth.json`, `.mateando-gads-token.json`, las copió Juampi; `.mateando-credentials.json` → `../sa.json`).
  Antes corría en launchd de la Mac (`com.mateando.tienda-rentabilidad`, ahora desactivado).
- Rentabilidad del local sola, cada 15 min (`scripts/servidor/local-rentabilidad.sh`, a los 2, 17, 32 y 47 →
  `/var/log/local-rentabilidad.log`, desde el 20-dic-2026). Comparte el candado `/root/mateando/.local-rentabilidad` con el
  paso del local de `tienda-rentabilidad.sh`. Comisiones de MP ya consultadas en `/root/.cache/mateando-local-comisiones-mp.json`.
- Pickups (retiros en el local) para la caja de cada sucursal: `scripts/servidor/pickups.py`, desde el 23-dic-2026. Es un módulo
  que carga la app de despacho (`/root/despacho/app/app.py`, al final): si se cambia, después del pull hay que correr
  `systemctl restart despacho`. Cron de cada minuto en `/etc/cron.d/despacho-pickups` → `/var/log/pickups.log` (reintenta los
  «Preparado» que no pasaron a Empretienda y avisa por mail si alguno lleva más de 1 hora).
- Seguimiento Andreani (`/envios`, desde 11-dic-2026): `scripts/servidor/andreani-seguimiento.py` a los 15 y 45 →
  `/var/log/andreani-seguimiento.log`. Lee las ventas con etiqueta de Andreani de la base de la app de despacho
  (`/root/despacho/app/despachos.db`), consulta las trazas con `andreani_api.py` de esa app (clave en `/root/.andreani-api`,
  no sale del servidor) y escribe la pestaña `andreani` de la planilla de emp_ventas (sin datos personales).
  Desde 14-dic además: si Andreani ya escaneó el paquete y nadie tocó ✅ Enviado, lo marca Enviado ("Andreani (auto)") y
  `pasar_empretienda.py` lo pasa a Empretienda; si lo marcaron Enviado y Andreani no lo retiró a las 18 h del día hábil
  del retiro, cartel en la app de despacho (`/root/despacho/andreani-alertas.json`) + mail con `avisar.py`.
- CPA máximo de Meta (`/anuncios/rendimiento`): a los 12 y 42 hace POST a `/api/anuncios/cpa-max/control`, que pausa
  los anuncios con CPA mayor al máximo de su cuenta (o que gastaron más que eso sin ventas) → `/var/log/cpa-max.log`.
- Presupuesto por ROAS (`/anuncios/presupuesto`): a las 10:00 hace POST a `/api/anuncios/presupuesto/control`, que sube o baja
  el presupuesto diario de las campañas activas según el ROAS de ayer (Empretienda ÷ Meta) → `/var/log/presupuesto-roas.log`.
- Si se cambia el tildador en la Mac (`~/Downloads/tildar_comprobantes`), copiarlo con
  `rsync -az -e "ssh -i ~/.ssh/mateando_server -p 5175" --exclude config.json --exclude 'credentials*.json' --exclude 'token*.json' --exclude venv --exclude __pycache__ ./ root@201.32.131.251:/root/tildar_comprobantes/`.
- El automático de la Mac quedó apagado (`~/Library/LaunchAgents/com.mateando.tildador.plist.desactivado`); la app
  mateandobot para usar a mano sigue igual.
- Armado desde cero: clonar el repo, `npm install`, `npm install --no-save playwright@<versión>`,
  `npx playwright install --with-deps chromium`, `apt install python3-venv xvfb x11vnc novnc websockify ufw`, copiar el
  tildador y armar su venv, y `bash scripts/servidor/instalar.sh`.

## Iniciar sesión a mano en Empretienda (la primera vez, o cuando llega el mail «se cerró la sesión de Empretienda»)

**Atajo (desde 6-dic-2026):** en la Terminal de la Mac, `loginempre` (alias de `scripts/servidor/login-servidor.sh`)
hace todo lo de abajo solo: prende noVNC, abre el login en el servidor, arma el túnel, abre el navegador y apaga todo
cuando aparece el panel. El login de la Mac (perfil `~/tildar_profile` de la app mateandobot) quedó como `loginempremac`.

**Desde el celular (desde 31-dic-2026):** botón «Iniciar sesión» del cartel rojo de `/canales` (y link en el mail del vigía) →
página con PIN → abre la ventana de login en tamaño celular. Código en `scripts/servidor/ingreso-cel/` (`instalar.sh` lo
instala): servicio `ingreso-cel` en 127.0.0.1:6090, publicado por Caddy con HTTPS en el 443 (`vps-6561125-x.dattaweb.com`, el nombre que da DonWeb; el 80 es
de la app de despacho). Usa su propia pantalla `:98` y el candado `.navegador`; x11vnc y websockify solo viven mientras
se inicia sesión (10 min como mucho). Link secreto y hash del PIN en `/root/.ingreso-cel.json` (nunca al repo); el link va en
`INGRESO_CEL_URL` de Vercel. PIN: en la Mac, `pincelu` (`pin-celu.sh`). Es de 4 números y se pide una
vez por celular (cookie de 300 días firmada con el PIN: cambiar el PIN los olvida a todos). 5 PINes mal → 15 min, 10 → 1 h,
15 → no se suma ningún celular nuevo hasta cambiar el PIN; los reconocidos siguen entrando. Registro: `journalctl -u ingreso-cel`.

A mano, en el servidor:

```bash
systemctl start vnc novnc
cd /root/claude-workspace && DISPLAY=:99 EMPRETIENDA_PERFIL=/root/tildar_profile flock /root/mateando/.navegador node scripts/servidor/login-empretienda.mjs
```

En la Mac, un túnel (noVNC solo escucha dentro del servidor):

```bash
ssh -i ~/.ssh/mateando_server -p 5175 -N -L 6080:127.0.0.1:6080 root@201.32.131.251
```

Abrir http://localhost:6080/vnc.html?autoconnect=1&resize=scale e iniciar sesión en Empretienda en esa ventana (pide
código por mail: tildar "Recordar este dispositivo por 30 días"). El script termina solo cuando aparece el panel.
Después `systemctl stop novnc vnc`.
