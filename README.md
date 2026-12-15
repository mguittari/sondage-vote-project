# Sondages pour associations

## Référents

- Enzo : `auth-service`
- Svetlana : `sondage-service`
- Mattias : Worker

## Démarrage

Prérequis : Node.js 22, npm et Docker Compose.

```bash
docker compose up --build
```

- Arrêter : `docker compose down`
- Authentification : http://localhost:3001/docs
- Sondages : http://localhost:3000/docs

## Développement et vérification

Installer les dépendances dans chaque service :

```bash
cd auth-service # ou sondage-service
npm ci
npm run dev
```

Le service sondage persiste dans PostgreSQL (`SondageRepositoryPostgres`, schéma dans
`sondage-service/db/schema.sql`, verrouillage optimiste par colonne `version`).
`SondageRepositoryMemoire` sert aux tests sans base : il copie le sondage à chaque lecture et
enregistrement, si bien que modifier un sondage chargé ne change rien avant `enregistrer`.

## Routes de l'API (service sondage)

Contrat complet : `sondage-service/openapi.yaml`, servi sur http://localhost:3000/docs.

| Méthode | Route | Rôle | Succès | Erreurs possibles |
|---|---|---|---|---|
| `GET` | `/sante` | Sonde de santé | 200 | – |
| `POST` | `/sondages` | Créer un sondage | 201 + `Location` | 400, 422, 500 |
| `GET` | `/sondages?associationId=…&limite=…&curseur=…` | Lister les sondages d'une association, paginés par curseur | 200 | 400, 500 |
| `GET` | `/sondages/{id}` | Consulter un sondage | 200 | 400, 404, 500 |
| `GET` | `/sondages/{id}/resultats` | Consulter les résultats | 200 | 400, 404, 500 |
| `POST` | `/sondages/{id}/votes` | Voter | 201 + `Location` | 400, 404, 409, 422, 500 |

Toute autre route répond `404` (`route-inconnue`). Toutes les erreurs sont au format Problem
Details (RFC 9457), `Content-Type: application/problem+json`, avec un `type` stable de la forme
`https://exemple.fr/problemes/<code>`.

## Ce qui peut échouer, route par route

| Route | Entrée mal formée | Ressource absente | Règle métier | Conflit |
|---|---|---|---|---|
| `POST /sondages` | JSON, champ, `mode` ou date invalide ; texte trop long | Association | Question vide ; moins de deux options ; options en double ; début ≥ fin | – |
| `GET /sondages` | `associationId` absent ; `limite` ou `curseur` invalide | – (page vide) | – | – |
| `GET /sondages/{id}` | `id` non UUID | Sondage | – | – |
| `GET /sondages/{id}/resultats` | `id` non UUID | Sondage | – | – |
| `POST /sondages/{id}/votes` | `id` non UUID ; JSON ou champ invalide ; texte trop long | Sondage | Votant non membre ; aucun choix ; option inconnue ; choix en double ; plusieurs choix en mode « unique » | Sondage fermé ; déjà voté ; écriture concurrente |

`GET /sante` n'a ni entrée ni échec métier.

## Erreurs et statuts

| Erreur | Statut | Route |
|---|---|---|
| `requete-invalide` (JSON illisible), `entree-invalide` (champ) | 400 | `POST /sondages`, `POST /sondages/{id}/votes` |
| `entree-invalide` (`associationId` absent, `limite` invalide), `requete-sondages-invalide` (curseur illisible) | 400 | `GET /sondages` |
| `entree-invalide` (`id` non UUID) | 400 | Toutes les routes `/sondages/{id}…` |
| `jeton-invalide` (absent, invalide ou expiré) | 401 | Toutes les routes `/sondages…` |
| `role-insuffisant` | 403 | `POST /sondages` (rôle `admin` requis) |
| `membre-requis` | 403 | `POST /sondages/{id}/votes` |
| `sondage-introuvable` | 404 | Toutes les routes `/sondages/{id}…` |
| `route-inconnue` | 404 | Toute route absente du contrat |
| `sondage-hors-periode`, `deja-vote`, `conflit-ecriture` | 409 | `POST /sondages/{id}/votes` |
| `question-vide`, `options-insuffisantes`, `options-en-double`, `periode-invalide`, `association-introuvable` | 422 | `POST /sondages` |
| `bulletin-vide`, `option-inconnue`, `choix-en-double`, `choix-unique-depasse` | 422 | `POST /sondages/{id}/votes` |
| `erreur-interne` (toute erreur inattendue, journalisée côté serveur, sans détail dans la réponse) | 500 | Toutes les routes métier |

- **400 ou 422 ?** 400 si la forme est mauvaise (`debut: "hier"`) ; 422 si la requête est bien
  formée mais enfreint une règle métier (`debut` après `fin`).
- **409 ou 422 ?** 409 si l'état actuel du sondage bloque une demande valable (sondage terminé, déjà
  voté) ; 422 si c'est son contenu qu'il faut corriger (option inconnue).
- **401 ou 403 ?** 401 si on ne sait pas qui demande ; 403 si on le sait, mais que son rôle ou son
  appartenance à l'association ne le permet pas.
- **Cas particulier.** `association-introuvable` donne 422, pas 404 : elle porte sur une valeur du
  corps, pas sur l'URL.

## Contrats et commandes utiles

| Commande | Rôle |

