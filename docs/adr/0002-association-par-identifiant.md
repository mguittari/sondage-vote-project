# ADR 0002 - Référencer l'association par son identifiant

- Statut : accepté
- Date : 2026-12-14

## Contexte

Un sondage appartient à une association, et seuls les membres de celle-ci peuvent y voter. Il faut
décider ce que `Sondage` connaît de l'association. Aucune de ses règles (options, période, vote
unique) n'utilise le nom ou les membres, et aucun cas d'usage ne crée ni ne modifie d'association.

## Options envisagées

1. Objet `Association` dans `Sondage` : données accessibles directement ; mais il faut la charger
   avec chaque sondage, et les deux agrégats sont couplés.
2. Identifiant `associationId` seul : agrégats indépendants, sondage simple à charger et à tester ;
   mais l'existence et l'appartenance se vérifient hors de l'entité.

## Décision

`Sondage` ne garde que `associationId`. `CreerSondage` vérifie que l'association existe par le port
`AssociationRepository`, et `Voter` que le votant en est membre par le port `MembreRepository`.
L'entité `Association`, inutilisée, est supprimée du domaine.

## Conséquences

- Plus facile : faire évoluer et tester `Sondage` sans connaître les associations.
- Plus difficile : afficher le nom de l'association avec un sondage demande une lecture séparée.
- À surveiller : tout nouveau cas d'usage doit faire lui-même ces vérifications ; l'entité
  `Association` sera à recréer si l'on doit créer ou renommer une association.
