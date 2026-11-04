/**
 * Garde d'écriture hors ligne — règle unique de l'app (ADR 0009 §5).
 *
 * La connectivité reste une seule source de vérité : le signal réactif
 * `online` de `svelte/reactivity/window` (lui-même `navigator.onLine` +
 * événements `online`/`offline`). Ce module ne stocke rien ; il expose la
 * lecture et le refus d'écriture, consommés par les formulaires et boutons
 * d'action. Le moteur `pb-collection` reste hors de la garde : les passes de
 * synchronisation et les tests doivent pouvoir écrire sans navigateur.
 *
 * Lecture, navigation, recherche et filtres ne passent jamais par ici.
 */

import { online } from "svelte/reactivity/window";
import { toastService } from "$lib/services/toast.service.svelte";

/** Message unique du refus d'écriture hors ligne. */
export const OFFLINE_WRITE_MESSAGE = "Connexion requise pour enregistrer";

/**
 * Connectivité annoncée par le navigateur. `undefined` (avant hydratation)
 * n'est pas une coupure : on ne bloque que sur un `false` explicite.
 */
export function isOnline(): boolean {
  return online.current !== false;
}

/**
 * Point d'entrée d'un geste d'écriture : `false` = geste refusé, message
 * affiché. À appeler en tête du handler, avant toute validation ou appel de
 * store — le formulaire reste ouvert et l'utilisateur comprend pourquoi.
 */
export function allowWrite(): boolean {
  if (online.current === false) {
    toastService.warning(OFFLINE_WRITE_MESSAGE, { autoCloseDelay: 3000 });
    return false;
  }
  return true;
}
