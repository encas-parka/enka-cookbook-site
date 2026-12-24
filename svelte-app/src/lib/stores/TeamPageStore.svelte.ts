/**
 * Page publique d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_pages` vit hors du moteur de sync (ADR 0013 comme patron) : ce
 * store garde la page lue par équipe pendant un TTL court, invalide son
 * entrée à chaque écriture acceptée et vide tout son cache au changement
 * d'identité. Le store ne lit ni `globalState` ni `pb.authStore` : l'identité
 * lui est notifiée (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie.
 */

import { SvelteMap } from "svelte/reactivity";
import { describeSyncError } from "$lib/utils/sync-error-messages";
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
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.#entries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < TEAM_PAGE_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#pendingLoads.set(teamId, (this.#pendingLoads.get(teamId) ?? 0) + 1);
    this.#readErrors.delete(teamId);
    try {
      const page = await getTeamPage(teamId);
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { page, fetchedAt: Date.now() });
      }
    } catch (err) {
      // Même règle : une erreur tardive d'une identité quittée ne s'affiche
      // pas sous la nouvelle session.
      if (this.#identityUserId === identityUserId) {
        this.#readErrors.set(teamId, describeSyncError(err));
      }
      console.error(
        "[TeamPageStore] Chargement de la page publique échoué:",
        err,
      );
    } finally {
      const pending = (this.#pendingLoads.get(teamId) ?? 1) - 1;
      if (pending > 0) this.#pendingLoads.set(teamId, pending);
      else this.#pendingLoads.delete(teamId);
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

export const teamPageStore = new TeamPageStore();
