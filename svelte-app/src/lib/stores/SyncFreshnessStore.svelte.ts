/**
 * Fraîcheur des données de session — canal d'affichage distinct de la
 * connectivité (ADR 0009 §6).
 *
 * L'orchestrateur de session reste la source de vérité (`lastSyncAt`,
 * `lastOutcome`) ; ce store ne fait que miroir le verdict de la dernière passe
 * pour la bannière globale. `isStale` n'est vrai qu'après une passe réseau
 * réellement incomplète ET si un horodatage existe (passe complète de la
 * session ou curseur laissé par la session précédente).
 */

import { db } from "$lib/db-sync/pb-sync";
import type { NetworkPhaseOutcome } from "$lib/db-sync/session-orchestrator";

/**
 * Dernier curseur de cache, toutes collections confondues. Au premier boot
 * hors ligne, l'orchestrateur n'a pas encore de `lastSyncAt` de session : le
 * curseur de la session précédente est la seule date disponible. Lecture
 * seule, best-effort.
 */
async function readCachedLastSyncAt(): Promise<number | null> {
  try {
    const rows = await db.syncMeta.toArray();
    let latest: number | null = null;
    for (const row of rows) {
      if (!row.lastSync) continue;
      const parsed = Date.parse(row.lastSync.replace(" ", "T"));
      if (Number.isFinite(parsed) && (latest === null || parsed > latest)) {
        latest = parsed;
      }
    }
    return latest;
  } catch (err) {
    console.error("[SyncFreshnessStore] Lecture de syncMeta échouée:", err);
    return null;
  }
}

class SyncFreshnessStore {
  #lastSyncAt = $state<number | null>(null);
  #stale = $state(false);
  /** Invalide une lecture de cache dépassée par une passe plus récente. */
  #generation = 0;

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
    this.#generation++;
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

  /**
   * Verdict de passe avec repli sur le cache : au premier boot hors ligne,
   * `lastSyncAt` est nul alors que la session précédente a laissé un curseur
   * dans `syncMeta`. La lecture ne remplace pas une passe plus récente.
   */
  async recordPassWithCache(
    outcome: NetworkPhaseOutcome,
    lastSyncAt: number | null,
  ): Promise<void> {
    if (outcome !== "incomplete" || lastSyncAt !== null) {
      this.recordPass(outcome, lastSyncAt);
      return;
    }

    const generation = ++this.#generation;
    const cached = await readCachedLastSyncAt();
    if (generation !== this.#generation) return;
    this.recordPass(outcome, cached);
  }

  reset(): void {
    this.#generation++;
    this.#lastSyncAt = null;
    this.#stale = false;
  }
}

export const syncFreshnessStore = new SyncFreshnessStore();
