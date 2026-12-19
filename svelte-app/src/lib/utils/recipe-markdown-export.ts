/**
 * Sérialisation Markdown d'une fiche recette.
 *
 * Fonction pure : elle reçoit les champs d'affichage déjà parsés et produit le
 * texte exporté — titre, métadonnées utiles, ingrédients, préparation. Les
 * champs absents ou vides sont omis : aucune section ni ligne vide parasite.
 */

import type { RecipeForDisplay } from "$lib/types/recipes.types";
import type { EventMealRecipe } from "$lib/types/events.d";
import { applyMealIngredientAdjustments } from "$lib/recipes/meal-adjustments";
import {
  recipeOccurrencePlates,
  recipeOccurrenceScaleFactor,
} from "$lib/recipes/recipe-occurrence";
import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
import { scaleAndFormatIngredient } from "./QuantityFormatter";

/** Ingrédient attendu par l'export (sous-ensemble de `RecipeIngredient`). */
export interface RecipeMarkdownIngredient {
  name: string;
  originalQuantity?: number | null;
  originalUnit?: string | null;
  comment?: string | null;
}

/** Champs de la fiche utilisés par l'export (sous-ensemble de `RecipeForDisplay`). */
export interface RecipeMarkdownInput {
  title: string;
  description?: string | null;
  plate?: number | null;
  quantite_desc?: string | null;
  regime?: string[] | null;
  categories?: string[] | null;
  ingredients?: RecipeMarkdownIngredient[] | null;
  preparation?: string | null;
  preparation24h?: string | null;
}

/** Quantité affichée : vide si absente, `au goût` gardé tel quel. */
function displayAmount(
  ingredient: RecipeMarkdownIngredient,
  scaleFactor: number,
): string {
  const unit = ingredient.originalUnit?.trim() ?? "";
  if (unit === "au goût") return unit;

  const quantity = ingredient.originalQuantity;
  if (
    typeof quantity !== "number" ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  ) {
    return "";
  }
  return scaleAndFormatIngredient(quantity, unit, scaleFactor).formatted.trim();
}

/** Ligne d'ingrédient ; `null` quand le nom est vide. */
function ingredientLine(
  ingredient: RecipeMarkdownIngredient,
  scaleFactor: number,
): string | null {
  const name = ingredient.name?.trim();
  if (!name) return null;

  const amount = displayAmount(ingredient, scaleFactor);
  const comment = ingredient.comment?.trim();
  const details = [amount, comment ? `(${comment})` : ""]
    .filter(Boolean)
    .join(" ");

  return details ? `- ${name} : ${details}` : `- ${name}`;
}

function cleanList(values: string[] | null | undefined): string[] {
  return (values ?? []).map((value) => value.trim()).filter(Boolean);
}

export interface RecipeMarkdownOptions {
  /**
   * Niveau du titre de la recette (1 par défaut) ; les sections suivent au
   * niveau suivant. Le marqueur de frontmatter `---` n'est posé qu'au niveau 1.
   */
  headingLevel?: 1 | 2 | 3 | 4;
  /** Facteur d'échelle des quantités d'ingrédients (1 par défaut). */
  scaleFactor?: number;
}

export function exportRecipeToMarkdown(
  recipe: RecipeMarkdownInput,
  options: RecipeMarkdownOptions = {},
): string {
  const headingLevel = options.headingLevel ?? 1;
  const titlePrefix = "#".repeat(headingLevel);
  const sectionPrefix = "#".repeat(headingLevel + 1);
  const requestedScale = options.scaleFactor ?? 1;
  const scaleFactor =
    Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : 1;
  const title = recipe.title?.trim() || "Recette sans titre";

  const metadata: string[] = [];
  if (typeof recipe.plate === "number" && recipe.plate > 0) {
    metadata.push(`- **Couverts** : ${recipe.plate}`);
  }
  const quantityDescription = recipe.quantite_desc?.trim();
  if (quantityDescription) {
    metadata.push(`- **Quantité** : ${quantityDescription}`);
  }
  const regimes = cleanList(recipe.regime);
  if (regimes.length > 0) {
    metadata.push(`- **Régimes** : ${regimes.join(", ")}`);
  }
  const categories = cleanList(recipe.categories);
  if (categories.length > 0) {
    metadata.push(`- **Catégories** : ${categories.join(", ")}`);
  }

  const sections: string[] = [];

  const header =
    headingLevel === 1
      ? ["---", `${titlePrefix} ${title}`]
      : [`${titlePrefix} ${title}`];
  const description = recipe.description?.trim();
  if (description) {
    header.push("", `_${description}_`);
  }
  if (metadata.length > 0) {
    header.push("", ...metadata);
  }
  sections.push(header.join("\n"));

  const ingredientLines = (recipe.ingredients ?? [])
    .map((ingredient) => ingredientLine(ingredient, scaleFactor))
    .filter((line): line is string => line !== null);
  if (ingredientLines.length > 0) {
    sections.push(
      [`${sectionPrefix} Ingrédients`, "", ...ingredientLines].join("\n"),
    );
  }

  const preparation = recipe.preparation?.trim();
  if (preparation) {
    sections.push([`${sectionPrefix} Préparation`, "", preparation].join("\n"));
  }

  const preparation24h = recipe.preparation24h?.trim();
  if (preparation24h) {
    sections.push(
      [`${sectionPrefix} Préparation à l'avance`, "", preparation24h].join(
        "\n",
      ),
    );
  }

  return sections.join("\n\n");
}

/**
 * Markdown d'une occurrence de recette dans un repas : couverts et ingrédients
 * effectifs (ajustements appliqués), nom d'affichage complet avec le libellé
 * de version.
 */
export function exportRecipeOccurrenceToMarkdown(
  recipe: RecipeForDisplay,
  mealRecipe?: EventMealRecipe | null,
  options?: RecipeMarkdownOptions,
): string {
  const effectiveIngredients = applyMealIngredientAdjustments(
    recipe.ingredients,
    mealRecipe?.adjustments ?? [],
  ).effective;

  return exportRecipeToMarkdown(
    {
      title: recipeDisplayName(recipe),
      description: recipe.description,
      plate: recipeOccurrencePlates(recipe, mealRecipe),
      quantite_desc: recipe.quantite_desc,
      regime: recipe.regime,
      categories: recipe.categories,
      ingredients: effectiveIngredients,
      preparation: recipe.preparation,
      preparation24h: recipe.preparation24h,
    },
    {
      ...options,
      scaleFactor: recipeOccurrenceScaleFactor(recipe, mealRecipe),
    },
  );
}
