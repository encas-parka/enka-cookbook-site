/**
 * Comparaison d'une version historique avec le contenu actuel.
 *
 * Purement fonctionnel : aucune dépendance store, réseau ou réactivité. La
 * version historique est un `recipe_revisions.snapshot` (contenu seul, sans
 * droits ni champs système) ; le contenu actuel est la recette affichée.
 *
 * La comparaison porte sur le **contenu brut** (quantités normalisées), jamais
 * sur les quantités affichées : un changement de couverts ne doit pas faire
 * clignoter tous les ingrédients. Les textes sont comparés après `trim()` ;
 * les ingrédients sont appariés par `ref`, avec repli sur le nom normalisé.
 */

import { parseIngredients } from "$lib/utils/ingredientUtils";
import { parseAstuces, type Astuce } from "$lib/utils/recipeUtils";
import { ingredientIdentityKey } from "$lib/recipes/recipe-diff";
import type {
  RecipeForDisplay,
  RecipeIngredient,
  RecipeMaterielRef,
} from "$lib/types/recipes.types";
import { parseRecipeMateriel } from "$lib/utils/recipe-materiel";
import type { Recettes, RecipeRevisionSnapshot } from "$lib/types/pb";

/** Sous-ensemble d'une version historique rendu par le panneau de comparaison. */
export interface RecipeVersionDisplay {
  title: string;
  plate: number;
  preparation: string;
  preparation24h: string | null;
  typeR: Recettes["typeR"];
  categories: string[] | null;
  regime: string[] | null;
  serveHot: boolean;
  cuisson: boolean;
  materiel: RecipeMaterielRef[] | null;
  quantite_desc: string | null;
  description: string | null;
  ingredients: RecipeIngredient[];
  astuces: Astuce[];
}

/** Résultat de la comparaison, consommé par le panneau. */
export interface RecipeVersionComparison {
  /** Identités d'ingrédients de la version historique qui diffèrent de l'actuel. */
  changedIngredientKeys: ReadonlySet<string>;
  /** Ingrédients présents dans l'actuel mais absents de la version historique. */
  addedIngredientCount: number;
  preparationModified: boolean;
  preparation24hModified: boolean;
}

/**
 * Normalise un snapshot de révision en vue d'affichage. Les champs absents
 * prennent des valeurs sûres : une révision ancienne peut précéder un champ
 * ajouté plus tard au schéma.
 */
export function toVersionDisplay(
  snapshot: RecipeRevisionSnapshot | null | undefined,
): RecipeVersionDisplay {
  const value = snapshot ?? {};
  const plate = value.plate ?? 1;

  return {
    title: value.title ?? "Recette sans titre",
    plate: plate > 0 ? plate : 1,
    preparation: value.preparation ?? "",
    preparation24h: value.preparation24h ?? null,
    typeR: value.typeR ?? null,
    categories: value.categories ?? null,
    regime: value.regime ?? null,
    serveHot: value.serveHot ?? false,
    cuisson: value.cuisson ?? false,
    materiel: value.materiel ? parseRecipeMateriel(value.materiel) : null,
    quantite_desc: value.quantite_desc ?? null,
    description: value.description ?? null,
    ingredients: parseIngredients(value.ingredients ?? null),
    astuces: parseAstuces(value.astuces ?? null),
  };
}

interface IngredientAggregate {
  name: string;
  unit: string;
  quantity: number;
  comment: string;
}

function quantityOf(ingredient: RecipeIngredient): number {
  if (Number.isFinite(ingredient.normalizedQuantity)) {
    return ingredient.normalizedQuantity;
  }
  return Number.isFinite(ingredient.originalQuantity)
    ? ingredient.originalQuantity
    : 0;
}

function unitOf(ingredient: RecipeIngredient): string {
  return (ingredient.normalizedUnit || ingredient.originalUnit || "").trim();
}

/**
 * Somme les doublons d'un même ingrédient par unité normalisée — même
 * convention que le diff de variantes, sans normalisation aux couverts.
 */
function aggregateIngredients(
  ingredients: RecipeIngredient[],
): Map<string, IngredientAggregate> {
  const entries = new Map<string, IngredientAggregate>();

  for (const ingredient of ingredients) {
    const key = ingredientIdentityKey(ingredient);
    const unit = unitOf(ingredient);
    const quantity = quantityOf(ingredient);
    const existing = entries.get(key);

    if (!existing) {
      entries.set(key, {
        name: ingredient.name,
        unit,
        quantity,
        comment: ingredient.comment ?? "",
      });
      continue;
    }

    if (existing.unit === unit) existing.quantity += quantity;
    // Unité différente pour un même ingrédient : la première unité fait foi,
    // comme dans `diffRecipes` (configuration pathologique, non sommable).
  }

  return entries;
}

function normalizedText(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Compare la version historique au contenu actuel. Les clés retournées sont
 * celles de la **version historique** : le panneau surligne ses lignes, pas
 * celles de la page.
 */
export function compareRecipeVersion(
  current: Pick<
    RecipeForDisplay,
    "ingredients" | "preparation" | "preparation24h"
  >,
  version: RecipeVersionDisplay,
): RecipeVersionComparison {
  const currentEntries = aggregateIngredients(current.ingredients);
  const versionEntries = aggregateIngredients(version.ingredients);
  const changedIngredientKeys = new Set<string>();

  for (const [key, oldEntry] of versionEntries) {
    const currentEntry = currentEntries.get(key);
    if (!currentEntry) {
      // Retiré depuis cette version : la ligne historique reste significative.
      changedIngredientKeys.add(key);
      continue;
    }

    if (
      oldEntry.unit !== currentEntry.unit ||
      oldEntry.quantity !== currentEntry.quantity ||
      oldEntry.comment !== currentEntry.comment ||
      oldEntry.name !== currentEntry.name
    ) {
      changedIngredientKeys.add(key);
    }
  }

  let addedIngredientCount = 0;
  for (const key of currentEntries.keys()) {
    if (!versionEntries.has(key)) addedIngredientCount += 1;
  }

  return {
    changedIngredientKeys,
    addedIngredientCount,
    preparationModified:
      normalizedText(version.preparation) !==
      normalizedText(current.preparation),
    preparation24hModified:
      normalizedText(version.preparation24h) !==
      normalizedText(current.preparation24h),
  };
}
