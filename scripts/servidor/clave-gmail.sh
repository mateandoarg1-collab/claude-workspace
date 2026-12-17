#!/bin/bash
# Cambia la contraseña de aplicación de Gmail que usa el tildador del servidor (código de Aginco + mails de alerta).
# Hace falta cuando el log dice "IMAP: AUTHENTICATIONFAILED" (Google la revoca, p. ej. al cambiar la clave de la cuenta).
# La clave no se ve en pantalla ni queda en el historial: viaja directo al servidor por SSH. Alias: clavegmail
read -r -s -p "Pegá la contraseña de aplicación nueva (16 letras) y apretá Enter: " CLAVE; echo
printf '%s' "$CLAVE" | ssh -i "$HOME/.ssh/mateando_server" -p 5175 root@201.32.131.251 \
  'cd /root/claude-workspace && git pull -q 2>/dev/null; python3 scripts/servidor/guardar-clave-gmail.py'
unset CLAVE
