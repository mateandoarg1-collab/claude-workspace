#!/bin/bash
# Abre la sesión de Empretienda del SERVIDOR (tildador, lector de Métricas, despacho) desde la Mac, con un solo comando.
# Es lo que pide el mail «FALLÓ: venció la sesión de Empretienda (pide captcha)»: alias `loginempre` en ~/.zshrc.
# Prende la pantalla remota (noVNC), abre la ventana de login en el servidor, arma el túnel y la abre en el navegador.
# Vos ponés clave, captcha y código (tildá "Recordar este dispositivo por 30 días"); cuando aparece el panel la
# ventana se cierra sola (queda negra) y este script apaga todo.
SSH=(ssh -i "$HOME/.ssh/mateando_server" -p 5175 -o ConnectTimeout=20 root@201.32.131.251)

echo "Prendiendo la pantalla del servidor…"
"${SSH[@]}" 'systemctl start vnc novnc && cd /root/claude-workspace && : > /root/login-empre.log &&
  (DISPLAY=:99 EMPRETIENDA_PERFIL=/root/tildar_profile nohup flock -w 900 /root/mateando/.navegador \
     node scripts/servidor/login-empretienda.mjs >> /root/login-empre.log 2>&1 &)' || { echo "No pude entrar al servidor"; exit 1; }

"${SSH[@]}" -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 6080:127.0.0.1:6080 &
TUNEL=$!
apagar() { kill "$TUNEL" 2>/dev/null; "${SSH[@]}" 'systemctl stop novnc vnc' 2>/dev/null; }
trap apagar EXIT

echo "Esperando que el tildador suelte el navegador (puede tardar unos minutos si está en una pasada)…"
for i in $(seq 1 180); do
  "${SSH[@]}" 'grep -q "Esperando que inicies" /root/login-empre.log' 2>/dev/null && break
  sleep 5
done
open "http://localhost:6080/vnc.html?autoconnect=1&resize=scale"
echo "Iniciá sesión en la ventana que se abrió (clave, captcha y código; tildá «Recordar este dispositivo»)."

for i in $(seq 1 400); do
  LOG=$("${SSH[@]}" 'cat /root/login-empre.log' 2>/dev/null)
  if grep -q "Sesión iniciada" <<<"$LOG"; then
    echo "✅ Listo: sesión de Empretienda del servidor abierta. Ya podés cerrar la pestaña (queda negra, es normal)."
    exit 0
  fi
  if ! "${SSH[@]}" 'pgrep -f "[l]ogin-empretienda.mjs" >/dev/null' 2>/dev/null; then
    echo "❌ La ventana de login se cerró sin iniciar sesión:"; echo "$LOG"; exit 1
  fi
  sleep 5
done
echo "❌ Pasaron 30 min sin iniciar sesión; volvé a escribir loginempre."
exit 1
