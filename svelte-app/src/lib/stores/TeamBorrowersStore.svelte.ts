/**
 * Réglages du Lien emprunteur d'une équipe — cache mémoire court, sans Dexie
 * ni sync.
 *
 * `team_borrower_settings` vit hors du moteur de sync (ADR 0027) : ce store
 * garde les réglages lus par équipe pendant un TTL court (60 s), les remplace
 * à chaque écriture acceptée du responsable (ensure / update / rotate) et vide
 * tout son cache au changement d'identité. Le store ne lit ni `globalState` ni
 * `pb.authStore` : l'identité lui est notifiée (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie. Le jeton reste une
 * donnée owner : rien ne survit à une sortie de session ou à un changement de
 * compte.
 */

import { SvelteMap } from "svelte/reactivity";
import { describeSyncError } from "$lib/utils/sync-error-messages";
import {
  ensureBorrowerSettings,
  getBorrowerSettings,
  rotateBorrowerSettings,
  updateBorrowerSettings,
  type BorrowerSettings,
  type BorrowerSettingsPatch,
} from "$lib/services/pb-borrowers-owner";

/** Validité du cache par équipe — court : un réglage modifié ailleurs reste frais. */
export const BORROWER_SETTINGS_CACHE_TTL_MS = 60_000;

interface BorrowerSettingsEntry {
  settings: BorrowerSettings | null;
  fetchedAt: number;
}

class TeamBorrowersStore {
  #entries = new SvelteMap<string, BorrowerSettingsEntry>();
  #identityUserId: string | null = null;
  /** Échec de lecture **par équipe** — seul `load` l'écrit. */
  #readErrors = new SvelteMap<string, string>();
  /** Lectures en vol par équipe (compteur : deux `load` d'une même équipe). */
  #pendingLoads = new SvelteMap<string, number>();
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Erreur de la dernière lecture de l'équipe, `null` sinon. */
  readError(teamId: string): string | null {
    return this.#readErrors.get(teamId) ?? null;
  }

  /** Une lecture de l'équipe est-elle en vol ? */
  isLoading(teamId: string): boolean {
    return (this.#pendingLoads.get(teamId) ?? 0) > 0;
  }

  /** L'équipe a-t-elle déjà été lue (ligne présente ou absence confirmée) ? */
  isLoaded(teamId: string): boolean {
    return this.#entries.has(teamId);
  }

  /** Réglages en cache de l'équipe, ou `null` (absents ou pas encore chargés). */
  settings(teamId: string): BorrowerSettings | null {
    return this.#entries.get(teamId)?.settings ?? null;
  }

  /**
   * Charge les réglages de l'équipe. Un cache frais de moins de
   * `BORROWER_SETTINGS_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.#entries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < BORROWER_SETTINGS_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#pendingLoads.set(teamId, (this.#pendingLoads.get(teamId) ?? 0) + 1);
    this.#readErrors.delete(teamId);
    try {
      const settings = await getBorrowerSettings(teamId);
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { settings, fetchedAt: Date.now() });
      }
    } catch (err) {
      // Même règle : une erreur tardive d'une identité quittée ne s'affiche
      // pas sous la nouvelle session.
      if (this.#identityUserId === identityUserId) {
        this.#readErrors.set(teamId, describeSyncError(err));
      }
      console.error(
        "[TeamBorrowersStore] Chargement des réglages emprunteur échoué:",
        err,
      );
    } finally {
      const pending = (this.#pendingLoads.get(teamId) ?? 1) - 1;
      if (pending > 0) this.#pendingLoads.set(teamId, pending);
      else this.#pendingLoads.delete(teamId);
    }
  }

  /** Assure la ligne de réglages (crée la ligne par défaut si absente) et met le cache à jour. */
  async ensure(teamId: string): Promise<BorrowerSettings> {
    return this.#write(teamId, () => ensureBorrowerSettings(teamId));
  }

  /** Bascule les réglages fournis et remplace l'entrée par la réponse serveur. */
  async update(
    teamId: string,
    patch: BorrowerSettingsPatch,
  ): Promise<BorrowerSettings> {
    return this.#write(teamId, () => updateBorrowerSettings(teamId, patch));
  }

  /** Régénère le jeton et remplace l'entrée par la réponse serveur. */
  async rotate(teamId: string): Promise<BorrowerSettings> {
    return this.#write(teamId, () => rotateBorrowerSettings(teamId));
  }

  async #write(
    teamId: string,
    run: () => Promise<BorrowerSettings>,
  ): Promise<BorrowerSettings> {
    const identityUserId = this.#identityUserId;
    this.#writeError = null;
    try {
      const saved = await run();
      // Même règle que la lecture : une identité changée pendant l'écriture
      // ne doit pas réécrire le cache de la nouvelle session.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { settings: saved, fetchedAt: Date.now() });
        this.#readErrors.delete(teamId);
      }
      return saved;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement des réglages emprunteur";
      throw err;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * réglages portent un jeton secret d'équipe, rien ne doit survivre à une
   * sortie de session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#identityUserId) return;
    this.#identityUserId = userId;
    this.#entries.clear();
    this.#readErrors.clear();
    this.#pendingLoads.clear();
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#entries.clear();
    this.#identityUserId = null;
    this.#readErrors.clear();
    this.#pendingLoads.clear();
    this.#writeError = null;
  }
}

export const teamBorrowersStore = new TeamBorrowersStore();
