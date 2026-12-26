# Sondages pour associations

Projet de sondages pour associations étudiantes, construit au fil des TP d'architecture propre.
Un administrateur crée un sondage, un utilisateur authentifié vote pendant sa période d'ouverture,
et le créateur ou un administrateur peut le clôturer. La clôture déclenche un calcul de résultats
dans un worker ; la création déclenche une notification simulée. Le code source et les contrats
présents dans ce dépôt constituent l'état actuel du projet.

## Travail réalisé

| Étape | Réalisation | Où la retrouver |
|---|---|---|
| TP-01 — domaine et cas d'usage | Agrégat `Sondage`, objet valeur `PeriodeSondage`, modes de choix unique/multiple, vote unique par utilisateur, création et vote avec ports et doublures en mémoire | `sondage-service/src/domain`, `sondage-service/src/application`, `sondage-service/test/unit` |
| TP-02 — persistance et HTTP | Schéma PostgreSQL, repository avec version pour détecter les écritures concurrentes, pagination par curseur, routes Fastify, contrats OpenAPI et tests d'intégration/HTTP | `sondage-service/db`, `sondage-service/src/infrastructure`, `docs/adr`, `sondage-service/openapi.yaml` |
| TP-03 — erreurs | Validation des entrées avec Zod, inventaire des erreurs, traduction centralisée en Problem Details et tests de la matrice d'erreurs | `sondage-service/src/infrastructure/http`, `sondage-service/test/http` |
| TP-04 — authentification | Inscription, connexion, JWT RS256, JWKS, refresh tokens opaques à rotation, déconnexion, contrôle du rôle admin et identité du votant issue du jeton | `auth-service`, `sondage-service/src/infrastructure/auth`, `TP-04_Bruno.yml` |
| TP-05 — événements | Clôture et publication de `SondageClos`, worker de calcul avec reprises et file de rejet, registre d'idempotence, événement `SondagePublie` et notification simulée | `sondage-service/src/application/evenements`, `contrats/evenements`, `worker` |
| TP-06 — performance et limitation | Mesures avant et après, limiteur de débit partagé dans Redis (5 connexions et 300 requêtes API par minute et par IP, sinon `429`), ETag et `304` sur les résultats, cache-aside Redis invalidé à chaque écriture | `scripts`, `*/src/infrastructure/redis`, `sondage-service/src/infrastructure/cache`, `docs/adr/0003-cache-des-resultats.md`, `TP-06_Bruno.yml` |

## Architecture et décisions

Les services TypeScript séparent `domain` (invariants métier), `application` (cas d'usage et
ports) et `infrastructure` (HTTP, PostgreSQL, cryptographie, RabbitMQ). `main.ts` assemble
les adaptateurs. Les tests de dépendances entre couches sont exécutés par
`npm run test:architecture`. Le worker Python sépare les cas d'usage de ses adaptateurs
RabbitMQ, PostgreSQL et de journalisation.

```text
Client ──HTTP──> auth-service ──PostgreSQL──> base auth
   │                 └── JWKS ──> sondage-service
   └──JWT──> sondage-service ──PostgreSQL──> base sondage
                    └──RabbitMQ──> worker ──PostgreSQL──> registre des événements traités
                                      └── logs : résultats et notifications simulées
```

Le sondage ne conserve que `associationId` ; la vérification d'existence et d'appartenance
relève des cas d'usage. La liste est paginée par curseur sur `(debut, id)` décroissant,
avec un index correspondant. Les motivations et conséquences sont détaillées dans
[`docs/adr/0001-pagination-par-curseur.md`](docs/adr/0001-pagination-par-curseur.md),
[`docs/adr/0002-association-par-identifiant.md`](docs/adr/0002-association-par-identifiant.md) et
[`docs/adr/0003-cache-des-resultats.md`](docs/adr/0003-cache-des-resultats.md).
Le contrat HTTP est dans les deux fichiers `openapi.yaml` ; les contrats d'événements JSON
Schema et leurs paramètres de transport sont dans `contrats/evenements`.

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
- RabbitMQ : http://localhost:15672 (`guest` / `guest`, configuration locale de Compose)

Au premier démarrage, `postgres/init.sh` crée les bases `auth` et `sondage` et applique
leurs schémas. Le volume `pgdata` conserve les données entre deux démarrages. Pour une base
créée avant l'ajout de la clôture, appliquer la migration indiquée plus bas.

### Parcours de l'API

