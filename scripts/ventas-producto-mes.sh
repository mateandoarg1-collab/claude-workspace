#!/bin/zsh
# Corre a diario por launchd (com.mateando.ventas-producto): planilla "Ventas por producto y canal (mensual)".
cd /Users/jpcipolletta/claude-workspace
set -a; . ./.env.local; . ~/.claude/.shopify; set +a
date; /opt/homebrew/bin/npx tsx scripts/ventas-producto-mes.ts
