# ADR 0001 - Paginer la liste des sondages par curseur

- Statut : accepté
- Date : 2026-12-14

## Contexte

`GET /sondages` renvoie une liste qui grandit et peut changer pendant qu'un client la parcourt.
Les pages doivent rester rapides, sans répéter ni sauter de sondage.

## Options envisagées

1. Offset (`LIMIT 20 OFFSET 40`) : simple, accès direct à la page N ; mais les pages lointaines
   sont lentes et un ajout ou une suppression décale les suivantes (doublons, oublis).
2. Curseur (`WHERE (debut, id) < (…) LIMIT 20`) : rapide à toute profondeur avec un index, sans
   décalage ; mais pas d'accès direct à la page N, et un curseur à encoder et valider.

## Décision

Pagination par curseur, triée par `debut` puis `id` décroissants (`id` départage les dates égales).
L'API renvoie la position suivante dans `prochainCurseur`, un jeton opaque, `null` en fin de liste.

## Conséquences

- Plus facile : parcourir toute la liste de façon stable, à coût constant par page.
- Plus difficile : afficher un numéro de page ou revenir en arrière.
- À surveiller : `debut` ne doit pas changer après la création ; tout nouveau tri demande un index
  et un curseur adaptés.
