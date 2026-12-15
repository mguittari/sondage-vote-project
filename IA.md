# Usage des IA

| Date | Outil | Ce qui a été demandé | Ce qui a été gardé ou corrigé |
|---|---|---|---|
| 2026-11-26 | Codex (OpenAI) | Explications sur classes, interfaces, entités, ports et cas d'usage en architecture propre. | Choix de placer les règles du sondage dans le domaine et les cas d'usage dans l'application ; adaptation aux conventions du projet. |
| 2026-11-26 | Codex (OpenAI) | Aide à l'écriture de `Voter`, `CreerSondage`, de leurs ports et de leurs tests. | Code adapté à l'agrégat `Sondage` existant ; erreurs et héritage réorganisés après revue ; tests unitaires exécutés. |
| 2026-11-26 | Codex (OpenAI) | Repository de sondages en mémoire, copies défensives, doublures de test et vérification des deux cas d'usage. | Repository et tests conservés après vérification de la copie des votes, options et dates ; 40 tests verts sans Docker, typage et architecture vérifiés. |
| 2026-11-26 | Codex (OpenAI) | Mise à jour du README avec l'état du projet, les référents, les couches et les commandes de test. | Documentation vérifiée contre les fichiers et le contrat HTTP présents dans le dépôt. |
| 2026-12-15 | Claude Code (Anthropic) | Rédaction des commentaires de documentation (style Javadoc) des méthodes d'`auth-service`. | Commentaires raccourcis après relecture : une ligne avant les méthodes, plus les pièges. |
| 2026-12-15 | Claude Code (Anthropic) | Aide à l'écriture du code de l'authentification (TP-04). | Configuration `emetteur` / `audience` ajoutée à l'appel de `generer()` dans `main.ts`, car la connexion échouait. |
| 2026-12-15 | Claude Code (Anthropic) | Aide à l'écriture des tests de l'authentification (TP-04). | Tests adaptés à la configuration du JWT ; 21 tests verts dans `auth-service` et 62 dans `sondage-service`. |
| 2026-12-15 | Claude Code (Anthropic) | Aide pour les requêtes Bruno du scénario de jetons. | Requêtes créées à la main dans Bruno à partir des indications ; jeton collé en dur remplacé par des variables. |
| 2026-12-15 | Codex (OpenAI) | Impl?menter la partie B du TP-05 pour SondageClos. | Code g?n?r? : cl?ture r?serv?e au cr?ateur, ?v?nement et port, publieur m?moire, persistance de la cl?ture et migration additive, tests de publication et de persistance. V?rifications ex?cut?es par l?assistant ; relecture et appropriation par le trin?me ? faire. |
| 2026-12-15 | Codex (OpenAI) | Compléter les parties D et E du TP-05 et vérifier les critères de réussite. | Registre PostgreSQL des événements traités, événement SondagePublie, second consommateur et contrats ajoutés ; tests TypeScript et Python exécutés ; démonstration RabbitMQ et extrait de logs ajoutés au README. Relecture du trinôme à faire. |
