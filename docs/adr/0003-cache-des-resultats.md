# ADR 0003 - Mettre en cache les résultats des sondages

- Statut : accepté
- Date : 2026-12-15

## Contexte

`GET /sondages/{id}/resultats` est la lecture la plus fréquente du service : les membres la
rechargent pendant toute la durée d'un sondage. Sans cache, chaque appel lit le sondage, ses
options et ses votes (trois requêtes PostgreSQL), puis recompte les choix. Les résultats ne
changent pourtant qu'à deux moments : un vote et la clôture.

Contraintes :

- un membre qui vient de voter doit voir son vote dans les résultats (pas de donnée périmée après
  une écriture) ;
- le service doit pouvoir tourner en plusieurs instances, qui verraient alors le même état ;
- ni le domaine ni les cas d'usage ne doivent connaître le mécanisme de cache ;
- une panne du cache ne doit pas rendre la route indisponible.

Mesures de référence (README, « Mesures de performance ») : 20 connexions pendant 10 s, sondage de
20 votes, toute la stack et autocannon sur le même portable.

| Scénario | Débit moyen | p50 | p99 | Octets par réponse |
|---|---|---|---|---|
| Sans cache applicatif (ETag seul) | 1 335 req/s | 13 ms | 27 ms | ~410 |
| Cache-aside Redis | 3 286 req/s | 5 ms | 17 ms | ~415 |
| Cache-aside + revalidation (`304`) | 3 805 req/s | 4 ms | 10 ms | ~175 |

## Options envisagées

1. **Aucun cache applicatif, ETag seul** : rien à invalider, jamais de donnée périmée. Mais chaque
   requête, `304` compris, va en base : le débit reste celui de la référence (1 335 req/s,
   p99 27 ms), et la charge sur PostgreSQL croît avec le nombre de lecteurs.
2. **Cache Redis avec TTL seul, sans invalidation** : simple, et aussi rapide en lecture que
   l'option 3. Mais après un vote, les résultats restent faux jusqu'à l'expiration : le membre
   ne voit pas son vote pendant au plus un TTL. Un TTL court réduit ce délai, mais aussi le gain.
3. **Cache mémoire dans chaque instance** : pas de dépendance réseau. Mais avec deux instances,
   l'invalidation faite par l'une n'atteint pas le cache de l'autre, qui sert alors une valeur
   périmée ; chaque instance doit aussi se remplir séparément.
4. **Cache-aside dans Redis, invalidé à chaque écriture, avec un TTL de sécurité, plus l'ETag** :
   débit × 2,5 et p99 divisée par 1,6 par rapport à l'option 1 ; la revalidation divise en plus
   par 2,4 les octets envoyés. Le cache est partagé entre les instances. En contrepartie : un
   décorateur de plus à maintenir, une dépendance à Redis, et une fenêtre de course décrite
   ci-dessous.

## Décision

Option 4. Un décorateur `ConsulterResultatsEnCache` enveloppe le cas d'usage de lecture
(lecture de Redis, sinon de la base, puis écriture dans Redis avec un TTL de 60 s). Un décorateur
`SondageRepositoryInvalidant` supprime l'entrée après chaque `enregistrer()` réussi, ce qui couvre
le vote et la clôture. La route calcule un ETag fort à partir de la représentation, renvoie
`Cache-Control: no-cache`, et répond `304` sans corps quand `If-None-Match` correspond.
`CACHE_RESULTATS=off` coupe le cache applicatif pour mesurer sans.

## Conséquences

- Plus facile : absorber beaucoup de lectures sans charger PostgreSQL ; ajouter une instance du
  service sans perdre la cohérence du cache ; tester les décorateurs avec un cache en mémoire,
  sans changer le domaine ni les cas d'usage.
- Plus difficile : toute nouvelle écriture des résultats doit passer par `enregistrer()` du
  repository décoré, sinon le cache n'est pas invalidé.
- Fenêtre de course acceptée : une lecture qui a lu l'ancienne valeur en base juste avant un
  vote peut l'écrire dans Redis juste après l'invalidation. Cette valeur périmée vit au plus
  60 s : c'est le rôle du TTL de sécurité.
- Panne de Redis : la lecture passe par la base (débit de l'option 1). En revanche, une
  invalidation ratée n'est pas ignorée : la requête répond une erreur `500`, alors que le vote
  est déjà enregistré en base. On préfère signaler l'erreur plutôt que de laisser croire que le
  cache est à jour ; l'entrée éventuellement restée dans Redis expire avec le TTL.
  Depuis l'ajout du limiteur de débit, qui utilise aussi Redis, une panne de Redis fait répondre
  `500` à la route avant la lecture du cache. Le repli sur la base ne joue donc plus.
- À surveiller : les mesures ont été prises une seule fois par scénario, sur un poste partagé
  avec l'injecteur de charge, avec un sondage de 20 votes. Avec plus de votes, la lecture sans
  cache coûterait davantage. Il faudra remesurer quand le limiteur de débit sera en place.
