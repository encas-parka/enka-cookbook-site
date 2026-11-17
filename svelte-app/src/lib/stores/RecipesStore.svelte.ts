/**
 * RecipesStore - Store de gestion des recettes avec Svelte 5 + pb-sync
 *
 * Architecture:
 * 1. PocketBase recipes → index unifié via pb-sync (delta sync + realtime)
 * 2. Bridge liveQuery: db.recipes → SvelteMap → $derived → RecipeIndexEntry[]
 * 3. Lazy loading: bridge (toujours à jour) ou collection.view() (remote fallback)
 *
 * pb-sync gère: delta sync PB → db.recipes, realtime, CRUD optimiste
 * Le store gère: index, lazy loading, recherche, verrous, groupes de variantes
 */

import { SvelteMap } from "svelte/reactivity";
import type { Recettes } from "$lib/types/pb";
import type {
  RecipeIndexEntry,
  RecipeForDisplay,
} from "../types/recipes.types";
import { parseRecipeToIndexEntry, parseAstuces } from "../utils/recipeUtils";
import { parseIngredients } from "../utils/ingredientUtils";
import fuzzysort from "fuzzysort";
import { globalState } from "./GlobalState.svelte";
import {
  createSyncCollection,
  bridgeToMap,
  db,
  pb,
  syncRegistry,
  type BridgeResult,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  type IntentKey,
} from "$lib/db-sync/intent-key";

