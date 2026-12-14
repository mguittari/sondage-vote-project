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
