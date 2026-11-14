> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: light · Source: run 26-11-14 avis-recettes (reviews standards/spec, § 21) · Ancre: pocketbase/pb_hooks/lib/review-digest-runner.js (`runReviewDigest`), pocketbase/pb_hooks/review-digest.pb.js

# Digest : écriture quotidienne du curseur pour les comptes à préférence off

- **Constat** : le runner parcourt tous les comptes à email réel et avance `recipeReviewsNotifiedAt` au début du run même quand `notifyRecipeReviews` est faux, pour satisfaire la ligne de `Testing Decisions` « préférence off → curseur avancé ». Coût : une écriture `users` par compte et par jour, y compris les comptes de migration ; une activation hors UI peut aussi rattraper jusqu'à un jour d'avis antérieurs.
- **Impact** : charge d'écriture inutile à l'échelle du déploiement ; sémantique du curseur (« dernier résumé envoyé ») approximative pour les comptes qui ne reçoivent rien. Le toggle du ticket 07 remet déjà le curseur à maintenant, ce qui couvre le parcours normal.
- **Reco** : décider si la ligne de test peut être resserrée à « aucun email, curseur non touché pour un compte off » (le toggle couvre l'activation), ou batcher les mises à jour / n'écrire que si la valeur change. Si le contrat change, mettre à jour `Testing Decisions`, le runner, les tests et le probe ; le comportement actuel est conforme à la spec et ne doit pas être « corrigé » sans cette décision.
