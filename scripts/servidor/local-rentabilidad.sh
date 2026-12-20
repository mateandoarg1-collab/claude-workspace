#!/bin/bash
# Rentabilidad del local (scripts/local-rentabilidad.mjs) sola, cada 15 min en DonWeb (Juampi, 20-dic-2026: la de cada
# hora quedaba atrasada respecto de la venta del día que muestra Métricas). No actualiza el repo: eso lo hacen
# tienda-rentabilidad.sh (22 de cada hora) y leer-metricas.sh (7 y 37). Mismo candado que el paso del local en
# tienda-rentabilidad.sh, para que nunca corran dos a la vez (si hay una corriendo, esta vuelta se saltea).
echo "== $(date '+%F %T')"
cd /root/claude-workspace || exit 1
MATEANDO_CLAVES=/root/mateando/claves flock -n /root/mateando/.local-rentabilidad timeout 10m node scripts/local-rentabilidad.mjs
