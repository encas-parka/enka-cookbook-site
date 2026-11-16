/**
 * Verrou d'édition d'une recette — lecture unique des écritures hors
 * formulaire (lien/retrait d'event, revert d'historique).
 *
 * Convention `docs/ui-conventions.md` : un verrou détenu par un autre
 * utilisateur refuse l'écriture (`ResourceLockedError`), sinon le save du
 * formulaire écraserait la modification en cours. Un verrou libre, le nôtre
 * ou expiré ne bloque pas ; une lecture impossible (réseau) non plus —
 * l'écriture est online-only et échouera d'elle-même.
 */

import { globalState } from "$lib/stores/GlobalState.svelte";
import { locksService, ResourceLockedError } from "$lib/services/pb-locks";

/** Refuse si un tiers détient le verrou d'édition de la recette. */
export async function assertRecipeUnlocked(recipeId: string): Promise<void> {
  let lock;
  try {
    lock = await locksService.getLock(`recipe_${recipeId}`);
  } catch (err) {
    console.warn("[recipe-locks] Verrou illisible:", err);
    return;
  }
  if (lock && lock.userId !== globalState.userId) {
    throw new ResourceLockedError(lock.userName || "Un autre utilisateur");
  }
}
