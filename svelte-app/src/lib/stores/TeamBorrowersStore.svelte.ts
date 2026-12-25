/**
 * Réglages du Lien emprunteur d'une équipe — cache mémoire court, sans Dexie
 * ni sync.
 *
 * `team_borrower_settings` vit hors du moteur de sync (ADR 0027) : ce store
 * garde les réglages lus par équipe pendant un TTL court (60 s), les remplace
 * à chaque écriture acceptée du responsable (ensure / update / rotate) et vide
 * tout son cache au changement d'identité. Le store ne lit ni `globalState` ni
 * `pb.authStore` : l'identité lui est notifiée (`setIdentity` / `clearIdentity`),
 * et la primitive `createKeyedCache` porte les deux caches (réglages et liste
 * des emprunteurs) avec leurs TTL, compteurs en vol, erreurs de lecture et
 * garde d'identité.
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie. Le jeton reste une
 * donnée owner : rien ne survit à une sortie de session ou à un changement de
 * compte.
 */

import { describeActionError } from "$lib/utils/sync-error-messages";
import { createKeyedCache } from "$lib/utils/keyed-cache.svelte";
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

class TeamBorrowersStore {
  #settingsCache = createKeyedCache<BorrowerSettings | null>({
    ttlMs: BORROWER_SETTINGS_CACHE_TTL_MS,
    fetch: (teamId) => getBorrowerSettings(teamId),
  });
  #borrowersCache = createKeyedCache<BorrowerLine[]>({
    ttlMs: BORROWER_SETTINGS_CACHE_TTL_MS,
    fetch: (teamId) => listBorrowers(teamId),
  });
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Erreur de la dernière lecture de l'équipe, `null` sinon. */
  readError(teamId: string): string | null {
    return this.#settingsCache.readError(teamId);
  }

  /** Une lecture de l'équipe est-elle en vol ? */
  isLoading(teamId: string): boolean {
    return this.#settingsCache.isLoading(teamId);
  }

  /** L'équipe a-t-elle déjà été lue (ligne présente ou absence confirmée) ? */
  isLoaded(teamId: string): boolean {
    return this.#settingsCache.has(teamId);
  }

  /** Réglages en cache de l'équipe, ou `null` (absents ou pas encore chargés). */
  settings(teamId: string): BorrowerSettings | null {
    return this.#settingsCache.value(teamId) ?? null;
  }

  /**
   * Charge les réglages de l'équipe. Un cache frais de moins de
   * `BORROWER_SETTINGS_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   */
  load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    return this.#settingsCache.load(teamId, options);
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
    const capturedIdentity = this.#settingsCache.captureIdentity();
    this.#writeError = null;
    try {
      const saved = await run();
      // Même règle que la lecture : une identité changée pendant l'écriture
      // ne doit pas réécrire le cache de la nouvelle session.
      if (this.#settingsCache.isSameIdentity(capturedIdentity)) {
        this.#settingsCache.setEntry(teamId, saved);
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
    return this.#borrowersCache.value(teamId) ?? [];
  }

  /** La liste des emprunteurs de l'équipe a-t-elle déjà été lue ? */
  areBorrowersLoaded(teamId: string): boolean {
    return this.#borrowersCache.has(teamId);
  }

  /** Une lecture de la liste des emprunteurs est-elle en vol ? */
  isLoadingBorrowers(teamId: string): boolean {
    return this.#borrowersCache.isLoading(teamId);
  }

  /** Erreur de la dernière lecture de la liste, `null` sinon. */
  borrowersReadError(teamId: string): string | null {
    return this.#borrowersCache.readError(teamId);
  }

  /**
   * Charge la liste des emprunteurs de l'équipe (TTL court, comme les
   * réglages ; `force` contourne). Échec : erreur de l'équipe, cache
   * précédent conservé, pas d'exception.
   */
  loadBorrowers(
    teamId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    return this.#borrowersCache.load(teamId, options);
  }

  /**
   * Invite des emails (ou réactive les lignes révoquées) puis rafraîchit la
   * liste par une relecture forcée. Renvoie les résultats par destinataire.
   */
  invite(teamId: string, emails: string[]): Promise<BorrowerInviteResult[]> {
    return this.#writeBorrowers(
      teamId,
      "Invitation des emprunteurs échouée",
      () => inviteBorrowers(teamId, emails),
    );
  }

  /** Révoque un emprunteur puis rafraîchit la liste (relecture forcée). */
  revoke(teamId: string, borrowerId: string): Promise<BorrowerLine> {
    return this.#writeBorrowers(
      teamId,
      "Révocation de l'emprunteur échouée",
      () => revokeBorrower(borrowerId),
    );
  }

  /**
   * Écriture d'emprunteur commune : message d'écriture classifié et détail brut
   * en console en cas d'échec (exception relancée), puis relecture forcée de la
   * liste si l'identité n'a pas changé pendant l'écriture.
   */
  async #writeBorrowers<T>(
    teamId: string,
    errorLabel: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const capturedIdentity = this.#borrowersCache.captureIdentity();
    this.#writeError = null;
    let result: T;
    try {
      result = await run();
    } catch (err) {
      this.#writeError = writeErrorMessage(err);
      console.error(`[TeamBorrowersStore] ${errorLabel}:`, err);
      throw err;
    }
    if (this.#borrowersCache.isSameIdentity(capturedIdentity)) {
      await this.loadBorrowers(teamId, { force: true });
    }
    return result;
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * réglages portent un jeton secret d'équipe, rien ne doit survivre à une
   * sortie de session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#settingsCache.captureIdentity()) return;
    this.#settingsCache.setIdentity(userId);
    this.#borrowersCache.setIdentity(userId);
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#settingsCache.softReset();
    this.#borrowersCache.softReset();
    this.#writeError = null;
  }
}

export const teamBorrowersStore = new TeamBorrowersStore();
