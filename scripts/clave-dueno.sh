#!/bin/bash
# Juampi pone (o cambia) su clave de dueño de Métricas de la caja: bash ~/claude-workspace/scripts/clave-dueno.sh
# La escribe él acá, queda solo en Vercel (LOCAL_METRICAS_CLAVE_DUENO) y se vuelve a publicar el servidor para que la tome.
cd "$(dirname "$0")/.." || exit 1
export LC_ALL=C # cuenta y compara byte a byte: así ñ, tildes y emojis se detectan (no viajan en el encabezado x-clave)
visible='^[!-~]+$'
while true; do
  read -rs -p "Inventá tu clave (8 o más letras, números o símbolos; no se ve al escribir) y tocá Enter: " a || exit 1; echo
  if [[ "$a" == *" "* ]]; then echo "❌ Tiene un espacio. Probá de nuevo, sin espacios."; continue; fi
  if [ -n "$a" ] && ! [[ "$a" =~ $visible ]]; then echo "❌ Tiene una ñ, una tilde o algo raro. Probá de nuevo, sin eso."; continue; fi
  if [ ${#a} -lt 8 ]; then echo "❌ Es corta: tiene ${#a} y necesita 8 o más. Probá de nuevo."; continue; fi
  read -rs -p "Escribila otra vez y tocá Enter: " b || exit 1; echo
  [ "$a" = "$b" ] && break
  echo "❌ No coinciden. Empecemos de nuevo."
done
printf %s "$a" | vercel env add LOCAL_METRICAS_CLAVE_DUENO production -y --force >/dev/null 2>&1 || { echo "❌ No se pudo guardar en Vercel. Avisale a Claude."; exit 1; }
unset a b
echo "Clave guardada. Publicando, tarda un minuto y medio…"
id=$(gh run list --workflow deploy.yml --branch main --limit 1 --json databaseId -q '.[0].databaseId')
gh run rerun "$id" >/dev/null && sleep 6 && gh run watch "$id" --exit-status >/dev/null 2>&1 && echo "✅ LISTO: ya podés entrar a Métricas con tu clave." || echo "❌ La clave se guardó pero no se pudo publicar. Avisale a Claude."
