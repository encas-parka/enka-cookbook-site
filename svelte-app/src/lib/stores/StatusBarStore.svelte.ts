/**
 * StatusBarStore — projection de la connectivité pour le composant StatusBar.
 *
 * Le statut serveur n'est plus **écrit** ici : il est projeté depuis
 * `presence` (`$lib/db-sync/presence`), seul propriétaire de l'évidence
 * (réponses HTTP 2xx, `PB_CONNECT`, verdicts de passe, sonde de santé, réseau
 * local). Ce store ne garde en propre que le lock d'édition, qui est un état
 * de page.
 *
 * Priorité d'affichage (composant) : expired > offline > unreachable >
 * realtime-down > lock by others > lock by me ; « connecté » est silencieux.
 */

import { presence, type PresenceStatus } from "$lib/db-sync/presence";

export type LockStatus =
  | { type: "locked-by-me" }
  | { type: "locked-by-other"; userName: string }
  | null;

class StatusBarStore {
  #lockStatus = $state<LockStatus>(null);
  /** Miroir réactif de la présence — jamais écrit par un tiers. */
  #status = $state<PresenceStatus | null>(presence.status);

  constructor() {
    presence.subscribe(() => {
      this.#status = presence.status;
    });
  }

  /**
   * État de connectivité affichable (`null` = rien à signaler). Dérivé de
   * `presence` : une preuve positive levée par `PB_CONNECT` ou une réponse
   * 2xx disparaît sans attendre le prochain resync.
   */
  get status(): PresenceStatus | null {
    return this.#status;
  }

  get lockStatus(): LockStatus {
    return this.#lockStatus;
  }

  /**
   * Met à jour le statut du lock.
   * Appelé par les pages d'édition via $effect.
   */
  setLockStatus(status: LockStatus) {
    this.#lockStatus = status;
  }

  /**
   * Réinitialise le lock status.
   * Appelé au démontage des pages d'édition.
   */
  clearLockStatus() {
    this.#lockStatus = null;
  }
}

export const statusBarStore = new StatusBarStore();
