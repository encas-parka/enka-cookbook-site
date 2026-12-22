/**
 * Accès à un événement refusé par le serveur (403/404) — point unique du
 * retour utilisateur et de la cible de repli, partagé par le guard de route
 * et la porte d'accès de la branche `/event/:id`.
 *
 * PocketBase répond `404` aussi bien pour un record absent que pour un record
 * masqué par une règle de lecture (leak-protection) : le message est unique.
 */

import { toastService } from "$lib/services/toast.service.svelte";

export const EVENT_DENIED_MESSAGE = "Événement introuvable ou accès refusé";

/** Cible de repli : accueil authentifié par défaut. */
export const EVENT_DENIED_TARGET = "/dashboard";

export function notifyEventDenied(eventId: string, context: string): void {
  console.warn(`[${context}] Événement ${eventId} introuvable ou accès refusé`);
  toastService.error(EVENT_DENIED_MESSAGE);
}
