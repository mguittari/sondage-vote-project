#!/usr/bin/env bash
# Mesure la lecture fréquente GET /sondages/{id}/resultats (TP-06).
# Prépare les données (scripts/preparer-mesure.sh), puis lance autocannon.
# Usage : bash scripts/mesurer-resultats.sh [connexions] [durée en secondes]
#   PowerShell : & "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
# REVALIDATION=1 : chaque requête envoie If-None-Match avec l'ETag courant (mesure des 304).
set -euo pipefail
cd "$(dirname "$0")/.."

CONNEXIONS=${1:-20}
DUREE=${2:-10}

source scripts/preparer-mesure.sh
URL="$API/sondages/$SONDAGE_ID/resultats"

ENTETES=(-H "Authorization=Bearer $JETON_ADMIN")
if [ "${REVALIDATION:-0}" = "1" ]; then
  # Une première lecture normale donne l'ETag que le « client » a en cache.
  ETAG=$(curl -s -D - -o /dev/null -H "Authorization: Bearer $JETON_ADMIN" "$URL" \
    | grep -i '^etag:' | cut -d' ' -f2 | tr -d '\r')
  [ -n "$ETAG" ] || { echo "Pas d'ETag dans la réponse : le service est-il à jour ?" >&2; exit 1; }
  echo "Revalidation avec If-None-Match: $ETAG"
  ENTETES+=(-H "If-None-Match=$ETAG")
fi

echo "Mesure : $CONNEXIONS connexions, $DUREE s, GET /sondages/$SONDAGE_ID/resultats"
npx -y autocannon -c "$CONNEXIONS" -d "$DUREE" "${ENTETES[@]}" "$URL"