1. Inscrire un compte via `POST /auth/inscription`, puis récupérer `jetonAcces` et
   `refreshToken` via `POST /auth/connexion` sur le port 3001. Avec la configuration Compose,
   `admin@exemple.fr` reçoit le rôle `admin` à l'inscription.
2. Envoyer `Authorization: Bearer <jetonAcces>` aux routes du service sondage. Créer un
   sondage avec `POST /sondages`, puis le consulter ou le lister sur le port 3000.
3. Utiliser un autre compte pour `POST /sondages/{id}/votes`, puis consulter
   `GET /sondages/{id}/resultats`. Clôturer avec `POST /sondages/{id}/cloture` ; les votes
   suivants sont refusés.
4. Consulter `docker compose logs worker` pour voir le calcul des résultats et les
   notifications simulées. Les schémas de requête et de réponse sont dans les pages `/docs`.

Le fichier `TP-04_Bruno.yml` fournit un scénario de vérification des jetons.

## Développement et vérification

Installer les dépendances dans chaque service :

```bash
cd auth-service # ou sondage-service
npm ci
npm run dev
```

En dehors de Compose, définir les variables d'environnement nécessaires avant `npm run dev` :
`DATABASE_URL` pour les deux services, `JWKS_URL` et `AMQP_URL` pour le service sondage.
Les valeurs et dépendances utilisées dans Compose sont dans `compose.yaml`.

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
| `POST` | `/sondages/{id}/cloture` | Clôturer le sondage | 200 | 400, 403, 404, 409, 500 |

Les routes `/sondages…` sont limitées par minute et par IP (`429`) et exigent un JWT valide (`401`). La création exige le rôle
`admin` (`403`) ; le vote et la clôture appliquent leurs règles d'autorisation (`403`).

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
| `POST /sondages/{id}/cloture` | `id` non UUID | Sondage | Demandeur ni créateur ni administrateur | Déjà clos ; écriture concurrente |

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
| `cloture-reservee` | 403 | `POST /sondages/{id}/cloture` |
| `sondage-introuvable` | 404 | Toutes les routes `/sondages/{id}…` |
| `route-inconnue` | 404 | Toute route absente du contrat |
| `sondage-hors-periode`, `sondage-clos`, `deja-vote`, `conflit-ecriture` | 409 | `POST /sondages/{id}/votes` |
| `sondage-deja-clos`, `conflit-ecriture` | 409 | `POST /sondages/{id}/cloture` |
| `question-vide`, `options-insuffisantes`, `options-en-double`, `periode-invalide`, `association-introuvable` | 422 | `POST /sondages` |
| `bulletin-vide`, `option-inconnue`, `choix-en-double`, `choix-unique-depasse` | 422 | `POST /sondages/{id}/votes` |
| `trop-de-requetes` (limite par minute et par IP, avec `Retry-After`) | 429 | Toutes les routes `/sondages…` ; `POST /auth/connexion` (service d'authentification) |
| `erreur-interne` (toute erreur inattendue, journalisée côté serveur, sans détail dans la réponse) | 500 | Toutes les routes métier |

- **400 ou 422 ?** 400 si la forme est mauvaise (`debut: "hier"`) ; 422 si la requête est bien
  formée mais enfreint une règle métier (`debut` après `fin`).
- **409 ou 422 ?** 409 si l'état actuel du sondage bloque une demande valable (sondage terminé, déjà
  voté) ; 422 si c'est son contenu qu'il faut corriger (option inconnue).
- **401 ou 403 ?** 401 si on ne sait pas qui demande ; 403 si on le sait, mais que son rôle ou son
  appartenance à l'association ne le permet pas.
- **Cas particulier.** `association-introuvable` donne 422, pas 404 : elle porte sur une valeur du
  corps, pas sur l'URL.

## Authentification et autorisations (TP-04)

`auth-service` expose l'inscription, la connexion, le rafraîchissement et la déconnexion,
ainsi que `/.well-known/jwks.json`. Les mots de passe sont hachés avec Argon2. Le jeton
d'accès est un JWT RS256 valable 15 minutes ; le service sondage vérifie sa signature,
son émetteur et son audience avec les clés publiques JWKS. Le refresh token est opaque,
conservé en base sous forme d'empreinte et valable 7 jours. Chaque rafraîchissement le
remplace ; une réutilisation détectée révoque sa famille. La déconnexion révoque cette
famille, mais un jeton d'accès déjà émis reste valable jusqu'à son expiration.

