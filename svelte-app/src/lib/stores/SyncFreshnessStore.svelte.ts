/**
 * Fraîcheur des données de session — canal d'affichage distinct de la
 * connectivité (ADR 0009 — fraîcheur des données).
 *
 * Deux sources, un seul affichage : le verdict de la dernière passe
 * (`recordPass`) date la dernière synchro complète et lève `stale` ; les
 * issues de lecture de page (`recordRead`) décrivent le dernier écran lu — un
 * échec de transport le lève, une lecture réussie l'éteint. L'horodatage reste
 * celui de la dernière passe complète : une lecture de page ne l'avance pas.
 * `isStale` n'est vrai qu'avec un horodatage existant (passe complète de la
 * session ou curseur laissé par la session précédente).
 */

import { db } from "$lib/db-sync/pb-sync";
import type { ReadOutcome } from "$lib/db-sync/read-observations";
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

  /**
   * Vrai quand la dernière observation utile est un échec de transport d'une
   * lecture ou une passe incomplète, et qu'un horodatage existe.
   */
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

  /**
   * Issue d'une passe de lecture de page (`runFetch` → `read-observations`).
   * Un échec de transport lève la bannière ; un succès l'éteint sans toucher à
   * l'horodatage — il reste celui de la dernière passe complète. Chaque
   * observation incrémente la génération : une lecture de cache lancée par un
   * échec est invalidée par toute observation plus récente, y compris un `ok`
   * ou un `reset()`.
   */
  async recordRead(outcome: ReadOutcome): Promise<void> {
    const generation = ++this.#generation;
    if (outcome === "ok") {
      this.#stale = false;
      return;
    }

    this.#stale = true;
    if (this.#lastSyncAt !== null) return;

    const cached = await readCachedLastSyncAt();
    if (generation !== this.#generation) return;
    this.#lastSyncAt = cached;
  }

  reset(): void {
    this.#generation++;
    this.#lastSyncAt = null;
    this.#stale = false;
  }
}

export const syncFreshnessStore = new SyncFreshnessStore();
