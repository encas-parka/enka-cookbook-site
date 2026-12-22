import type { RecipeIngredient } from "$lib/types/recipes.types";
import { UnitConverter } from "$lib/utils/UnitConverter";

/** Longueur maximale d'une note d'ingrédient — le détail va dans la préparation. */
export const NOTE_MAX_LENGTH = 54;

/** Unités proposées pour une ligne d'ingrédient, dans l'ordre du sélecteur. */
export const INGREDIENT_UNIT_OPTIONS = [
  { value: "kg", label: "Kg" },
  { value: "gr.", label: "gr." },
  { value: "unité", label: "unité" },
  { value: "l.", label: "l." },
  { value: "ml", label: "ml" },
  { value: "c. à soupe", label: "c. à soupe" },
  { value: "c. à café", label: "c. à café" },
  { value: "pincées", label: "pincées" },
  { value: "tête·s", label: "tête·s" },
  { value: "gousse·s", label: "gousse·s" },
  { value: "bottes", label: "bottes" },
  { value: "au goût", label: "au goût" },
] as const;

/**
 * Vrai si la quantité est un nombre fini strictement positif.
 * Source unique pour l'alerte du champ et l'aperçu de normalisation.
 */
export function isPositiveQuantity(
  quantity: number | null | undefined,
): boolean {
  return (
    typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0
  );
}

/**
 * Aperçu de la normalisation d'une quantité, vide si non convertible.
 */
export function getNormalizedPreview(ingredient: RecipeIngredient): string {
  if (!isPositiveQuantity(ingredient.originalQuantity)) {
    return "";
  }

  const conversion = UnitConverter.normalize(
    ingredient.originalQuantity,
    ingredient.originalUnit || "",
    ingredient.name,
  );

  if (!conversion.hasConversion) {
    return "";
  }

  return `≈ ${conversion.quantity} ${conversion.unit}`;
}

/**
 * Micro-conseil contextuel pour les unités imprécises, affiché dans la
 * modale d'ajout au moment où l'unité est choisie. Null pour les unités
 * chiffrables.
 */
export function getUnitHint(unit: string): string | null {
  if (unit === "unité") {
    return "Unité imprécise : la taille et le poids varient — préférez gr., kg, l. ou ml.";
  }
  if (unit === "au goût") {
    return "Au goût : ligne non chiffrée, ignorée des estimations de coût et de nutrition.";
  }
  return null;
}
