import type { Teamdocs } from "$lib/types/pb";
import { SvelteMap } from "svelte/reactivity";
import { globalState } from "./GlobalState.svelte";
import {
  createSyncCollection,
  bridgeToMap,
  db,
  pb,
  passVerdict,
  syncRegistry,
  type BridgeResult,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  type IntentKey,
} from "$lib/db-sync/intent-key";

/** Vue vide partagée tant que `loadCache()` n'a pas armé l'observation Dexie. */
const EMPTY_TEAMDOCS = new SvelteMap<string, Teamdocs>();

export class TeamdocsStore {
  #collection = createSyncCollection<Teamdocs>(pb, db.teamdocs, "teamdocs", {
    requiresIdentity: true,
    sessionCursor: true,
    // Verdict attaché à l'issue de la passe : aucun succès ni échec écrit
    // quand la passe est abandonnée ou hors périmètre.
    onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
  });

  /** Vue brute observée — armée par `loadCache()`, jamais au constructeur. */
  #bridge: BridgeResult<Teamdocs> | null = $state.raw(null);
  #documents = $derived(this.#bridge?.map ?? EMPTY_TEAMDOCS);

  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);
  #initPromise: Promise<void> | null = null;

  constructor() {
    // Déclaration SyncManager (ADR 0005) : wrapping des méthodes existantes,
    // idempotent par id.
    const store = this;
    syncRegistry.register({
      id: "teamdocs",
      scope: "auth-scoped",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.purgeLocal(),
      resetCursorAndSync: () => store.resetCursorAndSync(),
    });
  }

  /** L'issue porte le verdict de sa passe, pas de l'identité qui l'observe. */
  #recordPassOutcome(outcome: PassOutcome): void {
    const verdict = passVerdict(outcome);
    if (verdict === "success") {
      this.#error = null;
      this.#syncFailed = false;
    } else if (verdict === "failure") {
      this.#syncFailed = true;
    }
  }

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
  get isRealtimeActive() {
    return this.#collection.isRegistered();
  }
  get count() {
    return this.#documents.size;
  }

  #documentsList = $derived(Array.from(this.#documents.values()));
  get documents() {
    return this.#documentsList;
  }

  // =============================================================================
  // FILTRAGE
  // =============================================================================

  getTeamDocuments(teamId: string): Teamdocs[] {
    return this.#documentsList.filter((doc) => doc.teamId === teamId);
  }

  getTeamTags(teamId: string): string[] {
    const tags = new Set<string>();
    for (const doc of this.#documentsList) {
      if (doc.teamId === teamId && doc.tags) {
        for (const tag of doc.tags) tags.add(tag);
      }
    }
    return Array.from(tags).sort();
  }

  getEventDocuments(eventId: string): Teamdocs[] {
    return this.#documentsList.filter((doc) => doc.eventId === eventId);
  }

  /**
   * Récupère les documents d'un événement filtrés par tag
   */
  getEventDocumentsByTag(eventId: string, tag: string): Teamdocs[] {
    return this.#documentsList.filter(
      (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
    );
  }

  // =============================================================================
  // INITIALISATION (3 PHASES)
  // =============================================================================

  async loadCache(): Promise<void> {
    // Le pont Dexie est armé ici, après la purge d'identité du boot et avant
    // tout réseau : `isInitialized` signifie « pont armé » (comme
    // EventsStore/TeamsStore), pas « chargement réseau terminé ». Posé
    // SYNCHRONE pour qu'un montage concurrent (DocQuickAccess, pages
    // documents) ne relance pas `initialize()` pendant que le boot charge le
    // cache.
    this.#observeCache();
    this.#isInitialized = true;
    this.#error = null;
    // Déclaration de session depuis le chemin de données (boot/login).
    await this.setupRealtime().catch((err) =>
      console.error("[TeamdocsStore] Déclaration realtime échouée:", err),
    );
    if (!globalState.userId) {
      console.log("[TeamdocsStore] Pas de userId, cache vide");
      return;
    }

    console.log("[TeamdocsStore] Cache chargé (Dexie)");
  }

  /**
   * Arme l'observation Dexie (liveQuery → SvelteMap). Idempotent ; `destroy()`
   * la rend de nouveau armable. Jamais au constructeur : le pont vivrait
   * avant la purge d'identité du boot (ADR 0009 — observation Dexie avant le réseau).
   */
  #observeCache(): void {
    if (this.#bridge) return;
    this.#bridge = bridgeToMap<Teamdocs>(() => db.teamdocs.toArray());
  }

  /**
   * Phase 2 : sync de session (ADR 0001 « curseurs de session ») — le fetch
   * repart de l'époque (curseur ignoré par la collection en session) : tout
   * ce qui a été manqué pendant l'absence (mutations ET élargissements de
   * grant) est rattrapé ici, une fois par session. Toggle `this.#loading`
   * autour de la revalidation.
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.syncRevalidate(true));
  }

  /**
   * Revalidation silencieuse (delta sync, sans toggle loading — pas de flash
   * UI skeleton). Les appels concurrents sont sérialisés par la file du
   * moteur (collection + périmètre) : chacun exécute son fetch, dans l'ordre.
   * Rethrow pour laisser l'appelant (orchestrateur de resync) décider du
   * signalement.
   * Un changement d'identité en vol abandonne la passe dans la barrière de la
   * lib : ni données ni verdict ne sont écrits pour l'identité entrante.
   * `forceFull` asserte un début de session : full inconditionnel (le filet
   * TTL des sessions longévives vit dans la collection).
   */
  async syncRevalidate(forceFull = false): Promise<void> {
    return this.#runRevalidation(forceFull);
  }

  /**
   * Action « Réessayer » d'une page dont les documents n'ont jamais pu être
   * lus : relance la passe initiale et absorbe le rejet. Le verdict
   * `syncFailed` et la console portent l'échec, pas le bouton.
   */
  async retry(): Promise<void> {
    try {
      await this.syncInitial();
    } catch {
      // L'état et le log de la passe documentent l'échec.
    }
  }

  async #runRevalidation(forceFull: boolean): Promise<void> {
    // Hors périmètre : passe `skipped`, sans erreur ni verdict.
    if (!globalState.userId) return;

    this.#error = null;

    try {
      await this.#collection.revalidate(undefined, forceFull);
    } catch (err) {
      // L'issue `failed` porte le verdict de la passe ; ce catch ne pose rien
      // au nom de l'identité courante.
      console.error("[TeamdocsStore] SyncRevalidate error:", err);
      throw err;
    }
  }

  /**
   * Invalide le curseur delta des teamdocs puis resynchronise, SANS vider la
   * table locale (pas de fenêtre d'état vide). À appeler quand le périmètre
   * autorisé s'élargit — join d'event par share link : les teamdocs existants
   * de l'event portent un `updated` antérieur au curseur, qu'aucun delta ne
   * ramènerait.
   */
  async resetCursorAndSync(): Promise<void> {
    await this.#collection.resetCursor();
    await this.syncRevalidate();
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
    if (!globalState.isAuthenticated) {
      return;
    }

    if (this.#collection.isRegistered()) {
      console.log("[TeamdocsStore] Realtime déjà configuré");
      return;
    }

    try {
      this.#collection.subscribe();
      console.log("[TeamdocsStore] Realtime configuré");
    } catch (err) {
      // Un échec realtime n'est pas un état de page : StatusBar / bannière.
      console.error("[TeamdocsStore] SetupRealtime error:", err);
      throw err;
    }
  }

  async initialize(): Promise<void> {
    // L'init en vol prime sur le drapeau (posé dès `loadCache`) : un appel
    // concurrent attend la promesse en cours au lieu de sortir immédiatement.
    if (this.#initPromise) {
      console.log("[TeamdocsStore] Initialisation déjà en cours, attente...");
      return this.#initPromise;
    }

    if (this.#isInitialized) {
      console.log("[TeamdocsStore] Déjà initialisé");
      return;
    }

    console.log("[TeamdocsStore] Initialisation complète...");
    this.#initPromise = (async () => {
      try {
        await this.loadCache();
        await this.syncInitial();
        await this.setupRealtime();

        this.#isInitialized = true;
        console.log(
          `[TeamdocsStore] Initialisation complétée: ${this.#documents.size} documents`,
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Erreur lors de l'initialisation";
        this.#error = message;
        console.error("[TeamdocsStore]", message, err);
        throw err;
      } finally {
        this.#initPromise = null;
      }
    })();

    return this.#initPromise;
  }

  // =============================================================================
  // CRUD
  // =============================================================================

  async createDocument(
    data: Partial<Teamdocs>,
    teamId: string,
    intent?: IntentKey,
  ): Promise<Teamdocs> {
    if (!globalState.userId || !globalState.userName) {
      throw new Error("Utilisateur non connecté");
    }

    const doc = await createWithIntent(
      this.#collection,
      {
        ...data,
        teamId,
      } as Omit<Teamdocs, "id" | "created" | "updated">,
      intent?.key() ?? newPbId(),
      { accept: (record) => record.teamId === teamId },
    );

    console.log(`[TeamdocsStore] Document créé : ${doc.id}`);
    return doc;
  }

  async createEventDocument(
    data: Partial<Teamdocs>,
    eventId: string,
    intent?: IntentKey,
  ): Promise<Teamdocs> {
    if (!globalState.userId) {
      throw new Error("Utilisateur non connecté");
    }

    const doc = await createWithIntent(
      this.#collection,
      {
        ...data,
        eventId,
        status: "doc",
      } as Omit<Teamdocs, "id" | "created" | "updated">,
      intent?.key() ?? newPbId(),
      { accept: (record) => record.eventId === eventId },
    );

    console.log(`[TeamdocsStore] Document événement créé : ${doc.id}`);
    return doc;
  }

  async updateDocument(id: string, data: Partial<Teamdocs>): Promise<Teamdocs> {
    const doc = await this.#collection.update(id, data);

    console.log(`[TeamdocsStore] Document mis à jour : ${id}`);
    return doc;
  }

  async deleteDocument(id: string): Promise<void> {
    await this.#collection.remove(id);

    console.log(`[TeamdocsStore] Document supprimé : ${id}`);
  }

  getDocumentById(id: string): Teamdocs | undefined {
    return this.#documents.get(id);
  }

  // =============================================================================
  // CLEANUP
  // =============================================================================

  /**
   * Reset non destructif (tests / resync locale) : purge l'état en mémoire et
   * les tables Dexie SANS désabonner le bridge liveQuery — une fois
   * désabonné (destroy), le singleton ne peut plus être repeuplé. Le store
   * reste utilisable immédiatement après.
   */
  async softReset(): Promise<void> {
    this.#loading = false;
    this.#error = null;
    this.#isInitialized = false;
    this.#syncFailed = null;
    this.#initPromise = null;
    await this.#collection.clearLocal();
  }

  /**
   * Purge d'identité (ADR 0007) : désabonne AVANT de vider, puis vide table
   * et curseurs. Le bridge liveQuery reste branché — re-scope d'identité ; le
   * prochain `setupRealtime` ré-arme la souscription.
   */
  async purgeLocal(): Promise<void> {
    this.#loading = false;
    this.#error = null;
    this.#isInitialized = false;
    this.#syncFailed = null;
    this.#initPromise = null;
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
  }

  async destroy(): Promise<void> {
    // Unsubscribe bridge en premier pour arrêter le liveQuery Dexie
    this.#bridge?.subscription.unsubscribe();
    this.#bridge = null;
    await this.#collection.unsubscribeAll();
    // Nettoyer IndexedDB pour éviter les fuites de données entre utilisateurs
    await this.#collection.clearLocal();
    this.#isInitialized = false;
    this.#loading = false;
    this.#error = null;
    this.#syncFailed = null;
    this.#initPromise = null;
    console.log("[TeamdocsStore] Store détruit");
  }

  async hardReset(): Promise<void> {
    await this.destroy();
    console.log("[TeamdocsStore] Hard reset effectué");
  }
}

export const teamdocsStore = new TeamdocsStore();