class RecipesStore {
  // Curseur de session (ADR 0008 — exception recipes) : le canal `deletions` est auth-scoped,
  // un visiteur n'apprend jamais une suppression de recette en temps réel.
  // Le full de session (boot) + le filet TTL 24 h sont le rattrapage : la
  // réconciliation par diff purge les recettes absentes de la réponse.
  #collection = createSyncCollection<Recettes>(pb, db.recipes, "recipes", {
    sessionCursor: true,
  });

  #bridge: BridgeResult<Recettes> = bridgeToMap<Recettes>(() =>
    db.recipes.toArray(),
  );
  #rawRecipes = this.#bridge.map;

  // Unified index: convert bridge's Recettes → RecipeIndexEntry. Le filtre
  // `status !== "deleted"` reste en filet documenté le temps que le one-shot
  // serveur + les tombstones aient drainé les rows `status: "deleted"` des
  // caches clients ; après, plus aucune row de ce statut n'arrive (le delete
  // est un hard delete + tombstone, spec §8.4). Le fallback « Recette
  // inconnue » est équivalent côté UI.
  #recipesIndex = $derived.by(() => {
    const index = new SvelteMap<string, RecipeIndexEntry>();
    for (const recipe of this.#rawRecipes.values()) {
      if (recipe.status !== "deleted") {
        index.set(recipe.id, parseRecipeToIndexEntry(recipe));
      }
    }
    return index;
  });

  // UI state
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);

  // Dedup loading
  #loadingDetails = new Set<string>();
  #initPromise: Promise<void> | null = null;

  // syncReady: resolved when syncInitial() finishes
  #syncPromise: Promise<void> = Promise.resolve();
  #syncResolve: (() => void) | null = null;

  constructor() {
    // Déclaration SyncManager (ADR 0005) : wrapping des méthodes existantes,
    // idempotent par id. Pas de purgeLocal — recettes publiques, jamais
    // purgées aux transitions d'identité.
    const store = this;
    syncRegistry.register({
      id: "recipes",
      scope: "public",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
    });
  }

  // =============================================================================
  // GETTERS
  // =============================================================================

  get loading() {
    return this.#loading;
  }
  get error() {
    return this.#error;
  }
  get isInitialized() {
    return this.#isInitialized;
  }
  /**
   * Verdict de la dernière passe réseau. Distingue « vide » (false) de
   * « non chargé » (true) et de « pas encore de verdict » (null) sans
   * réutiliser `error`, réservé aux pages non rendables (ADR 0009 — canal par information).
   */
  get syncFailed(): boolean | null {
    return this.#syncFailed;
  }
  get syncReady(): Promise<void> {
    return this.#syncPromise;
  }
  get recipesIndex(): RecipeIndexEntry[] {
    return Array.from(this.#recipesIndex.values());
  }
  get count() {
    return this.#recipesIndex.size;
  }

  getAllRecipes(): RecipeIndexEntry[] {
    return Array.from(this.#recipesIndex.values());
  }

  // =============================================================================
  // 3-PHASE INIT
  // =============================================================================

  async loadCache(): Promise<void> {
    // Déclaration de session depuis le chemin de données : le cache local
    // s'ouvre au boot/login (visiteur compris — `setupRealtime` no-op alors).
    await this.setupRealtime().catch((err) =>
      console.error("[RecipesStore] Déclaration realtime échouée:", err),
    );
    if (this.#isInitialized) {
      console.log("[RecipesStore] Cache déjà chargé");
      return;
    }

    console.log("[RecipesStore] Chargement du cache...");
    this.#loading = true;
    this.#error = null;

    try {
      // Recipes are already available via bridge (#rawRecipes)
      // The $derived #recipesIndex automatically converts them to index entries
      this.#isInitialized = true;
      console.log(
        `[RecipesStore] Cache chargé: ${this.#recipesIndex.size} recettes`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Erreur lors du chargement du cache";
      this.#error = message;
      console.error("[RecipesStore]", message, err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Premier chargement complet depuis PocketBase (loading UI + syncReady).
   * Toggle `this.#loading` autour de la revalidation et résout `syncReady`
   * à la fin — le signal « l'index recettes est prêt » consommé par
   * ProductsStore avant son calcul de besoins.
   *
   * Un `syncReady` unique est installé par le premier appelant : deux
   * `syncInitial` concurrents (boot visiteur + login) partagent la même
   * promesse, sinon le second écraserait le résolveur du premier et son
   * consommateur resterait bloqué.
   * `syncInitial` asserte un début de session : full inconditionnel, qui
   * rattrape aussi les suppressions publiques.
   */
  async syncInitial(): Promise<void> {
    if (!this.#syncResolve) {
      this.#syncPromise = new Promise<void>((resolve) => {
        this.#syncResolve = resolve;
      });
    }

    try {
      return await this.#runWithLoading(() => this.syncRevalidate(true));
    } finally {
      this.#syncResolve?.();
      this.#syncResolve = null;
    }
  }

  /**
   * Revalidation silencieuse (delta sync, sans toggle loading — pas de flash
   * UI skeleton). Les appels concurrents sont sérialisés par la file du
   * moteur : aucun ne rend la main avant un fetch à lui, et `syncInitial`
   * n'annonce `syncReady` qu'après sa propre passe. Rethrow explicite pour
   * laisser l'appelant (orchestrateur de resync) décider du signalement.
   * Un changement d'utilisateur en vol (logout) discard le résultat.
   * `forceFull` asserte un début de session ; hors de là, la collection
   * reste en delta et repasse full au-delà du TTL (24 h par défaut).
   */
  async syncRevalidate(forceFull = false): Promise<void> {
    return this.#fetchAndMerge(forceFull);
  }

  /**
   * Action « Réessayer » d'une page dont les données n'ont jamais pu être
   * lues : relance la passe initiale et absorbe le rejet. Le verdict
   * `syncFailed` et la console portent l'échec, pas le bouton.
   */
  async retry(): Promise<void> {
    try {
      await this.syncInitial();
    } catch {
      // L'état et le log de la passe documentent l'échec.
    }
  }

  async #fetchAndMerge(forceFull: boolean): Promise<void> {
    // Une passe n'est pas un état de page : erreur effacée au départ, jamais
    // réécrite en échec de transport (ADR 0009 — canal par information).
    this.#error = null;
    console.log("[RecipesStore] Synchronisation depuis PocketBase...");

    try {
      const uid = globalState.userId;
      await this.#collection.revalidate(undefined, forceFull);
      // Logout en vol : ne pas livrer les données de l'utilisateur précédent
      // à la cache du suivant.
      if (globalState.userId !== uid) return;
      this.#error = null;
      this.#syncFailed = false;

      console.log(
        `[RecipesStore] Synchronisation terminée: ${this.#recipesIndex.size} recettes`,
      );
    } catch (err) {
      this.#syncFailed = true;
      console.error("[RecipesStore] Synchronisation échouée:", err);
      throw err;
    }
  }

  async #runWithLoading(work: () => Promise<void>): Promise<void> {
    this.#loading = true;
    try {
      return await work();
    } finally {
      this.#loading = false;
    }
  }

  async setupRealtime(): Promise<void> {
    if (this.#collection.isRegistered()) {
      console.log("[RecipesStore] Realtime déjà configuré");
      return;
    }

    console.log("[RecipesStore] Configuration du realtime...");

    if (!globalState.isAuthenticated) {
      console.log("[RecipesStore] Mode visiteur : pas de realtime");
      return;
    }

    try {
      this.#collection.subscribe();
    } catch (err) {
      console.warn("[RecipesStore] Erreur activation realtime:", err);
    }
  }

  async initialize(): Promise<void> {
    if (this.#isInitialized) {
      console.log("[RecipesStore] Déjà initialisé");
      return;
    }

    if (this.#initPromise) {
      console.log("[RecipesStore] Initialisation déjà en cours, attente...");
      return this.#initPromise;
    }

    console.log("[RecipesStore] Initialisation...");
    this.#loading = true;
    this.#error = null;

    this.#initPromise = (async () => {
      try {
        await this.loadCache();
        await this.syncInitial();
        await this.setupRealtime();

        if (this.#recipesIndex.size === 0) {
          const message = "Aucune recette disponible après initialisation";
          this.#error = message;
          console.warn("[RecipesStore]", message);
        }

        console.log(
          `[RecipesStore] Initialisation complétée: ${this.#recipesIndex.size} recettes`,
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Erreur lors de l'initialisation";
        this.#error = message;
        console.error("[RecipesStore] ECHEC Initialisation:", message, err);
        throw err;
      } finally {
        this.#loading = false;
        this.#initPromise = null;
      }
    })();

    return this.#initPromise;
  }

  // =============================================================================
  // FORCE RELOAD / HARD RESET
  // =============================================================================

  async forceReloadAllRecipes(): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      console.log("[RecipesStore] Rechargement forcé des recettes...");

      await this.#collection.clearLocal();
      await this.#collection.initialFetch();

      const addedCount = this.#recipesIndex.size;

      console.log(`[RecipesStore] ${addedCount} recettes rechargées`);
      console.log("[RecipesStore] Rechargement forcé terminé");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur lors du rechargement";
      this.#error = message;
      console.error("[RecipesStore] Erreur rechargement forcé:", err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async hardReset(): Promise<void> {
    if (!globalState.userId) {
      throw new Error("Utilisateur non connecté");
    }

    console.log("[RecipesStore] HARD RESET - Vidage complet...");
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.clearLocal();
      await this.#collection.initialFetch();

      const addedCount = this.#recipesIndex.size;

      console.log(`[RecipesStore] ${addedCount} recettes rechargées`);
      console.log("[RecipesStore] HARD RESET terminé");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur lors du hard reset";
      this.#error = message;
      console.error("[RecipesStore] Erreur hard reset:", err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  // =============================================================================
  // PUBLIC API - INDEX READS
  // =============================================================================

  getRecipeIndexByUuid(id: string): RecipeIndexEntry | null {
    return this.#recipesIndex.get(id) || null;
  }

  searchRecipes(query: string): RecipeIndexEntry[] {
    if (!query.trim()) {
      return this.recipesIndex;
    }

    const results = fuzzysort.go(query.trim(), this.recipesIndex, {
      key: "title",
      threshold: 0.3,
      limit: 0, // recherche exhaustive : pas de plafond de résultats
    });

    return results.map((r) => r.obj);
  }

  get availableTypes(): string[] {
    const types = new Set<string>();
    this.recipesIndex.forEach((recipe) => {
      if (recipe.typeR) types.add(recipe.typeR);
    });
    return Array.from(types).sort();
  }

  /**
   * Timestamp de dernière mise à jour d'une recette (lecture réactive de
   * l'index SvelteMap). Lu depuis un $effect consommateur (ex. ProductsStore
   * recalcule ses besoins quand une recette liée à l'event change), la
   * modification d'un ingrédient fait bouger le `updated` → dérive le guard.
   */
  getRecipeUpdatedAt(uuid: string): string | undefined {
    return this.#recipesIndex.get(uuid)?.updated;
  }

  /**
   * Record brut (JSON natif, sans parsing d'affichage) — lecture locale puis
   * repli serveur. Sert au fork, qui recopie le contenu sans le re-sérialiser.
   * Une row locale `status: "deleted"` (legacy) est ignorée.
   */
  async getRawRecipeByUuid(uuid: string): Promise<Recettes | null> {
    const local = this.#rawRecipes.get(uuid);
    if (local && local.status !== "deleted") return local;
    if (!globalState.userId) return null;
    return await this.#loadDetailFromRemote(uuid);
  }

  /**
   * Fork existant pour le couple (racine, event) — recherche serveur : la
   * proposition d'un fork existant doit voir ce qu'un autre client vient de
   * créer, pas seulement le cache local. La course résiduelle entre la
   * détection et la création est de la même classe que le get-or-create des
   * liens de partage (assumée, ticket 03).
   */
  async findEventFork(
    rootRecipeId: string,
    eventId: string,
  ): Promise<Recettes | null> {
    const result = await this.#collection.list({
      filter: [
        "rootRecipeId = {:rootId} && eventIds ~ {:eventId}",
        { rootId: rootRecipeId, eventId },
      ],
      sort: "created",
      perPage: 10,
    });
    const rows = result.items as unknown as Recettes[];
    return rows.find((row) => row.status !== "deleted") ?? null;
  }

  // =============================================================================
  // PUBLIC API - LAZY LOADING DETAILS
  // =============================================================================

  async getRecipeByUuid(uuid: string): Promise<RecipeForDisplay | null> {
    if (this.#loadingDetails.has(uuid)) {
      console.log(
        `[RecipesStore] Chargement de ${uuid} déjà en cours, attente...`,
      );
      while (this.#loadingDetails.has(uuid)) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const localRecipe = this.#rawRecipes.get(uuid);
      if (localRecipe && localRecipe.status !== "deleted") {
        return this.#recipeToDisplay(localRecipe);
      }
      const remote = await this.#loadDetailFromRemote(uuid);
      if (remote) return this.#recipeToDisplay(remote);
      // Data not found in bridge or remote — fall through to full load path
    }

    this.#loadingDetails.add(uuid);

    try {
      // 1. Bridge (always fresh via liveQuery)
      const localRecipe = this.#rawRecipes.get(uuid);
      if (localRecipe && localRecipe.status !== "deleted") {
        return this.#recipeToDisplay(localRecipe);
      }

      // 2. Remote fallback (recipe exists remotely but not in bridge yet)
      if (globalState.userId) {
        const remote = await this.#loadDetailFromRemote(uuid);
        if (remote) return this.#recipeToDisplay(remote);
      }

      console.warn(`[RecipesStore] ${uuid} non trouvée`);
      return null;
    } catch (err) {
      console.error(`[RecipesStore] Erreur chargement ${uuid}:`, err);
      return null;
    } finally {
      this.#loadingDetails.delete(uuid);
    }
  }

  async getRecipesByUuidsBulk(
    uuids: string[],
  ): Promise<Map<string, RecipeForDisplay>> {
    const startTime = performance.now();
    const uniqueUuids = [...new Set(uuids.filter(Boolean))];
    if (uniqueUuids.length === 0) return new Map();

    console.log(
      `[RecipesStore] Chargement bulk de ${uniqueUuids.length} recettes...`,
    );

    const results = new Map<string, RecipeForDisplay>();
    const missing: string[] = [];

    // 1. Bridge (always fresh)
    for (const uuid of uniqueUuids) {
      const local = this.#rawRecipes.get(uuid);
      if (local && local.status !== "deleted") {
        results.set(uuid, this.#recipeToDisplay(local));
      } else {
        missing.push(uuid);
      }
    }

    if (missing.length === 0) {
      return results;
    }

    // 2. Remote fallback for missing
    console.log(
      `[RecipesStore] Bulk: ${results.size} trouvés, ${missing.length} à fetch`,
    );

    missing.forEach((uuid) => this.#loadingDetails.add(uuid));

    try {
      if (globalState.userId) {
        const fetchPromises = missing.map(
          async (
            uuid,
          ): Promise<{ uuid: string; recipe: RecipeForDisplay } | null> => {
            const recipe = await this.#loadDetailFromRemote(uuid);
            if (recipe) return { uuid, recipe: this.#recipeToDisplay(recipe) };
            return null;
          },
        );

        const fetched = await Promise.all(fetchPromises);

        for (const result of fetched) {
          if (result) {
            results.set(result.uuid, result.recipe);
          }
        }
      }
    } catch (err) {
      console.error("[RecipesStore] Erreur fetch bulk:", err);
    } finally {
      missing.forEach((uuid) => this.#loadingDetails.delete(uuid));
    }

    const elapsed = performance.now() - startTime;
    console.log(
      `[RecipesStore] Bulk terminé: ${results.size}/${uniqueUuids.length} en ${elapsed.toFixed(0)}ms`,
    );

    return results;
  }

  async preloadRecipes(uuids: string[]): Promise<void> {
    console.log(`[RecipesStore] Préchargement de ${uuids.length} recettes...`);
    await Promise.all(uuids.map((uuid) => this.getRecipeByUuid(uuid)));
    console.log("[RecipesStore] Préchargement terminé");
  }

  // =============================================================================
  // VARIANT GROUPS
  // =============================================================================

  async getVariantGroup(
    recipeId: string,
    maxDepth: number = 2,
  ): Promise<{
    root: RecipeIndexEntry | null;
    variants: RecipeIndexEntry[];
    isRoot: boolean;
  }> {
    const initial = this.getRecipeIndexByUuid(recipeId);
    if (!initial) {
      return { root: null, variants: [], isRoot: false };
    }

    const allVariants = new Map<string, RecipeIndexEntry>();
    const visitedRoots = new Set<string>();

    let current = initial;
    while (current.rootRecipeId && !visitedRoots.has(current.rootRecipeId)) {
      visitedRoots.add(current.id);
      const parent = this.getRecipeIndexByUuid(current.rootRecipeId);
      if (!parent) break;
      current = parent;
    }

    const root = current;
    allVariants.set(root.id, root);

    this.#collectVariants(
      root.id,
      allVariants,
      new Set([root.id]),
      0,
      maxDepth,
    );

    return {
      root,
      variants: Array.from(allVariants.values()),
      isRoot: !initial.rootRecipeId || initial.rootRecipeId === initial.id,
    };
  }

  #collectVariants(
    rootId: string,
    collected: Map<string, RecipeIndexEntry>,
    visitedRoots: Set<string>,
    depth: number,
    maxDepth: number,
  ): void {
    if (depth > maxDepth) return;

    for (const [uuid, recipe] of this.#recipesIndex) {
      if (collected.has(uuid)) continue;

      if (recipe.rootRecipeId === rootId) {
        collected.set(uuid, recipe);

        if (
          recipe.rootRecipeId &&
          recipe.rootRecipeId !== rootId &&
          !visitedRoots.has(recipe.rootRecipeId)
        ) {
          visitedRoots.add(recipe.rootRecipeId);
          this.#collectVariants(
            recipe.rootRecipeId,
            collected,
            visitedRoots,
            depth + 1,
            maxDepth,
          );
        }
      }
    }
  }

  findRootRecipe(recipeId: string): string {
    const visited = new Set<string>();
    let currentId = recipeId;

    for (let i = 0; i < 10; i++) {
      const recipe = this.getRecipeIndexByUuid(currentId);
      if (!recipe || !recipe.rootRecipeId) return currentId;

      if (visited.has(currentId)) {
        console.error(
          "[RecipesStore] Cycle détecté dans rootRecipeId, retour à",
          recipeId,
        );
        return recipeId;
      }

      visited.add(currentId);
      currentId = recipe.rootRecipeId;
    }

    return recipeId;
  }

  // =============================================================================
  // PUBLIC API - CRUD
  // =============================================================================

  async createRecipe(
    data: Partial<Recettes>,
    userId: string,
    intent?: IntentKey,
  ): Promise<Recettes> {
    // Le placeholder d'id du formulaire ne doit pas fuiter : la clé
    // d'intention devient l'id client de la recette.
    const { id: _formId, ...dataWithoutId } = data;
    const recipeData = {
      ...dataWithoutId,
      createdBy: userId,
      status: data.status || "private",
    };

    const recipe = await createWithIntent(
      this.#collection,
      recipeData as unknown as Omit<Recettes, "created" | "updated">,
      intent?.key() ?? newPbId(),
      { accept: (record) => record.createdBy === userId },
    );

    console.log(`[RecipesStore] Recipe created: ${recipe.id}`);
    return recipe;
  }

  async updateRecipe(uuid: string, data: Partial<Recettes>): Promise<Recettes> {
    const recipe = await this.#collection.update(
      uuid,
      data as Partial<Recettes>,
    );

    console.log(`[RecipesStore] Recipe updated: ${uuid}`);
    return recipe;
  }

  /**
   * Suppression d'une recette : hard delete (ADR 0006 — le soft-delete par
   * `status: "deleted"` meurt ; le hard delete déclenche le hook tombstone
   * serveur, le canal `deletions` purge les caches des autres clients).
   */
  async deleteRecipe(uuid: string): Promise<void> {
    await this.#collection.remove(uuid);
    console.log(`[RecipesStore] Recipe deleted: ${uuid}`);
  }

  // =============================================================================
  // DETAIL HELPERS
  // =============================================================================

  async #loadDetailFromRemote(uuid: string): Promise<Recettes | null> {
    try {
      const recipe = await this.#collection.view(uuid);
      if (!recipe) return null;

      console.log(
        `[RecipesStore] ${uuid} chargée depuis PocketBase (remote fallback)`,
      );
      return recipe;
    } catch (err) {
      console.log(`[RecipesStore] ${uuid} non trouvée dans PocketBase`);
      return null;
    }
  }

  #recipeToDisplay(recipe: Recettes): RecipeForDisplay {
    const ingredients = parseIngredients(recipe.ingredients || []);

    return {
      ...recipe,
      ingredients,
      astuces: parseAstuces(recipe.astuces),
      prepAlt: recipe.prepAlt || null,
      categories: recipe.categories,
      regime: recipe.regime,
      saison: recipe.saison,
      teams: recipe.teams,
      permissionWrite: recipe.permissionWrite,
    };
  }

  // =============================================================================
  // RESET / DESTROY
  // =============================================================================

  /**
   * Reset in-memory state without touching Dexie or the bridge liveQuery.
   * The bridge stays alive and will detect subsequent Dexie writes.
   * Call `loadCache()` after this to re-populate from the bridge.
   */
  reset(): void {
    this.#collection.unsubscribeAll();
    this.#rawRecipes.clear();
    this.#loadingDetails.clear();
    this.#initPromise = null;
    // Un `syncReady` en attente doit être résolu : le remplacer par
    // Promise.resolve() laisserait son consommateur suspendu à jamais.
    this.#syncResolve?.();
    this.#syncPromise = Promise.resolve();
    this.#syncResolve = null;
    this.#loading = false;
    this.#error = null;
    this.#isInitialized = false;
    this.#syncFailed = null;
    console.log("[RecipesStore] Reset terminé");
  }

  /**
   * Soft reset : reset() + clear des tables Dexie du store (db.recipes).
   * Le bridge liveQuery reste actif — les données se repeuplent quand Dexie
   * est re-rempli (delta sync ou seed de test).
   */
  async softReset(): Promise<void> {
    this.reset();
    await this.#collection.clearLocal();
  }

  /**
   * Full teardown : softReset + kill du bridge liveQuery (irréversible).
   * Le store ne peut plus se repeupler sans réinitialisation complète.
   */
  async destroy(): Promise<void> {
    await this.softReset();
    this.#bridge.subscription.unsubscribe();
    console.log("[RecipesStore] Ressources nettoyées");
  }
}

export const recipesStore = new RecipesStore();
