/**
 * Page publique d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_pages` vit hors du moteur de sync (D-12, ADR 0013 comme patron) : ce
 * store garde la page lue par équipe pendant un TTL court, invalide son
 * entrée à chaque écriture acceptée et vide tout son cache au changement
 * d'identité. Le store ne lit ni `globalState` ni `pb.authStore` : l'identité
 * lui est notifiée (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie.
 */

import { SvelteMap } from "svelte/reactivity";
import {
  createTeamPage,
  getTeamPage,
  setTeamPagePublished,
  updateTeamPage,
  type TeamPage,
  type TeamPageInput,
} from "$lib/services/pb-team-pages";

/** Validité du cache par équipe — court : une page éditée ailleurs reste fraîche. */
export const TEAM_PAGE_CACHE_TTL_MS = 60_000;

interface TeamPageEntry {
  page: TeamPage | null;
  fetchedAt: number;
}

class TeamPageStore {
  #entries = new SvelteMap<string, TeamPageEntry>();
  #identityUserId: string | null = null;
  #loading = $state(false);
  /** Échec de lecture — seul `load` l'écrit. */
  #readError = $state<string | null>(null);
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get loading(): boolean {
    return this.#loading;
  }

  get readError(): string | null {
    return this.#readError;
  }

  get writeError(): string | null {
    return this.#writeError;
  }

  /** L'équipe a-t-elle déjà été lue (page présente ou absence confirmée) ? */
  isLoaded(teamId: string): boolean {
    return this.#entries.has(teamId);
  }

  /** Page en cache de l'équipe, ou `null` (absente ou pas encore chargée). */
  page(teamId: string): TeamPage | null {
    return this.#entries.get(teamId)?.page ?? null;
  }

  /**
   * Charge la page de l'équipe. Un cache frais de moins de
   * `TEAM_PAGE_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : état `readError`, cache précédent conservé, pas
   * d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.#entries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < TEAM_PAGE_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#loading = true;
    this.#readError = null;
    try {
      const page = await getTeamPage(teamId);
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { page, fetchedAt: Date.now() });
      }
    } catch (err) {
      this.#readError =
        err instanceof Error
          ? err.message
          : "Erreur de chargement de la page publique";
      console.error(
        "[TeamPageStore] Chargement de la page publique échoué:",
        err,
      );
    } finally {
      this.#loading = false;
    }
  }

  /** Crée le brouillon de la page et met le cache à jour depuis le record sauvé. */
  async create(teamId: string, input: TeamPageInput): Promise<TeamPage> {
    return this.#write(teamId, () => createTeamPage(teamId, input));
  }

  /** Enregistre les champs éditables et remplace l'entrée par le record sauvé. */
  async update(
    teamId: string,
    pageId: string,
    input: TeamPageInput,
  ): Promise<TeamPage> {
    return this.#write(teamId, () => updateTeamPage(pageId, input));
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
    const identityUserId = this.#identityUserId;
    this.#loading = true;
    this.#writeError = null;
    try {
      const saved = await run();
      // Même règle que la lecture : une identité changée pendant l'écriture
      // ne doit pas réécrire le cache de la nouvelle session.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { page: saved, fetchedAt: Date.now() });
      }
      return saved;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement de la page publique";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * pages sont des données d'owners, rien ne doit survivre à une sortie de
   * session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#identityUserId) return;
    this.#identityUserId = userId;
    this.#entries.clear();
    this.#readError = null;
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
    this.#loading = false;
    this.#readError = null;
    this.#writeError = null;
  }
}

export const teamPageStore = new TeamPageStore();
