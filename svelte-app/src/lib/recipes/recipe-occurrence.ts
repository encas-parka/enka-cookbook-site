/**
 * Projection d'une occurrence de recette dans un repas.
 *
 * Les couverts d'une occurrence sont ceux du repas quand il en porte, sinon
 * les parts de la recette, avec repli à 1 couvert (`plate` est nullable côté
 * PocketBase). Source unique pour l'affichage de la carte, le drawer
 * d'ajustement et l'export Markdown.
 */

import type { RecipeForDisplay } from "$lib/types/recipes.types";
import type { EventMealRecipe } from "$lib/types/events.d";

export function recipeOccurrencePlates(
  recipe: Pick<RecipeForDisplay, "plate">,
  mealRecipe?: Pick<EventMealRecipe, "plates"> | null,
): number {
  return mealRecipe?.plates || recipe.plate || 1;
}

/** Parts de référence de la recette, avec repli à 1 part. */
export function recipeBasePlate(
  recipe: Pick<RecipeForDisplay, "plate">,
): number {
  const plate = recipe.plate ?? 0;
  return plate > 0 ? plate : 1;
}

/** Facteur d'échelle des quantités pour l'occurrence (couverts du repas / base). */
export function recipeOccurrenceScaleFactor(
  recipe: Pick<RecipeForDisplay, "plate">,
  mealRecipe?: Pick<EventMealRecipe, "plates"> | null,
): number {
  return recipeOccurrencePlates(recipe, mealRecipe) / recipeBasePlate(recipe);
}
