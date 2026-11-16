/**
 * Restauration d'une révision — point unique du revert.
 *
 * Une révision est un **état de contenu** écrit par le hook serveur : il ne
 * contient jamais `createdBy`, `permissionWrite` ni `eventIds`. Le payload de
 * revert filtre malgré tout ces champs (défense en profondeur) : un revert ne
 * peut donc jamais restaurer un droit ancien. L'update passe par le store
 * normal — il crée sa propre révision côté serveur, comme n'importe quelle
 * modification de contenu.
 */

import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
import type { Recettes, RecipeRevisionSnapshot } from "$lib/types/pb";

/**
 * Champs qu'un snapshot ne doit jamais réappliquer : identité, partage,
 * champs système et verrou legacy. Tout le reste est du contenu.
 */
const REVERT_EXCLUDED_FIELDS = new Set([
  "id",
  "collectionId",
  "collectionName",
  "created",
  "updated",
  "createdBy",
  "permissionWrite",
  "eventIds",
  "lockedBy",
]);

/**
 * Réduit un snapshot de révision à un payload d'update de contenu. Les
 * champs inconnus passent tels quels : PocketBase reste juge de validation.
 */
export function toRevertPayload(
  snapshot: RecipeRevisionSnapshot | null | undefined,
): Partial<Recettes> {
  const payload: Record<string, unknown> = {};
  if (!snapshot) return payload as Partial<Recettes>;

  for (const [field, value] of Object.entries(snapshot)) {
    if (REVERT_EXCLUDED_FIELDS.has(field)) continue;
    payload[field] = value;
  }
  return payload as Partial<Recettes>;
}

/**
 * Restaure le contenu d'une révision puis invalide le cache d'historique :
 * la révision créée par ce revert et celle de l'état quitté n'apparaîtront
 * qu'à la prochaine lecture.
 *
 * @throws les erreurs du store (refus serveur, réseau, perte d'accès)
 */
export async function revertRecipeToRevision(
  recipeId: string,
  revision: { snapshot: RecipeRevisionSnapshot },
): Promise<Recettes> {
  const payload = toRevertPayload(revision.snapshot);
  if (Object.keys(payload).length === 0) {
    throw new Error("Révision sans contenu restaurable");
  }

  const updated = await recipesStore.updateRecipe(recipeId, payload);
  recipeRevisionsStore.invalidate(recipeId);
  return updated;
}
