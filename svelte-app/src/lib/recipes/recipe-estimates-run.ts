/**
 * Passe d'estimation « nutrition et coût » déclenchée à la demande.
 *
 * Une passe est un clic : elle calcule sur l'état du formulaire à cet instant,
 * avec ses couverts, et laisse une empreinte de ses entrées. L'UI compare
 * l'empreinte courante à celle de la dernière passe pour dire « à recalculer ».
 *
 * L'empreinte ne lit que les champs d'ORIGINE (`ref`, `name`,
 * `originalQuantity`, `originalUnit`) : ce sont ceux que l'utilisateur édite,
 * et ils déterminent les champs normalisés. Les champs normalisés sont
 * volontairement exclus : `validateRecipe` les réécrit sur l'état du
 * formulaire, si bien qu'une sauvegarde refusée rendrait l'estimation
 * « périmée » sans aucun geste de l'utilisateur.
 *
 * Empreinte : une chaîne déterministe, couverts en tête puis une ligne par
 * ingrédient, champs séparés par `\u001f` et lignes par `\u001e`. Ces
 * séparateurs non imprimables sont échappés (`\u001d` préfixe) quand un champ
 * texte en contient un, sinon un nom pourrait déplacer les champs voisins et
 * fabriquer une collision. L'ordre des ingrédients est significatif : deux
 * listes identiques à l'ordre près sont deux états différents.
 *
 * Purement fonctionnel : aucune dépendance Svelte, store, réseau ou DOM.
 */

import type { RecipeIngredient } from "$lib/types/recipes.types";
import { isUnquantifiedUnit } from "./ingredient-quantities";

// =============================================================================
// CONTRAT D'UNE PASSE
// =============================================================================

export interface EstimateRun {
  /** Couverts de la recette au moment du calcul (le total affiché est figé). */
  plate: number;
  /** Empreinte des entrées de la passe. */
  signature: string;
}

export type EstimateBlockReason = "no-plate" | "no-ingredients";

// =============================================================================
// EMPREINTE DES ENTRÉES
// =============================================================================

const FIELD_SEPARATOR = "\u001f";
const LINE_SEPARATOR = "\u001e";
/** Préfixe d'échappement : neutralise un séparateur présent dans un champ. */
const ESCAPE = "\u001d";

/**
 * Échappement réversible des séparateurs d'un champ texte.
 *
 * Un nom ou une unité peut contenir n'importe quel caractère : sans
 * échappement, `\u001f` dans un nom ferait glisser le champ suivant et deux
 * états distincts produiraient la même empreinte.
 */
function textField(value: string | null | undefined): string {
  return (value ?? "")
    .replaceAll(ESCAPE, `${ESCAPE}0`)
    .replaceAll(FIELD_SEPARATOR, `${ESCAPE}1`)
    .replaceAll(LINE_SEPARATOR, `${ESCAPE}2`);
}

/**
 * Quantité sérialisée : `null`, `undefined` et `NaN` deviennent `0`, car un
 * champ vide et un champ à zéro décrivent le même état d'entrée.
 */
function quantityField(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : "0";
}

/**
 * Empreinte des entrées d'une passe. Deux appels sur le même état renvoient la
 * même chaîne ; tout changement de couverts ou d'un champ d'origine en change.
 */
export function estimateRunSignature(
  ingredients: readonly RecipeIngredient[],
  plate: number,
): string {
  const lines = [quantityField(plate)];
  for (const ingredient of ingredients) {
    lines.push(
      [
        textField(ingredient.ref),
        textField(ingredient.name),
        quantityField(ingredient.originalQuantity),
        textField(ingredient.originalUnit),
      ].join(FIELD_SEPARATOR),
    );
  }
  return lines.join(LINE_SEPARATOR);
}

// =============================================================================
// GARDE DE DISPONIBILITÉ
// =============================================================================

/**
 * Un ingrédient ouvre droit à une estimation s'il porte une quantité d'origine
 * finie > 0 dans une unité chiffrable : c'est exactement ce que le calcul sait
 * valoriser. « au goût » et quantité nulle ne produisent aucune ligne calculée.
 */
function isCountable(ingredient: RecipeIngredient): boolean {
  const quantity = ingredient.originalQuantity;
  return (
    typeof quantity === "number" &&
    Number.isFinite(quantity) &&
    quantity > 0 &&
    !isUnquantifiedUnit(ingredient.originalUnit)
  );
}

/**
 * Motif d'indisponibilité de la génération, `null` si elle est possible.
 *
 * Les couverts doivent être un nombre fini ≥ 1 : ils servent de diviseur, et
 * aucune passe ne doit être lancée sur un total non affichable. Si les couverts
 * sont valides mais qu'aucun ingrédient n'est chiffrable, la passe n'aurait
 * rien à agréger : `no-ingredients`.
 */
export function estimateBlockReason(
  ingredients: readonly RecipeIngredient[],
  plate: number | null | undefined,
): EstimateBlockReason | null {
  if (typeof plate !== "number" || !Number.isFinite(plate) || plate < 1) {
    return "no-plate";
  }
  return ingredients.some(isCountable) ? null : "no-ingredients";
}
