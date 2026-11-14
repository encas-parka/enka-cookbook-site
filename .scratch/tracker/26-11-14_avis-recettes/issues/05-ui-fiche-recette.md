# 05 — Fiche recette : section « Avis et notes »

Type: feat · Status: closed · Blocked by: 04

## But

Afficher et écrire les avis sur la fiche recette : moyenne, liste, état vide, pagination, formulaire, CTA visiteur, suppression.

## Fichiers

- `svelte-app/src/lib/routes/RecipeDetailPage.svelte`
- `svelte-app/src/lib/components/reviews/RecipeReviewsSection.svelte` (nouveau)
- `svelte-app/src/lib/components/reviews/ReviewForm.svelte` (nouveau)
- `svelte-app/src/lib/components/reviews/ReviewList.svelte` (nouveau)
- `svelte-app/src/lib/components/reviews/RatingStars.svelte` (nouveau si utile)
- `svelte-app/src/lib/components/reviews/__tests__/ReviewForm.test.ts`, `ReviewList.test.ts`, `RecipeReviewsSection.test.ts` (nouveaux)

## UI

- Section après la carte recette, avant les alternatives ; `print:hidden`.
- En-tête : moyenne à une décimale + nombre de notes ; nombre d'avis (`reviewCount` ou total PB). Si `ratingCount = 0`, pas de moyenne.
- Liste : avis personnel épinglé, puis `created` décroissant ; texte brut, `white-space: pre-line`, pas de `{@html}` ; noms et dates ; état vide explicite ; bouton « Voir plus ».
- Formulaire : étoiles 1–5 avec **retour possible à 0** (re-cliquer l'étoile sélectionnée, ou affordance « Sans note ») pour permettre un commentaire sans note et retirer une note existante ; textarea `maxlength=2000`, submit désactivé si note et commentaire vides ou écriture en cours ; prérempli si mon avis ; suppression avec confirmation. `allowWrite()` en tête du handler ; toast d'erreur ; pas d'écriture optimiste.
- Un avis existant ne peut pas être vidé par édition : le submit reste désactivé si note = 0 et commentaire vide ; pour retirer un avis, utiliser la suppression (le service refuse aussi un update vide, ticket 04).
- Visiteur : liste et moyenne visibles ; formulaire remplacé par un bouton qui appelle `globalState.openAuthModal()`. Après connexion, recharger « mon avis » via un handler/effet **keyé sur `globalState.userId`** avec garde de changement d'identité — pas un `$effect` qui boucle ni une écriture Dexie.
- `print:hidden` est une exigence visuelle, pas un contrat de test composant : la vérification impression reste dans la passe humaine du ticket 09.
- Hors ligne : message d'indisponibilité pour liste/stats ; écriture refusée avec le toast « Connexion requise pour enregistrer ».
- Utiliser les patterns DaisyUI du skill `form-patterns`, `@lucide/svelte`, `$props()`/`$derived()`/`$state()`. Pas de sync/Dexie depuis un `$effect`.

## Tests composants (ADR 0004 — `docs/adr/0004-component-tests-ui-contracts.md`)

Formulaire : vide refusé, préremplissage, dirty, édition, suppression confirmée, CTA visiteur, états saving/error. Liste : état vide, pagination, avis personnel épinglé, noms/dates, moyenne. Assertions sur texte, `disabled`, appels au service mocké — jamais sur le CSS.

## Critères

- [x] Section rendue sur la fiche recette publiée (test composant).
- [!] Masquage à l'impression — vérification visuelle à la passe humaine du ticket 09 (`print:hidden` posé).
- [x] Lecture publique, écriture authentifiée, CTA visiteur fonctionnel.
- [x] Création/édition/suppression avec confirmation et toasts.
- [x] Avis personnel épinglé ; pagination ; état vide.
- [x] Tests composants verts + check complet.
- [x] Commits path-scoped (lecture, puis écriture).

## Validation

```sh
cd svelte-app && bunx vitest run src/lib/components/reviews
bun run check
```

Log : `/tmp/agents/tests-reviews-ui-detail.log`.

## Note — review fix round (14-11)

Findings de la revue appliqués dans la zone de la fiche recette :

- `21e083c8` — **S-F3** : libellé accessible de la moyenne à une décimale (`RatingStars.label`), plus de valeur brute.
- `99c5cac2` — **S-F5** : `dirty` (commentaire trimé) gate le submit d'édition ; « Mettre à jour mon avis » désactivé sans modification.
- `b10c867d` — **P-F1** : modération par l'auteur de la recette (US 30) — action sur l'avis d'autrui, `ConfirmModal`, garde d'écriture, agrégat rafraîchi ; `RecipeDetailPage` passe `recipeAuthorId`.
- `185b7aae` — **P-F3** : en-tête en attente (squelette) avant résolution des chargements ; état vide seulement après ; stats indisponibles sans « Pas encore de note ».
- `2713b434` — **CONV-1** : confirmation de suppression via `ConfirmModal` (fin de `window.confirm`).
- `5f88e9cc` — doc durable : modération et états de chargement dans `docs/pocketbase_collections.md`.

Mesures : `components/reviews` 41 tests verts (`/tmp/agents/tests-reviews-ui-fix-conv1.log`) ; `bun run check` 228 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-ui-fix-conv1.log`) ; cycles sans nouveauté. Le critère « modération par l'auteur » (US 30) est couvert par l'UI ; la vérification à l'écran reste à la passe humaine du ticket 09.
