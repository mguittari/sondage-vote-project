#!/usr/bin/env bash
# Mesure la lecture fréquente GET /sondages/{id}/resultats (TP-06).
# Prépare les données (scripts/preparer-mesure.sh), puis lance autocannon.
# Usage : bash scripts/mesurer-resultats.sh [connexions] [durée en secondes]
#   PowerShell : & "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
set -euo pipefail
cd "$(dirname "$0")/.."

CONNEXIONS=${1:-20}
DUREE=${2:-10}

source scripts/preparer-mesure.sh

echo "Mesure : $CONNEXIONS connexions, $DUREE s, GET /sondages/$SONDAGE_ID/resultats"
npx -y autocannon -c "$CONNEXIONS" -d "$DUREE" \
  -H "Authorization=Bearer $JETON_ADMIN" \
  "$API/sondages/$SONDAGE_ID/resultats"
