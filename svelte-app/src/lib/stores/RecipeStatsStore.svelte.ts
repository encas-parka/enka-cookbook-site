/**
 * Agrégats de notes par recette — cache mémoire public (aucune table Dexie).
 *
 * Source : `recipe_stats`, lecture publique à la demande. Le store est un
 * singleton de module chargé une fois par onglet (TTL court) : la première
 * page qui affiche une note déclenche le fetch, les suivantes partagent la
 * map. Il ne se réinitialise pas au logout — aucune donnée d'identité n'y
 * entre.
 *
 * Aucun `$effect` ici : le fetch part de `ensureLoaded()` (montage de page) et
 * `refresh(recipeId)` après une écriture d'avis. Les erreurs de lecture sont
 * un état affichable (`error`), jamais une exception : une carte ou une fiche
 * dégrade son badge sans tomber.
 */

import { SvelteMap } from "svelte/reactivity";
import {
  getStats,
  listStats,
  type RecipeStats,
} from "$lib/services/pb-reviews";

/** Validité du chargement complet — court : les notes bougent à chaque avis. */
export const STATS_CACHE_TTL_MS = 60_000;

class RecipeStatsStore {
  #stats = new SvelteMap<string, RecipeStats>();
  /** Date du dernier chargement complet ; `null` = jamais chargé. */
  #loadedAt: number | null = null;
  /** Passe en vol — deux consommateurs au montage partagent un seul fetch. */
  #loadPromise: Promise<void> | null = null;
  #loading = $state(false);
  #error = $state<string | null>(null);

  get loading(): boolean {
    return this.#loading;
  }

  get error(): string | null {
    return this.#error;
  }

  /** Agrégat connu, ou `undefined` tant que le store n'a pas chargé. */
  get(recipeId: string): RecipeStats | undefined {
    return this.#stats.get(recipeId);
  }

  /**
   * Charge tous les agrégats si le TTL est dépassé. Idempotent et concurrent :
   * un appel pendant une passe en vol attend la même promesse.
   */
  async ensureLoaded(): Promise<void> {
    if (this.#loadPromise) return this.#loadPromise;
    if (
      this.#loadedAt !== null &&
      Date.now() - this.#loadedAt < STATS_CACHE_TTL_MS
    ) {
      return;
    }

    this.#loadPromise = this.#runLoad();
    try {
      await this.#loadPromise;
    } finally {
      this.#loadPromise = null;
    }
  }

  async #runLoad(): Promise<void> {
    this.#loading = true;
    this.#error = null;
    try {
      const stats = await listStats();
      this.#stats.clear();
      for (const entry of stats) {
        this.#stats.set(entry.recipe, entry);
      }
      this.#loadedAt = Date.now();
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de chargement des notes";
      console.error("[RecipeStatsStore] Chargement des agrégats échoué:", err);
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Recharge l'agrégat d'une recette après une écriture d'avis.
   *
   * Best-effort : l'écriture a déjà abouti, un échec de rafraîchissement ne
   * doit pas la faire échouer ni vider la valeur connue.
   */
  async refresh(recipeId: string): Promise<void> {
    try {
      const stats = await getStats(recipeId);
      if (stats) {
        this.#stats.set(recipeId, stats);
      } else {
        this.#stats.delete(recipeId);
      }
      this.#error = null;
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de chargement des notes";
      console.error(
        "[RecipeStatsStore] Rafraîchissement de l'agrégat échoué:",
        err,
      );
    }
  }

  /**
   * Vide le cache sans toucher au service. Réservé aux tests et aux outils :
   * le store public n'est jamais purgé aux transitions d'identité.
   */
  softReset(): void {
    this.#stats.clear();
    this.#loadedAt = null;
    this.#loadPromise = null;
    this.#loading = false;
    this.#error = null;
  }
}

export const recipeStatsStore = new RecipeStatsStore();
