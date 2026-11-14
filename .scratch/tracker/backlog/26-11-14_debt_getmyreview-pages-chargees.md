> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: suivi du run 26-11-14 avis-recettes (question getMyReview) · Ancre: svelte-app/src/lib/stores/RecipeReviewsStore.svelte.ts (`load`, `#myReviews`), svelte-app/src/lib/services/pb-reviews.ts (`getMyReview`)

# Dériver « mon avis » des pages déjà chargées avant de requêter

- **Constat** : `getMyReview` fait une requête `getList(1, 1, { filter: recipe + createdBy })` à chaque ouverture de fiche pour un utilisateur connecté, même quand la page 1 contient déjà son avis. La requête est indexée et petite, mais elle est évitable dans la grande majorité des cas.
- **Impact** : une requête réseau supplémentaire par fiche et par session (cache TTL) ; la dérivation depuis le cache couvrirait vraisemblablement près de 100 % des situations réelles.
- **Reco** : dans `RecipeReviewsStore.load`, après la page 1 : si `totalItems = 0`, poser `myReview = null` sans requête ; si les items chargés contiennent `createdBy = userId`, les utiliser ; sinon seulement appeler `getMyReview` (avis ancien hors page ou aucun avis). Garder le pré-read de `saveReview` (ou lui passer l'id connu). Tests : aucune requête dans les deux cas courants, requête conservée pour l'avis ancien, contrat épinglé/prérempli inchangé.
