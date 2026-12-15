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
