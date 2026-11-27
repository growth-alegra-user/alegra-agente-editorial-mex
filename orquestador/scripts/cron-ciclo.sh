#!/bin/sh
# Corrida programada del ciclo editorial.
#
# Pensado para cron del contenedor o para el scheduler de Coolify:
#   15 6 * * *  /app/scripts/cron-ciclo.sh mx
#
# - No publica: deja propuestas en /app/data/propuestas.
# - Si el ciclo falla, sale con código != 0 y deja el error en el estado.
# - Avisa al canal con el resultado, sin credenciales en el mensaje.

set -eu

MARKET="${1:-mx}"
STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

echo "[$STAMP] ciclo $MARKET"

if node /app/scripts/ciclo.ts --market="$MARKET" --max="${MAX_CONSULTAS:-6}"; then
  echo "[$STAMP] ciclo $MARKET OK"
else
  CODE=$?
  echo "[$STAMP] ciclo $MARKET FALLÓ con código $CODE" >&2
  exit "$CODE"
fi
