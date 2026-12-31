#!/bin/bash
# Elige (o cambia) el PIN de la página «Ingreso a Empretienda» que se abre desde el celular (cartel rojo de /canales y mail
# del vigía). El PIN no se ve en pantalla ni queda en el historial: viaja por SSH y el servidor guarda solo su hash.
# Alias: pincelu. Al cambiarlo, los celulares que ya habían entrado dejan de estar reconocidos.
read -r -s -p "Elegí un PIN de 6 números o más y apretá Enter: " PIN; echo
read -r -s -p "Repetilo: " PIN2; echo
[ "$PIN" = "$PIN2" ] || { echo "❌ No coinciden. Volvé a escribir pincelu."; exit 1; }
printf '%s' "$PIN" | ssh -i "$HOME/.ssh/mateando_server" -p 5175 root@201.32.131.251 \
  'cd /root/claude-workspace/scripts/servidor/ingreso-cel && node guardar-pin.mjs'
unset PIN PIN2
