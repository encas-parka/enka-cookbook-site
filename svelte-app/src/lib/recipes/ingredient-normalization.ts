/**
 * Normalisation des quantités d'ingrédients : des unités d'usage (`c. à
 * soupe`, `pincées`, `gousse·s`, `unité`…) vers la mesure de base `gr.` ou
 * `ml.` portée par `normalizedQuantity` / `normalizedUnit`.
 *
 * Source unique côté écriture : le save d'une recette normalise ses lignes
 * avec `normalizeAllIngredients`, et l'ajustement d'un repas prépare son
 * snapshot de remplacement avec `normalizeIngredientQuantity`. Aucun arrondi
 * n'est appliqué ici : la valeur de `UnitConverter` est conservée telle
 * quelle, comme le reste du stockage (`originalQuantity` inclus).
 *
 * Purement fonctionnel : aucune dépendance store, Svelte ou DOM.
 */

import { UnitConverter } from "$lib/utils/UnitConverter";
import type { RecipeIngredient } from "$lib/types/recipes.types";

/**
 * Recalcule la mesure normalisée d'une ligne depuis sa quantité d'usage.
 * Une quantité absente, nulle ou négative ne produit rien de chiffrable :
 * normalisée à 0, dans l'unité d'origine (ou `gr.` à défaut).
 */
export function normalizeIngredientQuantity(
  ingredient: RecipeIngredient,
): RecipeIngredient {
  if (!ingredient.originalQuantity || ingredient.originalQuantity <= 0) {
    return {
      ...ingredient,
      normalizedQuantity: 0,
      normalizedUnit: ingredient.originalUnit || "gr.",
    };
  }

  const conversion = UnitConverter.normalize(
    ingredient.originalQuantity,
    ingredient.originalUnit || "",
    ingredient.name,
  );

  return {
    ...ingredient,
    normalizedQuantity: conversion.quantity,
    normalizedUnit: conversion.unit,
  };
}

/** Normalise toutes les lignes d'une recette (ordre et objets d'origine préservés à la lecture). */
export function normalizeAllIngredients(
  ingredientsList: RecipeIngredient[],
): RecipeIngredient[] {
  return ingredientsList.map((ingredient) =>
    normalizeIngredientQuantity(ingredient),
  );
}
