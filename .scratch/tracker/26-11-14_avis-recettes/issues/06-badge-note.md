# 06 — Badge de note sur les cartes recette

Type: feat · Status: closed · Blocked by: 04

## But

Afficher une note compacte sur les cartes recette et charger les stats une fois sur la liste, sans toucher `RecipeIndexEntry`.

## Fichiers

- `svelte-app/src/lib/components/recipes/RecipeCard.svelte`
- `svelte-app/src/lib/routes/RecipesListPage.svelte`
- `svelte-app/src/lib/components/recipes/__tests__/RecipeCard.test.ts` (nouveau)
- `svelte-app/src/lib/routes/__tests__/RecipesListPage.stats.test.ts` (nouveau, appel `ensureLoaded`)

## UI

- Badge compact dans la zone de badges de `RecipeCard`, alimenté par `RecipeStatsStore.get(recipe.id)` ; rien si `ratingCount = 0` ; moyenne formatée (une décimale) et nombre de notes si la place le permet.
- `RecipesListPage` appelle `statsStore.ensureLoaded()` au montage ; squelette discret optionnel pendant le premier chargement.
- Ne pas ajouter de champ à `RecipeIndexEntry` ni à `Recipes` ; ne pas toucher `recipes.updated`.
- La carte doit se mettre à jour quand le store charge après le premier rendu (réactivité `SvelteMap`) ; le test le prouve. `RecipeCard` n'est utilisé que par `RecipesListPage` : le badge ne fuit pas sur le poster d'événement.

## Critères

- [x] Badge absent si `ratingCount = 0`.
- [x] Moyenne formatée, mise à jour après chargement du store.
- [x] `ensureLoaded()` appelé une fois au montage de la liste.
- [x] Tests composants verts + check complet.
- [x] Commit path-scoped.

## Validation

```sh
cd svelte-app && bunx vitest run src/lib/components/recipes/__tests__/RecipeCard.test.ts src/lib/routes/__tests__/RecipesListPage.stats.test.ts
bun run check
```

Log : `/tmp/agents/tests-reviews-ui-cards.log`.
