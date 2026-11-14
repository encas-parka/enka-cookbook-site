> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: someday · Source: run 26-11-14 avis-recettes (spec § Out of Scope, review) · Ancre: pocketbase/pb_migrations/1794600000_recipe_reviews_stats.js (`recipe_reviews.createdBy`, `cascadeDelete: false`), pocketbase/pb_hooks/reviews.pb.js

# Suppression d'un compte porteur d'avis

- **Constat** : `recipe_reviews.createdBy` est une relation requise avec `cascadeDelete: false`. Supprimer un utilisateur qui porte des avis est donc refusé par PocketBase, et la spec exclut explicitement la politique de suppression/anonymisation des comptes.
- **Impact** : un compte réel ayant laissé un avis ne peut plus être supprimé sans intervention admin manuelle ; l'anonymisation n'est pas définie. Le snapshot `authorName` survit à la suppression du compte, mais la relation `createdBy` reste un blocage.
- **Reco** : trancher la politique (supprimer les avis en cascade, rendre `createdBy` nullable avec conservation du snapshot, ou anonymiser `createdBy`/`authorName` par hook). Toute option touche le schéma PB et l'import ; l'ADR 0013 documente le report actuel. Vérifier aussi le sort des agrégats `recipe_stats` après anonymisation.
