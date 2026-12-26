#!/usr/bin/env bash
# Prépare les données de mesure de la lecture fréquente (GET /sondages/{id}/resultats) :
# un admin crée un sondage, 20 membres y votent. Affiche ensuite les variables à exporter.
# Usage, stack lancée (docker compose up -d --build) : source scripts/preparer-mesure.sh
set -euo pipefail

AUTH=${AUTH:-http://localhost:3001}
API=${API:-http://localhost:3000}
MDP="mot-de-passe-de-mesure"
SUFFIXE=$(date +%s)

champ() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
  if(!s){console.error("Réponse vide : le service a-t-il refusé la requête ?");process.exit(1)}
  console.log(JSON.parse(s)[process.argv[1]])})' "$1"; }

# Un conteneur « Started » n'écoute pas encore forcément : on attend que /sante réponde (30 s max).
attendre() {
  for _ in $(seq 1 30); do curl -sf -o /dev/null "$1/sante" && return 0; sleep 1; done
  echo "$1 ne répond pas : la stack est-elle lancée (docker compose ps) ?" >&2; return 1
}
attendre "$AUTH"
attendre "$API"

jeton() { # inscrit l'adresse si besoin, puis renvoie son jeton d'accès
  curl -s -o /dev/null -X POST "$AUTH/auth/inscription" -H 'content-type: application/json' \
    -d "{\"email\":\"$1\",\"motDePasse\":\"$MDP\"}"
  curl -sf -X POST "$AUTH/auth/connexion" -H 'content-type: application/json' \
    -d "{\"email\":\"$1\",\"motDePasse\":\"$MDP\"}" | champ jetonAcces
}

JETON_ADMIN=$(jeton admin@exemple.fr)   # admin par ROLES_ADMIN dans compose.yaml

SONDAGE_ID=$(curl -sf -X POST "$API/sondages" -H 'content-type: application/json' \
  -H "Authorization: Bearer $JETON_ADMIN" \
  -d '{"question":"Où organiser la réunion ?","options":["Aix","Toulon","Nice"],"mode":"unique",
       "periode":{"debut":"2026-01-01T00:00:00Z","fin":"2027-12-31T00:00:00Z"},"associationId":"association-mesure"}' \
  | champ id)

OPTIONS=(Aix Toulon Nice)
for i in $(seq 1 20); do
  J=$(jeton "membre$i-$SUFFIXE@exemple.fr")
  curl -sf -o /dev/null -X POST "$API/sondages/$SONDAGE_ID/votes" -H 'content-type: application/json' \
    -H "Authorization: Bearer $J" -d "{\"options\":[\"${OPTIONS[$((i % 3))]}\"]}"
done

export JETON_ADMIN SONDAGE_ID
echo "SONDAGE_ID=$SONDAGE_ID (20 votes)"
echo "Jeton valable 15 minutes : relancer le script pour en obtenir un nouveau."
