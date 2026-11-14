> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: bug · Lane: decision-produit · Urgence: soon · Source: click-through du ticket 09 (run 26-11-14 avis-recettes) · Ancre: svelte-app/src/lib/components/reviews/RecipeReviewsSection.svelte (seul `myReview` est passé à `ReviewForm`), svelte-app/src/lib/components/reviews/ReviewList.svelte (aucune action), règle delete de `recipe_reviews` (`1794600000_recipe_reviews_stats.js`)

# Modération d'un avis : règle serveur sans affordance UI

**Constat** — l'auteur d'une recette peut supprimer un avis d'un autre utilisateur
côté PocketBase (`delete` = `createdBy = auth || recipe.createdBy = auth`) et la
suppression répond `204` au probe comme au click-through. Mais `ReviewList` ne
rend aucune action sur les avis d'autrui, et `RecipeForm` n'est monté que pour
`myReview` : l'auteur de la recette ne voit aucun bouton de suppression sur les
avis des autres. La modération exige l'API ou l'Admin UI.

**Impact** — l'histoire utilisateur 30 de la spec (« supprimer un avis
inapproprié sur ma recette, pour modérer sans passer par l'admin ») n'est pas
couverte. Le backend est prêt ; c'est une fonctionnalité perçue comme absente.

**Reco** — décision produit sur l'affordance (icône poubelle discrète sur la
carte d'un avis non personnel, ou menu d'actions ; libellé « Supprimer cet
avis »). Câbler une action de suppression dans `ReviewList` conditionnée par
« je suis le créateur de la recette et l'avis n'est pas le mien », avec
confirmation et toast, puis rafraîchir les stats. Prévoir un test composant
(ADR 0004) et rejouer le click-through de modération. La règle serveur ne change
pas.
