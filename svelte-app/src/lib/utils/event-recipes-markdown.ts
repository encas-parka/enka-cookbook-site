/**
 * Export Markdown des recettes d'un événement.
 *
 * Sélectionne les occurrences dans le même périmètre que l'affichage et
 * l'impression — repas, recette ou ingrédient filtrés — puis compose un
 * document unique : un titre d'événement, un titre par repas et une section
 * par occurrence avec ses couverts et ses ingrédients effectifs.
 */

import type { RecipeForDisplay } from "$lib/types/recipes.types";
import type { EventMeal, EventMealRecipe } from "$lib/types/events.d";
import { extractTime, formatDateWdDayMonth } from "./date-helpers";
import { exportRecipeOccurrenceToMarkdown } from "./recipe-markdown-export";

export interface EventRecipesFilter {
  recipeUuid?: string | null;
  mealDate?: string | null;
  ingredient?: string | null;
}

export interface EventRecipeExportOccurrence {
  recipe: RecipeForDisplay;
  mealRecipe: EventMealRecipe;
}

export interface EventRecipeExportMeal {
  meal: Pick<EventMeal, "id" | "date" | "guests">;
  recipes: EventRecipeExportOccurrence[];
}

const MEAL_MOMENT_LABELS: Record<string, string> = {
  matin: "Matin",
  midi: "Midi",
  soir: "Soir",
};

function formatCouverts(count: number): string {
  return `${count} couvert${count > 1 ? "s" : ""}`;
}

function mealHeading(meal: Pick<EventMeal, "date" | "guests">): string {
  const couverts = `(${formatCouverts(meal.guests)})`;
  if (!meal.date) return `Mise de côté ${couverts}`;

  const day = formatDateWdDayMonth(meal.date);
  const moment = MEAL_MOMENT_LABELS[extractTime(meal.date)];
  return [day, moment].filter(Boolean).join(" — ") + ` ${couverts}`;
}

function matchesMealDate(
  meal: EventMeal,
  mealDate: string | null | undefined,
): boolean {
  if (!mealDate) return meal.date !== "";
  if (mealDate === "undated") return meal.date === "";
  if (mealDate.includes("T")) return meal.date === mealDate;
  return meal.date?.startsWith(mealDate) ?? false;
}

/**
 * Occurrences à exporter, dans l'ordre d'affichage.
 *
 * Même périmètre que l'écran : le filtre ingrédient sélectionne les recettes
 * qui contiennent l'ingrédient puis leurs repas ; sinon le filtre de repas
 * (date) retire les repas hors plage et le filtre recette ne garde que
 * l'occurrence demandée. Sans filtre de date, les repas non datés restent
 * hors du périmètre, comme à l'écran.
 */
export function selectEventRecipeExportMeals(
  eventMeals: readonly EventMeal[],
  recipesDetails: readonly RecipeForDisplay[],
  filter: EventRecipesFilter = {},
): EventRecipeExportMeal[] {
  const recipesById = new Map(
    recipesDetails.map((recipe) => [recipe.id, recipe]),
  );
  const ingredient = filter.ingredient ?? "";
  const recipeUuid = filter.recipeUuid ?? "";

  let candidateMeals: readonly EventMeal[];
  let matchingRecipeIds: Set<string> | null = null;

  if (ingredient) {
    const matching = new Set(
      recipesDetails
        .filter((recipe) =>
          recipe.ingredients?.some(
            (line) => line.name?.toLowerCase() === ingredient.toLowerCase(),
          ),
        )
        .map((recipe) => recipe.id),
    );
    matchingRecipeIds = matching;
    candidateMeals = eventMeals.filter((meal) =>
      meal.recipes.some((mealRecipe) => matching.has(mealRecipe.recipeUuid)),
    );
  } else {
    candidateMeals = eventMeals.filter((meal) =>
      matchesMealDate(meal, filter.mealDate),
    );
  }

  const sections: EventRecipeExportMeal[] = [];
  for (const meal of candidateMeals) {
    const mealRecipes = meal.recipes.filter((mealRecipe) =>
      matchingRecipeIds
        ? matchingRecipeIds.has(mealRecipe.recipeUuid)
        : !recipeUuid || mealRecipe.recipeUuid === recipeUuid,
    );
    const occurrences = mealRecipes.flatMap((mealRecipe) => {
      const recipe = recipesById.get(mealRecipe.recipeUuid);
      return recipe ? [{ recipe, mealRecipe }] : [];
    });
    if (occurrences.length > 0) {
      sections.push({ meal, recipes: occurrences });
    }
  }

  return sections;
}

/** Document Markdown complet des recettes d'un événement (périmètre fourni). */
export function exportEventRecipesToMarkdown(
  eventName: string,
  meals: readonly EventRecipeExportMeal[],
): string {
  const name = eventName.trim() || "Événement";
  const sections: string[] = [`---\n# ${name} — Recettes`];

  for (const { meal, recipes } of meals) {
    if (recipes.length === 0) continue;
    const occurrences = recipes.map(({ recipe, mealRecipe }) =>
      exportRecipeOccurrenceToMarkdown(recipe, mealRecipe, {
        headingLevel: 3,
      }),
    );
    sections.push([`## ${mealHeading(meal)}`, ...occurrences].join("\n\n"));
  }

  if (sections.length === 1) {
    sections.push("_Aucune recette._");
  }

  return sections.join("\n\n");
}