La création est réservée au rôle `admin`. Le votant est l'identité du JWT et ne peut pas
être choisi dans le corps de la requête. Le créateur du sondage ou un administrateur peut
le clôturer. Le détail des corps, statuts et réponses est dans `auth-service/openapi.yaml`
et `sondage-service/openapi.yaml`.

## Contrats et commandes utiles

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

Exécuter les scripts npm depuis le dossier de chaque service, par exemple
`cd sondage-service` puis `npm test`. Les tests d'intégration de `sondage-service`
font un `TRUNCATE` : utiliser une base dédiée avec `DATABASE_URL`, jamais une base
contenant des données à conserver. Pour le worker, installer `worker/requirements.txt`
puis lancer `python -m unittest discover -s worker` depuis la racine.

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
# Relever les limites de débit (5 connexions et 300 requêtes API par minute et par IP), sinon 429
$env:LIMITE_CONNEXION_PAR_MINUTE = "1000"; $env:LIMITE_API_PAR_MINUTE = "1000000"; docker compose up -d
# Sans cache applicatif
$env:CACHE_RESULTATS = "off"; docker compose up -d sondage-service
& "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
# Avec cache-aside (valeur par défaut : on)
Remove-Item Env:CACHE_RESULTATS; docker compose up -d sondage-service
& "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh
# Revalidation : chaque requête envoie If-None-Match avec l'ETag courant
$env:REVALIDATION = "1"; & "C:\Program Files\Git\bin\bash.exe" scripts/mesurer-resultats.sh; Remove-Item Env:REVALIDATION
# Remettre les limites normales
Remove-Item Env:LIMITE_CONNEXION_PAR_MINUTE, Env:LIMITE_API_PAR_MINUTE; docker compose up -d
```

En bash : `export LIMITE_CONNEXION_PAR_MINUTE=1000 LIMITE_API_PAR_MINUTE=1000000`, `CACHE_RESULTATS=off docker compose up -d sondage-service`, puis `bash scripts/mesurer-resultats.sh`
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
Mesures faites avant l'ajout du limiteur : aucune réponse 429.

## Vérification du limiteur de débit (TP-06)

Essai complet du 2026-12-26, stack lancée par `docker compose up -d --build` et requêtes de
`TP-06_Bruno.yml` : la requête « Connexion ratée », envoyée six fois en moins d'une minute, répond
cinq fois `401`, puis `429`.

Le `429` est au format Problem Details (`trop-de-requetes`), avec `Retry-After`,
`RateLimit-Limit` et `RateLimit-Remaining`. `/sante` et `/docs` ne sont pas limitées.
Les tests `limiteur-debit-redis.test.ts` des deux services vérifient, contre un vrai Redis, le
compteur partagé entre deux instances et le respect de la limite par des requêtes simultanées.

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

### Transport, consommation et reprises (parties A et C)

`SondageClos` est publié sur l'échange topic durable `sondages.evenements`, clé
`sondage.clos.v1`, et consommé depuis `sondages.resultats.v1`. Le worker valide le JSON
Schema et l'identifiant de message, calcule le nombre de bulletins et les choix par option,
puis journalise les résultats. `TAUX_ECHEC` simule une panne de publication (0,3 par défaut
dans Compose) afin d'observer les reprises. Après un échec, le message passe par quatre
files temporisées de 1, 2, 4 et 8 secondes ; après cinq tentatives il arrive dans une file
de rejet. Les messages invalides y vont directement. Les traitements sont acquittés
explicitement après succès ou transfert vers une autre file.

## TP-05 – Partie D : idempotence du worker

Le worker conserve les identifiants des événements terminés dans la table PostgreSQL
`evenements_traites`. Le cas d'usage consulte ce registre avant de calculer et de publier les
résultats ; il n'y inscrit l'identifiant qu'après une publication réussie. Un événement reçu
deux fois est donc ignoré après le premier succès, tandis qu'un échec de publication reste
rejouable. Le worker crée la table au démarrage si le volume PostgreSQL existait déjà. Ses
tests unitaires se lancent avec `python -m unittest discover -s worker` après installation de
`worker/requirements.txt`, ou dans l'image Docker du worker.

Si RabbitMQ devient indisponible entre l'enregistrement de la clôture et la publication de
`SondageClos`, la base garde le sondage clos sans que le worker reçoive l'événement. Une outbox
enregistrerait la clôture et l'événement dans la même transaction PostgreSQL ; un processus
distinct publierait ensuite les événements en attente avec des reprises. Le registre traite
les doublons à la réception, mais une panne après la ligne de journal et avant l'inscription
au registre peut encore reproduire cette ligne : le journal n'est pas transactionnel avec la
base.

## TP-05 – Partie E : second événement

La création réussie d'un sondage publie SondagePublie après son enregistrement. Son contrat
est dans contrats/evenements/sondage-publie.schema.json et son transport dans
sondage-publie.transport.json. Il utilise le même échange topic que SondageClos, avec
la clé sondage.publie.v1 et la file distincte sondages.notifications.v1. Le worker
valide le contrat de chaque file, simule la notification des membres de l'association dans
les logs et utilise le registre de la partie D pour éviter une seconde notification lors
d'un rejeu. Les files de retry et de rejet sont propres à ce consommateur.

Extrait observé le 15/12/2026 avec deux événements de démonstration publiés dans RabbitMQ
(commande : docker compose logs worker) :

    worker à l'écoute sur sondages.resultats.v1
    worker à l'écoute sur sondages.notifications.v1
    membres_notifies evenement=271ff34a-5dbe-4518-a794-24648cca234b association=association-test sondage=f734062e-dd3f-4a42-85ef-fa4842f687e4 question=Verification TP05 E
    echec evenement=be0c435f-e018-42b8-8e9a-8accafc0a9ca tentative=1 : Panne simulée de publication des résultats
    evenement=be0c435f-e018-42b8-8e9a-8accafc0a9ca destination=sondages.resultats.v1.retry.1
    echec evenement=be0c435f-e018-42b8-8e9a-8accafc0a9ca tentative=2 : Panne simulée de publication des résultats
    evenement=be0c435f-e018-42b8-8e9a-8accafc0a9ca destination=sondages.resultats.v1.retry.2
    resultats_publies evenement=be0c435f-e018-42b8-8e9a-8accafc0a9ca resultats={"sondageId": "f734062e-dd3f-4a42-85ef-fa4842f687e4", "associationId": "association-test", "nombreVotes": 1, "options": [{"option": "Oui", "nombreChoix": 1}, {"option": "Non", "nombreChoix": 0}]}

Avec TAUX_ECHEC=1, un autre événement de démonstration a échoué cinq fois aux instants
14:07:46, 14:07:47, 14:07:49, 14:07:53 et 14:08:01 (logs du conteneur), puis le worker a
journalisé :

    evenement=4aa3e52a-f9d8-4c42-8535-1845366e003f destination=sondages.resultats.v1.rejet

La file de rejet contenait alors cinq messages de démonstration, dont celui-ci. Le worker a
ensuite été redémarré avec le taux normal de 0.3.

## État actuel et limites connues

- Dans `sondage-service/src/main.ts`, les adaptateurs `AssociationRepository` et
  `MembreRepository` acceptent actuellement toute association et tout membre. Les cas
  d'usage et leurs tests portent les règles, mais le branchement de production ne vérifie
  pas encore ces informations dans une source réelle.
- `SondageClos` et `SondagePublie` sont publiés après l'enregistrement en base. Une panne
  entre ces deux opérations peut laisser l'état enregistré sans événement ; l'outbox
  transactionnelle reste à réaliser. Le registre d'événements traités protège des rejeux
  après succès, sans rendre atomiques les effets journalisés et l'inscription au registre.
- Les « publications » des résultats et les notifications du worker sont des lignes de
  log. Aucun service de notification ni stockage de résultats calculés n'est branché.
- Le cache des résultats et les limiteurs de débit (`POST /auth/connexion` et `/sondages…`)
  utilisent Redis : s'il est indisponible, les routes limitées répondent `500`. Le cache seul
  saurait se replier sur PostgreSQL, mais le limiteur refuse la requête avant.
- Le limiteur compte par adresse IP : les personnes qui partagent une même adresse (réseau de
  l'école, par exemple) partagent aussi la limite. Derrière un proxy, tous les clients auraient
  l'adresse du proxy, car `trustProxy` n'est pas configuré.
- Le limiteur utilise une fenêtre fixe : en envoyant ses requêtes à la fin d'une fenêtre puis au
  début de la suivante, un client peut atteindre brièvement deux fois la limite.
- Une lecture concurrente d'un vote peut remettre d'anciens résultats en cache, pendant 60 s au
  plus (voir l'ADR 0003).
- Les mesures de performance datent d'avant le limiteur et n'ont été prises qu'une fois par
  scénario ; elles restent à refaire avec le limiteur en place.