| Commande | Action |
|---|---|
| `npm test` | Tests unitaires et HTTP |
| `npm run test:integration` | Tests d'intégration |
| `npm run typecheck` | Vérification TypeScript |
| `npm run test:architecture` | Vérification des dépendances entre couches |
| `npm run lint:contrat` | Validation OpenAPI |

Les tests d'intégration du service sondage nécessitent PostgreSQL :

```bash
docker compose up -d postgres
```

## Mesures de performance (TP-06)

Lecture fréquente mesurée : `GET /sondages/{id}/resultats` (résultats d'un sondage de 20 votes),
avec un jeton admin valide.

**Conditions** : Intel Core i5-1135G7 (4 cœurs / 8 threads), 16 Go de RAM, Windows 11, Docker 29.9.3
(toute la stack sur le même poste que l'injecteur de charge), Node.js 22.23.5, autocannon 9.0.0 ;
20 connexions simultanées pendant 10 s.

**Commandes** (PowerShell, depuis la racine du dépôt, stack lancée par `docker compose up -d --build`).
`CACHE_RESULTATS` n'est lue qu'au démarrage : `docker compose up -d sondage-service` recrée le conteneur
avec la nouvelle valeur (vérifier avec `docker compose logs sondage-service | Select-String "Cache"`).

```powershell
# Sans cache applicatif
$env:CACHE_RESULTATS = "off"; docker compose up -d sondage-service
& "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
# Avec cache-aside (valeur par défaut : on)
Remove-Item Env:CACHE_RESULTATS; docker compose up -d sondage-service
& "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
# Revalidation : chaque requête envoie If-None-Match avec l'ETag courant
$env:REVALIDATION = "1"; & "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh; Remove-Item Env:REVALIDATION
```

En bash : `CACHE_RESULTATS=off docker compose up -d sondage-service`, puis `bash scripts/mesurer-resultats.sh`
(`REVALIDATION=1 bash scripts/mesurer-resultats.sh` pour la revalidation).

Le script inscrit un admin et 20 membres, crée un sondage, fait voter les membres
(`scripts/preparer-mesure.sh`), puis lance
`npx autocannon -c 20 -d 10 -H "Authorization=Bearer <jeton>" [-H "If-None-Match=<etag>"] http://localhost:3000/sondages/<id>/resultats`.

| Scénario (2026-12-15) | Débit moyen | Latence p50 | Latence p99 | Octets par réponse | Réponses | Part de 304 | Part de 429 |
|---|---|---|---|---|---|---|---|
| Référence, avant TP-06 (ni ETag, ni cache) | 1 369 req/s | 13 ms | 26 ms | ~350 | 100 % 200 | 0 % | 0 % |
| Sans cache applicatif (`CACHE_RESULTATS=off`, ETag calculé) | 1 335 req/s | 13 ms | 27 ms | ~410 | 100 % 200 | 0 % | 0 % |
| Avec cache-aside Redis (TTL 60 s) | 3 286 req/s | 5 ms | 17 ms | ~415 | 100 % 200 | 0 % | 0 % |
| Cache-aside + revalidation `If-None-Match` | 3 805 req/s | 4 ms | 10 ms | ~175 (en-têtes seuls) | 100 % 304 | 100 % | 0 % |

Lecture : l'ETag ne coûte presque rien (1 369 → 1 335 req/s, dans la variation d'une mesure à
l'autre). Le cache-aside multiplie le débit par ~2,5 et divise la p99 par ~1,6 : on remplace trois
requêtes PostgreSQL par un `GET` Redis. La revalidation ajoute peu côté serveur (les résultats sont
toujours lus pour calculer l'ETag), mais divise par ~2,4 les octets envoyés et resserre la p99.
Le limiteur n'existe pas encore : aucune réponse 429.

## TP-05 – Partie B : événement SondageClos

Le cas d'usage `CloturerSondage` autorise le créateur du sondage et les administrateurs à le clôturer
(`POST /sondages/{id}/cloture`, sinon `403 cloture-reservee`). Il enregistre la clôture
(colonne `cloture_le`) **avant** de publier `SondageClos` par le port `PublieurEvenements`.
Une seconde clôture est refusée (`409 sondage-deja-clos`) et ne republie rien ; un vote après la
clôture est refusé (`409 sondage-clos`).

L'événement contient un identifiant propre, une date ISO 8601, le sondage, son association,
sa question, toutes ses options et les choix de chaque bulletin (sans l'identité des votants).
Le consommateur peut ainsi calculer les résultats sans rappeler l'API.

`PublieurEvenementsMemoire` conserve les événements pour les tests ; `main.ts` branche
`PublieurEvenementsRabbitmq` (partie C, avec le worker).

Pour une base existante, depuis la racine du dépôt, appliquer la migration sans supprimer le volume :

~~~powershell
Get-Content sondage-service/db/migrations/005-cloture-sondage.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U app -d sondage
~~~

Tests : depuis `sondage-service`, lancer `npm test`, `npm run typecheck` et `npm run test:architecture`.
Les tests de publication sont dans `test/unit/cloturer-sondage.test.ts`.
Attention : les tests d'intégration font un `TRUNCATE` ; utiliser une base dédiée avec `DATABASE_URL`.

Limite actuelle : si la publication échoue après l'enregistrement, le sondage reste clos et
l'événement peut manquer. Une outbox permettra d'enregistrer la clôture et l'événement dans
la même transaction, puis de réessayer la publication indépendamment (suite du TP).
