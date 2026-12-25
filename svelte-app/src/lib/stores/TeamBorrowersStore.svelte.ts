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
import {
  describeActionError,
  describeSyncError,
} from "$lib/utils/sync-error-messages";
import {
  ensureBorrowerSettings,
  getBorrowerSettings,
  inviteBorrowers,
  listBorrowers,
  resolveBorrowerSettingsError,
  revokeBorrower,
  rotateBorrowerSettings,
  updateBorrowerSettings,
  type BorrowerInviteResult,
  type BorrowerLine,
  type BorrowerSettings,
  type BorrowerSettingsPatch,
} from "$lib/services/pb-borrowers-owner";

/** Validité du cache par équipe — court : un réglage modifié ailleurs reste frais. */
export const BORROWER_SETTINGS_CACHE_TTL_MS = 60_000;

/**
 * Message affichable d'un échec d'écriture : message métier du domaine, sinon
 * classification d'action ; le détail brut reste en console.
 */
function writeErrorMessage(err: unknown): string {
  return resolveBorrowerSettingsError(err) ?? describeActionError(err);
}

interface BorrowerSettingsEntry {
  settings: BorrowerSettings | null;
  fetchedAt: number;
}

interface BorrowerListEntry {
  borrowers: BorrowerLine[];
  fetchedAt: number;
}

class TeamBorrowersStore {
  #entries = new SvelteMap<string, BorrowerSettingsEntry>();
  #borrowerEntries = new SvelteMap<string, BorrowerListEntry>();
  #borrowerReadErrors = new SvelteMap<string, string>();
  #borrowerPendingLoads = new SvelteMap<string, number>();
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
      this.#writeError = writeErrorMessage(err);
      console.error(
        "[TeamBorrowersStore] Enregistrement des réglages emprunteur échoué:",
        err,
      );
      throw err;
    }
  }

  /** Emprunteurs en cache de l'équipe (liste vide si absente ou pas encore lue). */
  borrowers(teamId: string): BorrowerLine[] {
    return this.#borrowerEntries.get(teamId)?.borrowers ?? [];
  }

  /** La liste des emprunteurs de l'équipe a-t-elle déjà été lue ? */
  areBorrowersLoaded(teamId: string): boolean {
    return this.#borrowerEntries.has(teamId);
  }

  /** Une lecture de la liste des emprunteurs est-elle en vol ? */
  isLoadingBorrowers(teamId: string): boolean {
    return (this.#borrowerPendingLoads.get(teamId) ?? 0) > 0;
  }

  /** Erreur de la dernière lecture de la liste, `null` sinon. */
  borrowersReadError(teamId: string): string | null {
    return this.#borrowerReadErrors.get(teamId) ?? null;
  }

  /**
   * Charge la liste des emprunteurs de l'équipe (TTL court, comme les
   * réglages ; `force` contourne). Échec : erreur de l'équipe, cache
   * précédent conservé, pas d'exception.
   */
  async loadBorrowers(
    teamId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    const entry = this.#borrowerEntries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < BORROWER_SETTINGS_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#borrowerPendingLoads.set(
      teamId,
      (this.#borrowerPendingLoads.get(teamId) ?? 0) + 1,
    );
    this.#borrowerReadErrors.delete(teamId);
    try {
      const borrowers = await listBorrowers(teamId);
      if (this.#identityUserId === identityUserId) {
        this.#borrowerEntries.set(teamId, { borrowers, fetchedAt: Date.now() });
      }
    } catch (err) {
      if (this.#identityUserId === identityUserId) {
        this.#borrowerReadErrors.set(teamId, describeSyncError(err));
      }
      console.error(
        "[TeamBorrowersStore] Chargement des emprunteurs échoué:",
        err,
      );
    } finally {
      const pending = (this.#borrowerPendingLoads.get(teamId) ?? 1) - 1;
      if (pending > 0) this.#borrowerPendingLoads.set(teamId, pending);
      else this.#borrowerPendingLoads.delete(teamId);
    }
  }

  /**
   * Invite des emails (ou réactive les lignes révoquées) puis rafraîchit la
   * liste par une relecture forcée. Renvoie les résultats par destinataire.
   */
  async invite(
    teamId: string,
    emails: string[],
  ): Promise<BorrowerInviteResult[]> {
    const identityUserId = this.#identityUserId;
    this.#writeError = null;
    let results: BorrowerInviteResult[];
    try {
      results = await inviteBorrowers(teamId, emails);
    } catch (err) {
      this.#writeError = writeErrorMessage(err);
      console.error(
        "[TeamBorrowersStore] Invitation des emprunteurs échouée:",
        err,
      );
      throw err;
    }
    if (this.#identityUserId === identityUserId) {
      await this.loadBorrowers(teamId, { force: true });
    }
    return results;
  }

  /** Révoque un emprunteur puis rafraîchit la liste (relecture forcée). */
  async revoke(teamId: string, borrowerId: string): Promise<BorrowerLine> {
    const identityUserId = this.#identityUserId;
    this.#writeError = null;
    let line: BorrowerLine;
    try {
      line = await revokeBorrower(borrowerId);
    } catch (err) {
      this.#writeError = writeErrorMessage(err);
      console.error(
        "[TeamBorrowersStore] Révocation de l'emprunteur échouée:",
        err,
      );
      throw err;
    }
    if (this.#identityUserId === identityUserId) {
      await this.loadBorrowers(teamId, { force: true });
    }
    return line;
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
    this.#borrowerEntries.clear();
    this.#readErrors.clear();
    this.#borrowerReadErrors.clear();
    this.#pendingLoads.clear();
    this.#borrowerPendingLoads.clear();
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#entries.clear();
    this.#borrowerEntries.clear();
    this.#identityUserId = null;
    this.#readErrors.clear();
    this.#borrowerReadErrors.clear();
    this.#pendingLoads.clear();
    this.#borrowerPendingLoads.clear();
    this.#writeError = null;
  }
}

export const teamBorrowersStore = new TeamBorrowersStore();
