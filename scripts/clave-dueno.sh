#!/bin/bash
# Juampi pone (o cambia) su clave de dueño de Métricas de la caja: bash ~/claude-workspace/scripts/clave-dueno.sh
# La escribe él acá, queda solo en Vercel (LOCAL_METRICAS_CLAVE_DUENO) y se vuelve a publicar el servidor para que la tome.
cd "$(dirname "$0")/.." || exit 1
read -rs -p "Inventá tu clave de dueño (mínimo 8, no se ve al escribir) y tocá Enter: " a; echo
read -rs -p "Escribila otra vez y tocá Enter: " b; echo
[ "$a" = "$b" ] || { echo "❌ No coinciden. Volvé a correr el comando."; exit 1; }
[[ "$a" =~ ^[A-Za-z0-9._@#%+=!-]{8,}$ ]] || { echo "❌ Usá 8 o más letras (sin ñ ni tildes), números o . _ @ # % + = ! - y sin espacios."; exit 1; }
printf %s "$a" | vercel env add LOCAL_METRICAS_CLAVE_DUENO production -y --force >/dev/null 2>&1 || { echo "❌ No se pudo guardar en Vercel. Avisale a Claude."; exit 1; }
unset a b
echo "Clave guardada. Publicando, tarda un minuto y medio…"
id=$(gh run list --workflow deploy.yml --branch main --limit 1 --json databaseId -q '.[0].databaseId')
gh run rerun "$id" >/dev/null && sleep 6 && gh run watch "$id" --exit-status >/dev/null 2>&1 && echo "✅ LISTO: ya podés entrar a Métricas con tu clave." || echo "❌ La clave se guardó pero no se pudo publicar. Avisale a Claude."
