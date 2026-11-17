/**
 * Câblage de présence du transport temps réel.
 *
 * Le foyer de session observe `up` / `down` / fin ; l'app en fait des
 * **observations** de présence (ADR 0007 — statut honnête SSE/HTTP). Ce module isole ce pont du
 * `GlobalState` : il est testable seul, sans monter l'état applicatif.
 *
 * Enregistrement au chargement du module côté app — aucun transport n'est créé
 * tant qu'aucune déclaration n'existe.
 */
import { presence } from "$lib/db-sync/presence";
import { onSessionRealtimeStatus } from "$lib/db-sync/session-realtime";

/**
 * Branche les observations du transport sur `presence`. Retourne le
 * désabonnement (tests, cycle de vie d'un module).
 */
export function wireRealtimePresence(): () => void {
  return onSessionRealtimeStatus((state) => {
    if (state === "up") presence.recordSseUp();
    else if (state === "down") presence.recordSseDown();
    else presence.recordSessionEnded();
  });
}
