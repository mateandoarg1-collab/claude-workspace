#!/bin/bash
# Instala en el servidor de DonWeb el ingreso a Empretienda desde el celular. Correr como root:
#   bash scripts/servidor/ingreso-cel/instalar.sh
# caddy se instala «enmascarado» para que no arranque con su configuración de fábrica (puerto 80 = app de despacho).
command -v caddy >/dev/null || { systemctl mask caddy; NEEDRESTART_MODE=l DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends caddy; }
set -e
D=/root/claude-workspace/scripts/servidor/ingreso-cel
[ -f /root/.ingreso-cel.json ] || (cd $D && node guardar-pin.mjs --solo-link); stat -c '%a %n' /root/.ingreso-cel.json
cat > /etc/systemd/system/ingreso-cel.service <<'U'
[Unit]
Description=Ingreso a Empretienda desde el celular (127.0.0.1:6090, lo publica Caddy)
After=network-online.target
[Service]
WorkingDirectory=/root/claude-workspace/scripts/servidor/ingreso-cel
ExecStart=/usr/bin/node server.mjs
Restart=always
RestartSec=5
TimeoutStopSec=30
[Install]
WantedBy=multi-user.target
U
cat > /etc/caddy/Caddyfile <<'C'
# Solo HTTPS (443) para el ingreso desde el celular. El puerto 80 es de la app de despacho: no usarlo acá.
{
	http_port 8079
	auto_https disable_redirects
	admin off
}
# El nombre que da DonWeb. sslip.io queda por los links viejos: el router de Juampi no lo resuelve (NXDOMAIN,
# 1-ene-2027) y la página «no cargaba».
vps-6561125-x.dattaweb.com, 201-32-131-251.sslip.io {
	tls {
		issuer acme {
			disable_http_challenge
		}
	}
	reverse_proxy 127.0.0.1:6090
}
C
caddy validate --config /etc/caddy/Caddyfile 2>&1 | tail -1
systemctl unmask caddy >/dev/null 2>&1; systemctl daemon-reload
systemctl enable -q --now ingreso-cel; systemctl enable -q caddy
# con "admin off" no hay reload: se reinicia
systemctl restart caddy
systemctl is-active ingreso-cel caddy
