/**
 * Page publique d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_pages` vit hors du moteur de sync (ADR 0013 comme patron) : ce
 * store garde la page lue par équipe pendant un TTL court, invalide son
 * entrée à chaque écriture acceptée et vide tout son cache au changement
 * d'identité. Le cache lui-même (entrées, TTL, compteur en vol, erreurs de
 * lecture, garde d'identité) vient de `createKeyedCache`. Le store ne lit ni
 * `globalState` ni `pb.authStore` : l'identité lui est notifiée (`setIdentity`
 * / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie.
 */

import { createKeyedCache } from "$lib/utils/keyed-cache.svelte";
import {
  createTeamPage,
  getTeamPage,
  setTeamPagePublished,
  updateTeamPage,
  type TeamPage,
  type TeamPageInput,
  type TeamPageFiles,
} from "$lib/services/pb-team-pages";

/** Validité du cache par équipe — court : une page éditée ailleurs reste fraîche. */
export const TEAM_PAGE_CACHE_TTL_MS = 60_000;

class TeamPageStore {
  #cache = createKeyedCache<TeamPage | null>({
    ttlMs: TEAM_PAGE_CACHE_TTL_MS,
    fetch: (teamId) => getTeamPage(teamId),
  });
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Erreur de la dernière lecture de l'équipe, `null` sinon. */
  readError(teamId: string): string | null {
    return this.#cache.readError(teamId);
  }

  /** Une lecture de l'équipe est-elle en vol ? */
  isLoading(teamId: string): boolean {
    return this.#cache.isLoading(teamId);
  }

  /** L'équipe a-t-elle déjà été lue (page présente ou absence confirmée) ? */
  isLoaded(teamId: string): boolean {
    return this.#cache.has(teamId);
  }

  /** Page en cache de l'équipe, ou `null` (absente ou pas encore chargée). */
  page(teamId: string): TeamPage | null {
    return this.#cache.value(teamId) ?? null;
  }

  /**
   * Charge la page de l'équipe. Un cache frais de moins de
   * `TEAM_PAGE_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    return this.#cache.load(teamId, options);
  }

  /** Crée le brouillon de la page et met le cache à jour depuis le record sauvé. */
  async create(
    teamId: string,
    input: TeamPageInput,
    files?: TeamPageFiles,
  ): Promise<TeamPage> {
    return this.#write(teamId, () => createTeamPage(teamId, input, files));
  }

  /** Enregistre les champs éditables et remplace l'entrée par le record sauvé. */
  async update(
    teamId: string,
    pageId: string,
    input: TeamPageInput,
    files?: TeamPageFiles,
  ): Promise<TeamPage> {
    return this.#write(teamId, () => updateTeamPage(pageId, input, files));
  }

  /** Publie ou masque la page (état enregistré) et met le cache à jour. */
  async setPublished(
    teamId: string,
    pageId: string,
    published: boolean,
  ): Promise<TeamPage> {
    return this.#write(teamId, () => setTeamPagePublished(pageId, published));
  }

  async #write(
    teamId: string,
    run: () => Promise<TeamPage>,
  ): Promise<TeamPage> {
    const capturedIdentity = this.#cache.captureIdentity();
    this.#writeError = null;
    try {
      const saved = await run();
      // Même règle que la lecture : une identité changée pendant l'écriture
      // ne doit pas réécrire le cache de la nouvelle session.
      if (this.#cache.isSameIdentity(capturedIdentity)) {
        this.#cache.setEntry(teamId, saved);
      }
      return saved;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement de la page publique";
      throw err;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * pages sont des données d'owners, rien ne doit survivre à une sortie de
   * session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (this.#cache.captureIdentity() === userId) return;
    this.#cache.setIdentity(userId);
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#cache.softReset();
    this.#writeError = null;
  }
}

export const teamPageStore = new TeamPageStore();
