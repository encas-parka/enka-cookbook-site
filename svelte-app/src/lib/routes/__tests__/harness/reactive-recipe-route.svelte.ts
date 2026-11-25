/**
 * Paramètre `uuid` de route réactif pour les tests de la fiche recette.
 *
 * Le mock de `$lib/router` lit cet état : une mutation rejoue une navigation
 * A→B comme sv-router, qui réutilise la page entre deux urls du même motif.
 * Les autres tests de route utilisent `reactive-route.svelte.ts` pour le motif
 * `{#key}` ; ce harness-ci porte le `uuid` consommé par `RecipeDetailPage`.
 */
export const recipeRouteState = $state<{ uuid: string }>({ uuid: "recipe-a" });
