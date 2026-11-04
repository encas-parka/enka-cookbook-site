/**
 * Fraîcheur des données de session — canal d'affichage distinct de la
 * connectivité (ADR 0009 §6).
 *
 * L'orchestrateur de session reste la source de vérité (`lastSyncAt`,
 * `lastOutcome`) ; ce store ne fait que miroir le verdict de la dernière passe
 * pour la bannière globale. `isStale` n'est vrai qu'après une passe réseau
 * réellement incomplète ET si une synchro complète a déjà eu lieu : sans
 * horodatage, « Dernière synchro » n'aurait rien à dire.
 */

import type { NetworkPhaseOutcome } from "$lib/db-sync/session-orchestrator";

class SyncFreshnessStore {
  #lastSyncAt = $state<number | null>(null);
  #stale = $state(false);

  /** Horodatage (ms) de la dernière passe réseau complète. */
  get lastSyncAt(): number | null {
    return this.#lastSyncAt;
  }

  /** Vrai quand la dernière passe utile a échoué sur le transport. */
  get isStale(): boolean {
    return this.#lastSyncAt !== null && this.#stale;
  }

  /**
   * Verdict de la dernière passe : `complete` rafraîchit, `incomplete` marque
   * les données périmées. `refused` (session morte) et `forbidden` (règles)
   * n'informent pas la fraîcheur : leurs canaux sont la modale et le statut,
   * et une passe refusée ne prouve pas que le cache a vieilli.
   */
  recordPass(outcome: NetworkPhaseOutcome, lastSyncAt: number | null): void {
    if (outcome === "complete") {
      this.#lastSyncAt = lastSyncAt;
      this.#stale = false;
      return;
    }
    if (outcome === "incomplete") {
      this.#lastSyncAt = lastSyncAt;
      this.#stale = true;
    }
  }

  reset(): void {
    this.#lastSyncAt = null;
    this.#stale = false;
  }
}

export const syncFreshnessStore = new SyncFreshnessStore();
