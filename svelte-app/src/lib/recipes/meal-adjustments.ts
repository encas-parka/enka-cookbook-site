/**
 * Ajustements d'ingrédients d'une recette pour une occurrence de repas.
 *
 * Source unique de projection des lignes effectives : toute consommation
 * (affichage de la carte, calcul des besoins courses, drawer d'ajustement)
 * passe par `applyMealIngredientAdjustments`. La recette source n'est
 * jamais modifiée — l'ajustement vit sur l'occurrence dans le repas.
 *
 * Contrat d'appariement :
 * - la clé est la `ref` de la ligne (trimée) — aucun repli sur le nom :
 *   une ligne sans ref n'est jamais ajustée, et un ajustement dont la ref
 *   ne correspond à aucune ligne est orphelin (retourné dans `orphaned`,
 *   ignoré du calcul) plutôt qu'appliqué à une ligne homonyme ;
 * - une ligne substituée est remplacée en place par le snapshot
 *   `replacement`, une ligne omise est retirée ;
 * - une ref portée par plusieurs lignes s'applique à chacune d'elles ;
 * - doublon de ref dans les ajustements : le dernier du tableau gagne
 *   (robustesse — l'édition garantit au plus un ajustement par ref) ;
 * - tableau vide ou absent : les lignes telles quelles.
 *
 * Fonction pure : ni les lignes ni les ajustements ne sont mutés, les
 * tableaux retournés sont neufs. Les objets lignes et remplaçants sont
 * partagés tels quels — aux consommateurs de ne pas les muter.
 */

import type { MealIngredientAdjustment } from "$lib/types/events.d";
import type { RecipeIngredient } from "$lib/types/recipes.types";
import { applyStorageRounding } from "$lib/utils/QuantityFormatter";

/**
 * Quantité d'un remplacement telle que saisie pour un repas : la quantité de
 * recette multipliée par le facteur de couverts, arrondie pour l'affichage.
 *
 * Les deux sens passent par `applyStorageRounding` (trois décimales) : la
 * valeur stockée reste dans le référentiel de la recette, au même barème que
 * les `originalQuantity` des lignes sources, donc scalable comme elles si les
 * couverts du repas changent.
 */
export function toDisplayedQuantity(
  baseQuantity: number,
  scaleFactor: number,
): number {
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) return baseQuantity;
  return applyStorageRounding(baseQuantity * scaleFactor);
}

/** Quantité de recette à stocker pour une quantité saisie au repas. */
export function toBaseQuantity(
  displayedQuantity: number,
  scaleFactor: number,
): number {
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0)
    return displayedQuantity;
  return applyStorageRounding(displayedQuantity / scaleFactor);
}

/**
 * Projette les lignes effectives d'une recette pour un repas en appliquant
 * ses ajustements d'ingrédients.
 *
 * @param ingredients lignes de la recette source, dans l'ordre d'affichage
 * @param adjustments ajustements portés par l'occurrence (absent = aucun)
 * @returns `effective` les lignes à afficher et à consommer par les
 *   courses ; `orphaned` les ajustements sans ligne correspondante
 *   (l'auteur a retiré la ligne de sa recette), inertes au calcul mais
 *   conservés pour être signalés et rétablis le cas échéant.
 */
export function applyMealIngredientAdjustments(
  ingredients: RecipeIngredient[],
  adjustments?: readonly MealIngredientAdjustment[] | null,
): { effective: RecipeIngredient[]; orphaned: MealIngredientAdjustment[] } {
  if (!adjustments?.length) {
    return { effective: [...ingredients], orphaned: [] };
  }

  // Dernier ajustement par ref gagne. Le delete avant le set replace la
  // clé en fin de map : l'ordre suit la dernière occurrence de chaque ref.
  const byRef = new Map<string, MealIngredientAdjustment>();
  for (const adjustment of adjustments) {
    const key = adjustment.ref?.trim() ?? "";
    byRef.delete(key);
    byRef.set(key, adjustment);
  }

  const presentRefs = new Set<string>();
  for (const ingredient of ingredients) {
    const key = ingredient.ref?.trim() ?? "";
    if (key) presentRefs.add(key);
  }

  const effective: RecipeIngredient[] = [];
  for (const ingredient of ingredients) {
    const key = ingredient.ref?.trim() ?? "";
    const adjustment = key ? byRef.get(key) : undefined;
    if (!adjustment) {
      effective.push(ingredient);
      continue;
    }
    if (adjustment.mode === "omitted") {
      continue;
    }
    // Mode "substituted" : le snapshot remplace la ligne en place.
    // Garde runtime sur JSON incomplet : sans snapshot, la ligne
    // d'origine survit plutôt qu'un trou dans les lignes effectives.
    effective.push(adjustment.replacement ?? ingredient);
  }

  const orphaned = [...byRef.entries()]
    .filter(([key]) => !presentRefs.has(key))
    .map(([, adjustment]) => adjustment);

  return { effective, orphaned };
}
