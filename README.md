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

Depuis le dossier du service :

`SondageRepositoryMemoire` fait une copie à chaque lecture et enregistrement :
modifier un sondage chargé ne modifie pas la version stockée avant l'appel à
`enregistrer`. Ce stockage est temporaire ; l'adaptateur PostgreSQL du sondage
reste à écrire. Le schéma SQL du service sondage est encore un emplacement vide.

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
| `requete-sondages-invalide` | 400 | `GET /sondages` |
| `entree-invalide` (`id` non UUID) | 400 | Toutes les routes `/sondages/{id}…` |
| `sondage-introuvable` | 404 | Toutes les routes `/sondages/{id}…` |
| `sondage-hors-periode`, `deja-vote`, `conflit-ecriture` | 409 | `POST /sondages/{id}/votes` |
| `question-vide`, `options-insuffisantes`, `options-en-double`, `periode-invalide`, `association-introuvable` | 422 | `POST /sondages` |
| `membre-requis`, `bulletin-vide`, `option-inconnue`, `choix-en-double`, `choix-unique-depasse` | 422 | `POST /sondages/{id}/votes` |

- **400 ou 422 ?** 400 si la forme est mauvaise (`debut: "hier"`) ; 422 si la requête est bien
  formée mais enfreint une règle métier (`debut` après `fin`).
- **409 ou 422 ?** 409 si l'état actuel du sondage bloque une demande valable (sondage terminé, déjà
  voté) ; 422 si c'est son contenu qu'il faut corriger (option inconnue).
- **Cas particuliers.** `association-introuvable` (422, pas 404) et `membre-requis` (422, pas 403)
  portent sur une valeur du corps, pas sur l'URL ni sur un utilisateur authentifié.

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
