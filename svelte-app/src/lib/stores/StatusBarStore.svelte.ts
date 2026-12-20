/**
 * StatusBarStore — composition de l'état de session et de la connectivité
 * réseau pour le composant StatusBar.
 *
 * Le statut affichable compose deux sources : l'état de session
 * (`sessionState.status === "expired"` prioritaire) et la projection réseau de
 * `presence` (`$lib/db-sync/presence`), seul propriétaire de l'évidence réseau
 * (réponses HTTP, `PB_CONNECT`, verdicts de passe, sonde de santé, réseau
 * local). Ce store ne garde en propre que le lock d'édition, qui est un état
 * de page.
 *
 * Priorité d'affichage (composant) : expired > offline > unreachable >
 * realtime-down > lock by others > lock by me ; « connecté » est silencieux.
 */

import {
  presence,
  presenceStatus,
  type PresenceState,
  type PresenceStatus,
} from "$lib/db-sync/presence";
import { sessionState } from "./globalstate/session-state.svelte";

export type LockStatus =
  | { type: "locked-by-me" }
  | { type: "locked-by-other"; userName: string }
  | null;

/** Statut affichable local au store : session expirée ou projection réseau. */
export type StatusBarStatus = "expired" | PresenceStatus;

class StatusBarStore {
  #lockStatus = $state<LockStatus>(null);
  /** Miroir réactif de la présence — jamais écrit par un tiers. */
  #presenceState = $state<PresenceState>(presence.state);

  constructor() {
    presence.subscribe((state) => {
      this.#presenceState = state;
    });
  }

  /**
   * État affichable (`null` = rien à signaler) : session expirée prioritaire,
   * sinon projection réseau de `presence` (une preuve positive levée par
   * `PB_CONNECT` ou une réponse 2xx disparaît sans attendre le prochain
   * resync). Réactif aux deux sources : `sessionState.status` est `$state`.
   */
  get status(): StatusBarStatus | null {
    return sessionState.status === "expired"
      ? "expired"
      : presenceStatus(this.#presenceState);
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
