/**
 * StatusBarStore — état centralisé pour le composant StatusBar.
 *
 * Sources de statut :
 *   - offline (géré automatiquement par le composant StatusBar)
 *   - serveur : écrivains uniques (contrat ADR 0005/0007) — les signaux SSE
 *     écrivent « realtime-unavailable » (perte stable, debouncée) et null
 *     (teardown) via le callback câblé dans GlobalState ; l'orchestrateur de
 *     session écrit « unreachable » (resync ou phase réseau en échec),
 *     « realtime-unavailable » (phase réseau réussie mais SSE bas — HTTP
 *     répond, le direct est coupé) et « connected » (resync complet ET SSE
 *     haut — jamais sur le seul retour du SSE) via le callback de son
 *     câblage ; « expired » est écrit par le câblage app de `onAuthError` —
 *     `401` sur toute opération, `400` seulement sur `authRefresh` (ou
 *     `response.code === 401`) ; un `400` de validation sur un fetch est une
 *     passe incomplète, jamais « Session expirée ». Aucun statut sur un échec
 *     réseau (`status 0`). Un refus de permission ou un introuvable
 *     (`403`/`404`, outcome `forbidden`) n'écrit **aucun** statut : ni
 *     « Session expirée » ni « Serveur indisponible ». Priorité d'affichage :
 *     expired > unreachable > realtime-unavailable > connected.
 *   - lock by others / lock by me (poussé par les pages d'édition)
 *
 * La priorité d'affichage (composant) est : expired > offline > unreachable >
 * realtime-unavailable > lock by others > lock by me.
 */

export type LockStatus =
  | { type: "locked-by-me" }
  | { type: "locked-by-other"; userName: string }
  | null;

export type ServerStatus =
  "connected" | "realtime-unavailable" | "unreachable" | "expired" | null;

class StatusBarStore {
  #lockStatus = $state<LockStatus>(null);
  #serverStatus = $state<ServerStatus>(null);

  get lockStatus(): LockStatus {
    return this.#lockStatus;
  }

  get serverStatus(): ServerStatus {
    return this.#serverStatus;
  }

  /**
   * Met à jour le statut du serveur.
   * Appelé par les deux câblages app des signaux serveur : callback
   * `onStatus` de pb-realtime et de l'orchestrateur de session (voir
   * l'entête — écrivains uniques).
   */
  setServerStatus(status: ServerStatus) {
    this.#serverStatus = status;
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
