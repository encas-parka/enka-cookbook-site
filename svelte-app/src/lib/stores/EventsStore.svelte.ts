/**
 * EventsStore - Store de gestion des événements avec Svelte 5 + pb-sync
 *
 * Architecture:
 * - pb-sync: Dexie (db.events) + delta sync + SSE realtime + optimistic writes
 * - bridgeToMap: liveQuery → SvelteMap<Main> (raw PB data)
 * - $derived: EnrichedEvent with parsed meals/contributors
 * - Business logic: CRUD, invitations, meals, poster configs
 *
 * Flux de données:
 * Lecture :  Dexie → liveQuery → SvelteMap<Main> → $derived → EnrichedEvent → UI
 * Écriture : UI → Store → #collection.update() → Dexie (optimiste) → PocketBase → confirmé
 * Realtime : PB SSE → pb-sync → Dexie.put() → liveQuery → SvelteMap → $derived → UI
 *
 * @usage
 * await eventsStore.initialize();
 * const event = eventsStore.getEventById('event-id');
 * const myEvents = eventsStore.events;
 */

import type { Main, MainStatus } from "$lib/types/pb";
import type {
  CreateEventData,
  UpdateEventData,
  EnrichedEvent,
  EventMeal,
  EventMealRecipe,
  MealIngredientAdjustment,
  EventContributor,
  EventStatus,
} from "$lib/types/events.d";
import type { RecettesTypeR } from "$lib/types/recipes.types";
import { nanoid } from "nanoid";
import { SvelteMap } from "svelte/reactivity";
import { lookupUsersByEmails, resolveUserNames } from "$lib/services/pb-users";
import { getOrCreateShareLink } from "$lib/services/pb-invitations";
import {
  locksService,
  ResourceLockedError,
  type Lock,
} from "$lib/services/pb-locks";
import { toastService } from "$lib/services/toast.service.svelte";
import {
  parseEventMeals,
  parseEventContributors,
  getEventDates,
} from "$lib/utils/events.utils";
import { onceInFlight } from "$lib/utils/in-flight";
import {
  createSyncCollection,
  bridgeToMap,
  db,
  mergeByKey,
  mirrorGuarded,
  pb,
  pbDate,
  passVerdict,
  syncRegistry,
  type BridgeResult,
  type PassOutcome,
  type PbFetchOptions,
  type PbUpdateOptions,
} from "$lib/db-sync/pb-sync";
import { createWithIntent, newPbId } from "$lib/db-sync/intent-key";
import { EVENTS_EPOCH_FLOOR_DAYS } from "$lib/constants/sync";
import { statusOf } from "$lib/utils/sync-error-messages";

// =============================================================================
// STORE CLASS
// =============================================================================

/** Vue vide partagée tant que `loadCache()` n'a pas armé l'observation Dexie. */
const EMPTY_EVENTS = new SvelteMap<string, Main>();

/**
 * Contexte d'identité reçu de la façade. Les équipes sont une lecture vivante :
 * le thunk est évalué dans le `$derived` du store, jamais copié à la publication
 * (le cache d'équipes se remplit après elle).
 */
type IdentitySnapshot = {
  userId: string;
  userEmail: string | null;
  userName: string;
  getUserTeams: () => readonly string[];
};

/**
 * Issue de la matérialisation ciblée d'un événement (`ensureEvent`).
 *
 * - `ready` : l'événement est disponible dans le store (cache ou lecture) ;
 * - `denied` : le serveur a tranché (403/404 — accès perdu ou record absent,
 *   indistinguables par la leak-protection de PocketBase) ;
 * - `unavailable` : attente non concluante (transport, 5xx, timeout, mandat
 *   d'identité changé) — la sync de session peut encore rattraper.
 */
export type EnsureEventOutcome =
  | { status: "ready"; event: EnrichedEvent }
  | { status: "denied" }
  | { status: "unavailable" };

export class EventsStore {
  // pb-sync collection for events (PocketBase 'events' table)
  #collection = createSyncCollection<Main>(pb, db.events, "events", {
    requiresIdentity: true,
    sessionCursor: true,
    // Le verdict est attribué à la passe qui l'a produite, pas à l'identité
    // courante : seuls `complete` et `failed` écrivent ; `abandoned` et
    // `skipped` ne livrent ni succès ni échec.
    onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    // Merge write-side du registre RSVP : au push, le payload est unionné par
    // id avec le record serveur relu à cet instant — une entrée arrivée du
    // serveur entre-temps n'est pas écrasée par un cache local périmé.
    // Conflit même id = local fait foi (« mon entrée RSVP fait foi ») ; les
    // écritures destructrices (removeContributor) passent `merge: false`.
    mergeStrategies: { contributors: mergeByKey<EventContributor>("id") },
  });

  /** Vue brute observée — armée par `loadCache()`, jamais au constructeur. */
  #bridge: BridgeResult<Main> | null = $state.raw(null);
  #rawEvents = $derived(this.#bridge?.map ?? EMPTY_EVENTS);

  // UI state
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);

  // Contexte utilisateur reçu de la façade : le store ne lit pas l'identité
  // à la source et ne la déduit pas d'un autre store. Seul le thunk d'équipes
  // est évalué ici, dans un dérivé qui suit le chargement du cache d'équipes.
  #identity: IdentitySnapshot | null = $state.raw(null);
  #userId = $derived(this.#identity?.userId ?? null);
  #userTeams = $derived(
    this.#identity ? [...this.#identity.getUserTeams()] : [],
  );

  // Dedup init
  #initPromise: Promise<void> | null = null;

  // Dedup des matérialisations ciblées : un guard et une page qui demandent
  // le même event en même temps partagent un seul fetch.
  #ensurePromises = new Map<string, Promise<EnsureEventOutcome>>();

  /**
   * Dernière issue de la matérialisation ciblée par id — lue par les vues
   * pour distinguer une donnée en cours de propagation d'un échec constaté.
   */
  #ensureOutcomes = new SvelteMap<string, EnsureEventOutcome>();

  /**
   * Clés de soumission dont le lot de notifications est parti — une même clé
   * n'envoie qu'une fois, y compris quand `createWithIntent` réconcilie.
   */
  #notifiedSubmissions = new Set<string>();

  constructor() {
    // Déclaration SyncManager (ADR 0005) : wrapping des méthodes existantes,
    // idempotent par id. Le registre coexiste avec les listes d'orchestration
    // qui continuent de piloter jusqu'à la bascule.
    const store = this;
    syncRegistry.register({
      id: "events",
      scope: "auth-scoped",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.purgeLocal(),
      resetCursorAndSync: () => store.resetCursorAndSync(),
    });
  }

  /**
   * Reçoit le contexte d'identité complet (équipes comprises, pour les
   * `contributors`). La garde porte sur les valeurs immuables de l'identité :
   * le thunk est une fonction neuve à chaque poussée, mais les équipes sont
   * lues en direct par le dérivé — une même identité repoussée ne réveille
   * donc aucun état.
   */
  setIdentity(snapshot: IdentitySnapshot | null): void {
    const current = this.#identity;
    if (
      current === snapshot ||
      (current &&
        snapshot &&
        current.userId === snapshot.userId &&
        current.userEmail === snapshot.userEmail &&
        current.userName === snapshot.userName)
    ) {
      return;
    }
    this.#identity = snapshot;
    // Les issues d'attente appartiennent à l'identité précédente.
    this.#ensureOutcomes.clear();
  }

  /**
   * Verdict de la passe qui a émis l'issue. Une transition d'identité abandonne
   * la passe en vol dans la lib : aucun verdict n'est écrit ici pour
   * l'identité entrante, et aucun échec n'est attribué à tort à la courante.
   */
  #recordPassOutcome(outcome: PassOutcome): void {
    const verdict = passVerdict(outcome);
    if (verdict === "success") {
      this.#error = null;
      this.#syncFailed = false;
    } else if (verdict === "failure") {
      this.#syncFailed = true;
    }
    // Aucun verdict pour un abandon ou un skip : aucun curseur avancé.
  }

  // =============================================================================
  // DERIVED: Enriched events from raw Main data
  // =============================================================================

  /**
   * Transforme un événement brut (Main) en événement enrichi (EnrichedEvent).
   * Les champs meals/contributors sont parsés en objets typés.
   * Compatible Appwrite (JSON strings) et PocketBase (objets natifs).
   */
  #enrichEvent(main: Main): EnrichedEvent {
    return {
      ...main,
      status: (main.status as EventStatus) ?? "proposition",
      teams: main.teams || undefined,
      meals: parseEventMeals(main.meals),
      contributors: parseEventContributors(main.contributors),
    };
  }

  /**
   * Map enrichie — dérivée automatiquement depuis les données brutes Dexie.
   * Re-dérivée à chaque changement dans #rawEvents (bridge liveQuery).
   * Les champs JSON stringifiés sont parsés à la volée.
   */
  #enrichedMap = $derived.by(() => {
    const map = new Map<string, EnrichedEvent>();
    // .size assure le suivi réactif de la SvelteMap
    const _s = this.#rawEvents.size;
    for (const [id, main] of this.#rawEvents) {
      map.set(id, this.#enrichEvent(main));
    }
    return map;
  });

  // =============================================================================
  // DERIVED: Current & past events
  // =============================================================================

  /**
   * Événements en cours (dateEnd >= aujourd'hui), triés par dateStart croissant
   */
  #currentEvents = $derived.by(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return Array.from(this.#enrichedMap.values())
      .filter((event) => {
        if (!event.dateStart || !event.dateEnd) return false;
        return new Date(event.dateEnd) >= today;
      })
      .sort((a, b) => {
        return (
          new Date(a.dateStart!).getTime() - new Date(b.dateStart!).getTime()
        );
      });
  });

  /**
   * Événements passés (dateEnd < maintenant), triés par dateStart décroissant
   */
  #pastEvents = $derived.by(() => {
    const now = new Date();

    return Array.from(this.#enrichedMap.values())
      .filter((event) => {
        if (!event.dateStart || !event.dateEnd) return false;
        return new Date(event.dateEnd) < now;
      })
      .sort((a, b) => {
        return (
          new Date(b.dateStart!).getTime() - new Date(a.dateStart!).getTime()
        );
      });
  });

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

  /**
   * Liste réactive de tous les événements accessibles
   */
  get events() {
    return Array.from(this.#enrichedMap.values());
  }

  get count() {
    return this.#enrichedMap.size;
  }

  get currentEvents() {
    return this.#currentEvents;
  }

  get pastEvents() {
    return this.#pastEvents;
  }

  get pastEventsCount() {
    return this.#pastEvents.length;
  }

  /**
   * Événements à venir où l'utilisateur est participant accepté
   * Exclut les événements annulés et archivés
   */
  getUpcomingEventsForUser(): EnrichedEvent[] {
    const events = this.#currentEvents;
    if (!this.#userId) return [];

    return events.filter((event) => {
      if (event.status === "canceled" || event.status === "archive")
        return false;

      // Créateur → inclus
      if (event.createdBy === this.#userId) return true;

      // Contributeur accepté → inclus
      if (
        event.contributors?.some(
          (c) => c.id === this.#userId && c.status === "accepted",
        )
      )
        return true;

      // Membre d'une équipe de l'événement → inclus
      // (la relation teams porte des ids PocketBase)
      if (event.teams?.some((teamId) => this.#userTeams.includes(teamId)))
        return true;

      return false;
    });
  }

  // =============================================================================
  // 3-PHASE INIT
  // =============================================================================

  /**
   * Phase 1 : Charger depuis le cache Dexie. L'observation est armée ici,
   * après la purge d'identité et avant tout réseau (ADR 0009 — observation Dexie avant le réseau).
   */
  async loadCache(): Promise<void> {
    this.#observeCache();
    // Déclaration de session : le cache local est le point où une portée
    // s'ouvre (boot, login, retour de page), hors ligne compris. Idempotent —
    // un scope déjà déclaré n'est pas empilé. Best-effort : un échec de
    // déclaration ne condamne pas le chargement du cache.
    if (this.#identity) {
      await this.setupRealtime().catch((err) =>
        console.error("[EventsStore] Déclaration realtime échouée:", err),
      );
    }
    if (this.#isInitialized) {
      console.log("[EventsStore] Cache déjà chargé");
      return;
    }

    console.log("[EventsStore] Chargement du cache...");
    this.#loading = true;
    this.#error = null;

    // Un visiteur n'ouvre pas de portée privée : l'orchestrateur filtre les
    // participants `auth-scoped` en amont. Aucun throw, aucun verdict — la
    // passe hors périmètre est `skipped` sans erreur, et le pont Dexie reste
    // armé pour la suite de la session.
    this.#isInitialized = true;
    console.log(
      `[EventsStore] Cache chargé: ${this.#rawEvents.size} événements`,
    );
    this.#loading = false;
  }

  /**
   * Arme l'observation Dexie (liveQuery → SvelteMap). Idempotent ; `destroy()`
   * la rend de nouveau armable. Jamais au constructeur : le pont vivrait
   * avant la purge d'identité du boot (ADR 0009 — observation Dexie avant le réseau).
   */
  #observeCache(): void {
    if (this.#bridge) return;
    this.#bridge = bridgeToMap<Main>(() => db.events.toArray());
  }

  /**
   * Phase 2 : sync de session (ADR 0001 « curseurs de session ») — le fetch
   * repart de l'époque (curseur ignoré par la collection en session) : tout
   * ce qui a été manqué pendant l'absence (mutations ET élargissements de
   * grant : join d'équipe hors ligne, invitation) est rattrapé ici, une fois
   * par session. Toggle `this.#loading` autour de la revalidation.
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.syncRevalidate(true));
  }

  /**
   * Revalidation silencieuse (delta sync, sans toggle loading — pas de flash
   * UI skeleton). Les appels concurrents sont sérialisés par la file du
   * moteur (collection + périmètre) : chacun exécute son fetch, dans l'ordre,
   * et l'appelant attend la fin réelle. Rethrow explicite pour laisser
   * l'appelant (orchestrateur de resync) décider du signalement.
   * Un changement d'identité en vol est abandonné par la barrière de la lib :
   * la passe ne livre ni données ni verdict à l'identité entrante.
   * `forceFull` asserte un début de session : full inconditionnel (le filet
   * TTL des sessions longévives vit dans la collection). Un full qui survient
   * pendant un delta part après lui : il ne joint pas le fetch en vol, il le
   * suit.
   */
  async syncRevalidate(forceFull = false): Promise<void> {
    return this.#runRevalidation(forceFull);
  }

  /**
   * Action « Réessayer » d'une page dont les événements n'ont jamais pu être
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
    // Hors périmètre (visiteur) : passe `skipped`, sans erreur ni verdict.
    if (!this.#userId) return;

    // Une passe de synchronisation n'est pas un état de page : elle efface
    // l'erreur au départ et ne la réécrit jamais en échec (le canal est la
    // StatusBar / la bannière, ADR 0009 — canal par information). Le verdict
    // `syncFailed` est posé par l'observateur sur l'issue de CETTE passe.
    this.#error = null;
    console.log("[EventsStore] Synchronisation depuis PocketBase...");

    try {
      await this.#collection.revalidate(this.#sessionFetchOptions(), forceFull);
    } catch (err) {
      // Aucun verdict ici : l'issue `failed` est déjà attribuée à la passe par
      // l'observateur, pas à l'identité qui lit ce catch.
      console.error("[EventsStore] Synchronisation échouée:", err);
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

  /**
   * Bornes du fetch complet de session : les events terminés depuis plus de
   * EVENTS_EPOCH_FLOOR_DAYS ne sont pas re-populés (l'historique s'accumule,
   * le présent compte). Les mutations des events hors fenêtre restent
   * rattrapées par le delta — l'epochFilter ne s'applique qu'au fetch
   * complet. `dateEnd = ''` inclut les events sans date (champ non requis au
   * schéma) : une borne ne doit jamais rendre un record invisible.
   *
   * `reconcileFilter` porte la MÊME valeur de borne : sans lui, une passe de
   * réconciliation bornée purgerait les events locaux hors fenêtre, absents
   * de la réponse par construction (ADR 0008 — périmètre de purge).
   */
  #sessionFetchOptions(): PbFetchOptions<Main> {
    const floor = pbDate(
      new Date(Date.now() - EVENTS_EPOCH_FLOOR_DAYS * 24 * 60 * 60 * 1000),
    );
    return {
      epochFilter: ["dateEnd >= {:floor} || dateEnd = ''", { floor }],
      reconcileFilter: (row) => !row.dateEnd || row.dateEnd >= floor,
    };
  }

  /**
   * Force un re-sync complet depuis PocketBase (safe, n'exception pas).
   * Utilise par GlobalState quand un message realtime custom est recu
   * (ex: ajout a une team → nouveaux evenements visibles).
   */
  async forceRefresh(): Promise<void> {
    try {
      await this.syncRevalidate();
    } catch (err) {
      console.error("[EventsStore] forceRefresh() failed:", err);
    }
  }

  /**
   * Invalide le curseur delta des events puis resynchronise, SANS vider la
   * table locale (pas de fenêtre d'état vide). À appeler quand le périmètre
   * autorisé CHANGE sans toucher aux records (join/left d'équipe :
   * `teams.members`) : leur `updated` antérieur au curseur est invisible au
   * delta comme au SSE. Le fetch exhaustif qui suit déclenche le filet
   * `reconcile()` de la lib : élargissement → rattrapage des records
   * nouvellement autorisés ; rétrécissement (team_left) → purge des rows
   * hors nouveau périmètre.
   */
  async resetCursorAndSync(): Promise<void> {
    await this.#collection.resetCursor();
    await this.syncRevalidate();
  }

  /**
   * Phase 3 : Activer le realtime PocketBase via pb-sync (SSE).
   * Idempotence structurelle (ADR 0007) : l'état « enregistrée » de la
   * collection est la seule vérité — plus de booléen local à désynchroniser.
   */
  async setupRealtime(): Promise<void> {
    if (this.#collection.isRegistered()) {
      console.log("[EventsStore] Realtime déjà configuré");
      return;
    }

    console.log("[EventsStore] Configuration du realtime...");
    this.#collection.subscribe();
  }

  /**
   * Initialise le store (combine les 3 phases)
   */
  async initialize(): Promise<void> {
    if (this.#isInitialized) {
      console.log("[EventsStore] Déjà initialisé");
      return;
    }

    if (this.#initPromise) {
      console.log("[EventsStore] Initialisation déjà en cours, attente...");
      return this.#initPromise;
    }

    console.log("[EventsStore] Initialisation complète...");
    this.#loading = true;
    this.#error = null;

    this.#initPromise = (async () => {
      try {
        await this.loadCache();
        await this.syncInitial();
        await this.setupRealtime();

        console.log(
          `[EventsStore] Initialisation complétée: ${this.#rawEvents.size} événements`,
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Erreur lors de l'initialisation";
        this.#error = message;
        console.error("[EventsStore]", message, err);
        throw err;
      } finally {
        this.#loading = false;
        this.#initPromise = null;
      }
    })();

    return this.#initPromise;
  }

  // =============================================================================
  // PUBLIC API - LECTURE
  // =============================================================================

  /**
   * Récupère un événement par ID
   */
  getEventById(eventId: string): EnrichedEvent | null {
    return this.#enrichedMap.get(eventId) || null;
  }

  /**
   * Dernière issue de la matérialisation ciblée d'un événement, si elle a
   * été demandée. Les vues la lisent pour distinguer une donnée en cours de
   * propagation (`ready` ou pas encore d'issue) d'un échec constaté
   * (`unavailable` → `RetryNotice`, `denied` → retour).
   */
  getEnsureOutcome(eventId: string): EnsureEventOutcome | undefined {
    return this.#ensureOutcomes.get(eventId);
  }

  /**
   * Événement relu depuis Dexie, hors du reflet dérivé `#enrichedMap`.
   *
   * Une écriture attendue a déjà atterri dans Dexie, alors que la projection
   * liveQuery → SvelteMap → `$derived` peut retarder d'un tick. Les
   * enchaînements lecture-après-écriture (idempotence d'un ajout au menu)
   * lisent donc ici, pas `getEventById`.
   */
  async getEventByIdFromDb(eventId: string): Promise<EnrichedEvent | null> {
    const record = await db.events.get(eventId);
    return record ? this.#enrichEvent(record) : null;
  }

  /**
   * Récupère un événement depuis PocketBase (force refresh, sans cache).
   */
  async fetchEvent(eventId: string): Promise<EnrichedEvent | null> {
    try {
      const event = await this.#collection.view(eventId);
      return this.#enrichEvent(event);
    } catch (err) {
      console.error(`[EventsStore] Erreur lors du fetch de ${eventId}:`, err);
      return null;
    }
  }

  /**
   * Garantit la disponibilité d'un événement précis avant le montage de sa
   * page : no-op si le cache local le porte, sinon `view` ciblé puis écriture
   * Dexie (le bridge liveQuery propage vers `#rawEvents`).
   *
   * Ne jette jamais : l'issue est discriminée pour que le guard distingue un
   * refus définitif (`denied` — 403/404, le serveur a tranché) d'une attente
   * non concluante (`unavailable` — transport, 5xx, timeout, mandat d'identité
   * changé). L'attente est bornée par `timeoutMs` ; au-delà la navigation
   * continue et la phase réseau (ou la réactivité de la page) rattrape.
   */
  async ensureEvent(
    eventId: string,
    timeoutMs = 2500,
  ): Promise<EnsureEventOutcome> {
    const cached = this.getEventById(eventId);
    if (cached) {
      return this.#recordEnsureOutcome(eventId, {
        status: "ready",
        event: cached,
      });
    }

    const fetchPromise = onceInFlight(
      this.#ensurePromises,
      eventId,
      async (): Promise<EnsureEventOutcome> => {
        const read = { failed: false, error: undefined as unknown };
        try {
          // Miroir barré : la lecture est capturée avant le réseau et l'écriture
          // locale revérifiée au dernier point par la lib. La source de vérité
          // UI reste le bridge liveQuery, pas le retour de `view`.
          const record = await mirrorGuarded(
            { view: (id) => this.#collection.view(id), table: db.events },
            eventId,
            {
              onReadError: (error) => {
                read.failed = true;
                read.error = error;
              },
            },
          );
          if (record) {
            return this.#recordEnsureOutcome(eventId, {
              status: "ready",
              event: this.#enrichEvent(record),
            });
          }
        } catch (err) {
          console.warn(
            `[EventsStore] ensureEvent(${eventId}) indisponible:`,
            err,
          );
          return this.#recordEnsureOutcome(eventId, { status: "unavailable" });
        }
        if (!read.failed) {
          return this.#recordEnsureOutcome(eventId, { status: "unavailable" });
        }
        console.warn(
          `[EventsStore] ensureEvent(${eventId}) indisponible:`,
          read.error,
        );
        const status = statusOf(read.error);
        return this.#recordEnsureOutcome(
          eventId,
          status === 403 || status === 404
            ? { status: "denied" }
            : { status: "unavailable" },
        );
      },
    );

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fetchPromise,
        new Promise<EnsureEventOutcome>((resolve) => {
          timer = setTimeout(() => {
            // L'attente est bornée pour la navigation, pas l'issue : si la
            // lecture aboutit plus tard (404 compris), la promesse en vol la
            // publie pour la porte d'accès.
            resolve(
              this.#recordEnsureOutcome(eventId, { status: "unavailable" }),
            );
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  #recordEnsureOutcome(
    eventId: string,
    outcome: EnsureEventOutcome,
  ): EnsureEventOutcome {
    this.#ensureOutcomes.set(eventId, outcome);
    return outcome;
  }

  /**
   * Filtre les événements par date
   */
  getEventsByDateRange(startDate: string, endDate: string): EnrichedEvent[] {
    return this.events.filter((event) => {
      return (
        event.dateStart &&
        event.dateEnd &&
        event.dateStart >= startDate &&
        event.dateEnd <= endDate
      );
    });
  }

  /**
   * Point de passage unique du droit d'édition d'un événement : le créateur,
   * ou un participant confirmé (entrée accepted au registre). Une équipe
   * invitée ouvre la visibilité et l'invitation — jamais l'édition.
   */
  canUserEditEvent(eventId: string, userId: string): boolean {
    const event = this.#enrichedMap.get(eventId);
    if (!event || !userId) return false;

    // Créateur
    if (event.createdBy === userId) return true;

    // Participant confirmé
    return (
      event.contributors?.some(
        (c) => c.id === userId && c.status === "accepted",
      ) ?? false
    );
  }

  // =============================================================================
  // SERIALISATION & CRUD
  // =============================================================================

  /**
   * Prépare les données de mise à jour pour PocketBase.
   * PocketBase gère le JSON nativement — pas de stringify nécessaire.
   * meals/contributors sont envoyés en objets natifs ; `events.todos` est
   * gelé et n'apparaît plus dans les payloads.
   */
  #serializeUpdateData(data: UpdateEventData): Record<string, unknown> {
    const serialized: Record<string, unknown> = {};

    if (data.name !== undefined) serialized.name = data.name;
    if (data.dateStart !== undefined) serialized.dateStart = data.dateStart;
    if (data.dateEnd !== undefined) serialized.dateEnd = data.dateEnd;
    if (data.status !== undefined) serialized.status = data.status;
    if (data.teams !== undefined) serialized.teams = data.teams;
    if (data.description !== undefined)
      serialized.description = data.description;
    if (data.minContrib !== undefined) serialized.minContrib = data.minContrib;
    if (data.listedPublicly !== undefined)
      serialized.listedPublicly = data.listedPublicly;
    if (data.publicDescription !== undefined)
      serialized.publicDescription = data.publicDescription;
    if (data.publicDateStart !== undefined)
      serialized.publicDateStart = data.publicDateStart;
    if (data.publicDateEnd !== undefined)
      serialized.publicDateEnd = data.publicDateEnd;
    if (data.publicLocation !== undefined)
      serialized.publicLocation = data.publicLocation;
    if (data.publicTeams !== undefined)
      serialized.publicTeams = data.publicTeams;

    // PocketBase gère le JSON nativement — pas de stringify
    if (data.meals !== undefined) {
      serialized.meals = data.meals;
      // Le JSON `date` reflète toujours les dates uniques des repas
      serialized.date = getEventDates({ meals: data.meals });
    }
    if (data.contributors !== undefined) {
      serialized.contributors = data.contributors;
    }
    if (data.guestUsers !== undefined) {
      serialized.guestUsers = data.guestUsers;
    }

    return serialized;
  }

  /**
   * Met à jour un événement via pb-sync avec écriture optimiste.
   */
  async #updateEventData(
    eventId: string,
    data: UpdateEventData,
    options?: PbUpdateOptions,
  ): Promise<Main> {
    const serialized = this.#serializeUpdateData(data);
    return await this.#collection.update(
      eventId,
      serialized as Partial<Main>,
      options,
    );
  }

  /**
   * Fait naître le lien de partage d'un event — chaque event en porte un dès
   * sa création. Un échec (réseau, règles) n'annule pas la création : la
   * promesse résout `null` et le lien se matérialisera au premier get-or-create
   * (invitation, section lien des éditeurs). Les appelants qui expédient un
   * email enchaînent sur cette promesse.
   */
  #ensureEventShareLink(eventId: string): Promise<{ id: string } | null> {
    const userId = this.#userId;
    if (!userId) return Promise.resolve(null);
    return getOrCreateShareLink(eventId, userId).catch((err) => {
      console.warn(
        `[EventsStore] Lien de partage non créé pour ${eventId}:`,
        err,
      );
      return null;
    });
  }

  /**
   * Expédie une invitation groupée en fire-and-forget. Les destinataires
   * connus partent par userId (le serveur résout l'email,
   * `users.emailVisibility = false` oblige) ; les emails saisis à la main par
   * email. Un échec partiel est remonté en toast, jamais bloquant : l'accès
   * est déjà posé.
   */
  #sendInvitationEmails(
    shareLinkId: string,
    options: { userIds?: string[]; emails?: string[] },
  ): void {
    const userIds = [...new Set(options.userIds ?? [])];
    const emails = [...new Set(options.emails ?? [])];
    const recipients = [
      ...userIds.map((userId) => ({ userId })),
      ...emails.map((email) => ({ email })),
    ];
    if (recipients.length === 0) return;

    pb.send("/api/enka/send-emails", {
      method: "POST",
      body: {
        template: "invitation_to_event",
        recipients: recipients.map((recipient) => ({
          ...recipient,
          shareLinkId,
        })),
      },
    })
      .then((result) => {
        const okCount =
          result.results?.filter((r: { ok: boolean }) => r.ok).length || 0;
        const failCount = recipients.length - okCount;
        if (failCount > 0) {
          console.warn(
            `[EventsStore] Emails envoyés : ${okCount}/${recipients.length} (${failCount} échec(s))`,
          );
          // L'invitation est posée, mais l'utilisateur doit savoir que le
          // mail n'est pas parti (même traitement que TeamsStore).
          toastService.warning(
            `Emails d'invitation : ${okCount}/${recipients.length} envoyé(s)`,
          );
        } else {
          console.log(
            `[EventsStore] Emails envoyés : ${okCount}/${recipients.length}`,
          );
        }
      })
      .catch((err) => {
        // Les invitations sont écrites : le message doit le dire, pas
        // annoncer un enregistrement manqué.
        console.error("[EventsStore] Erreur d'envoi des emails:", err);
        toastService.warning(
          "Invitations enregistrées — l'envoi des emails a échoué",
        );
      });
  }

  /**
   * Crée un nouvel événement avec des teams.
   * Avec PocketBase, la création est directe (pas de CF atomique).
   * Les emails de notification partent après la création, si demandés.
   *
   * Idempotence réseau : `submissionKey` (id PB [a-z0-9]{15}) rend la
   * re-soumission après un échec ambigu (requête partie, réponse perdue)
   * sans duplication — le serveur rejette un id déjà pris (400
   * validation_not_unique, mesuré par la sonde
   * `scripts_dev/probe-t10-event-idempotency.ts`) et l'event déjà créé est
   * réconcilié par relecture sous cette clé. La même clé doit être réutilisée
   * d'une tentative à l'autre (côté appelant : une par session de formulaire).
   *
   * `notifyUserIds` : membres d'équipes à prévenir par email — l'accès est
   * déjà posé par la relation `teams`, aucune écriture individuelle. Le lot
   * part après la création, une seule fois par clé de soumission.
   */
  async createEventWithTeams(
    data: CreateEventData,
    teamIds: string[] = [],
    submissionKey?: string,
    options: { notifyUserIds?: string[] } = {},
  ): Promise<EnrichedEvent> {
    if (!this.#userId) throw new Error("Utilisateur non connecté");

    const payload = {
      name: data.name,
      description: data.description || "",
      dateStart: data.dateStart,
      dateEnd: data.dateEnd,
      date: getEventDates({ meals: data.meals ?? [] }),
      meals: data.meals ?? [],
      createdBy: this.#userId,
      teams: data.teams ?? [],
      contributors: data.contributors ?? [],
      status: data.status || "proposition",
    } as unknown as Omit<Main, "id" | "created" | "updated">;

    const key = submissionKey ?? newPbId();
    const record = await createWithIntent(this.#collection, payload, key, {
      accept: (created) => created.createdBy === this.#userId,
    });

    console.log(
      `[EventsStore] Événement créé avec ${teamIds.length} team(s): ${record.id}`,
    );

    const shareLink = this.#ensureEventShareLink(record.id);
    const notifyUserIds = [...new Set(options.notifyUserIds ?? [])];
    if (notifyUserIds.length > 0) {
      void shareLink.then((link) => {
        // La clé de soumission rend l'envoi idempotent : une re-soumission
        // réconciliée déclenche le lot qu'aucune tentative n'avait expédié ;
        // une seconde soumission du même formulaire ne le renvoie pas. Un
        // échec du POST lui-même n'est pas rejoué (toast informatif).
        if (!link || this.#notifiedSubmissions.has(key)) return;
        this.#notifiedSubmissions.add(key);
        this.#sendInvitationEmails(link.id, { userIds: notifyUserIds });
      });
    }

    return this.#enrichEvent(record);
  }

  /**
   * Met à jour un événement (écriture optimiste via pb-sync)
   */
  async updateEvent(
    eventId: string,
    data: UpdateEventData,
    options?: PbUpdateOptions,
  ): Promise<EnrichedEvent> {
    const confirmed = await this.#updateEventData(eventId, data, options);
    console.log(`[EventsStore] Événement mis à jour: ${eventId}`);
    return this.#enrichEvent(confirmed);
  }

  /**
   * Met à jour uniquement le statut d'un événement
   */
  async updateEventStatus(eventId: string, status: MainStatus): Promise<void> {
    try {
      await this.#collection.update(eventId, {
        status,
      } as Partial<Main>);
      console.log(`[EventsStore] Statut mis à jour: ${eventId} -> ${status}`);
    } catch (err) {
      console.error(`[EventsStore] Erreur mise à jour statut ${eventId}:`, err);
      throw err;
    }
  }

  /**
   * Supprime un événement (direct PB, pas de cleanup de label nécessaire)
   */
  async deleteEvent(eventId: string): Promise<void> {
    await this.#collection.remove(eventId);
    console.log(`[EventsStore] Événement supprimé: ${eventId}`);
  }

  // =============================================================================
  // PUBLIC API - CONTRIBUTORS
  // =============================================================================

  /**
   * Récupère les contributeurs d'un événement
   */
  getContributors(eventId: string): EventContributor[] {
    const event = this.#enrichedMap.get(eventId);
    if (!event) return [];
    return event.contributors;
  }

  /**
   * Statut de participation de l'utilisateur courant, dérivé.
   *
   * Une entrée au registre fait foi ; sans entrée, toute personne rendue
   * visible (équipe invitée, invité individuel) est une invitation
   * virtuelle — statut `invited` sans aucune écriture. Le créateur et les
   * hors canaux ne sont pas des invités (null).
   */
  getRsvpStatus(eventId: string): "accepted" | "invited" | "declined" | null {
    if (!this.#userId) return null;

    const event = this.#enrichedMap.get(eventId);
    if (!event) return null;

    // Le créateur n'est jamais une invitation — même s'il traîne une entrée
    // de registre (donnée migrée).
    if (event.createdBy === this.#userId) return null;

    const entry = event.contributors?.find((c) => c.id === this.#userId);
    if (entry) return entry.status;

    const viaTeam = event.teams?.some((teamId) =>
      this.#userTeams.includes(teamId),
    );
    const viaGuestUser = event.guestUsers?.includes(this.#userId) ?? false;

    return viaTeam || viaGuestUser ? "invited" : null;
  }

  /**
   * Enregistre la réponse de l'utilisateur courant à son invitation (upsert).
   *
   * Sans entrée au registre (invitation virtuelle), la réponse crée l'entrée
   * avec l'email et le nom de la session ; avec entrée, elle met à jour le
   * statut. L'écriture ne porte que contributors — aucun canal de
   * visibilité n'est touché.
   */
  async respondToInvitation(
    eventId: string,
    accept: boolean,
  ): Promise<EnrichedEvent> {
    if (!this.#userId) throw new Error("Utilisateur non connecté");

    const event = this.#enrichedMap.get(eventId);
    if (!event) throw new Error("Événement introuvable");

    const status = accept ? ("accepted" as const) : ("declined" as const);
    const contributors = [...event.contributors];
    const index = contributors.findIndex((c) => c.id === this.#userId);

    if (index === -1) {
      contributors.push({
        id: this.#userId,
        email: this.#identity?.userEmail || undefined,
        name: this.#identity?.userName || undefined,
        status,
        invitedAt: new Date().toISOString(),
        respondedAt: new Date().toISOString(),
      });
    } else {
      contributors[index] = {
        ...contributors[index],
        status,
        respondedAt: new Date().toISOString(),
      };
    }

    return await this.updateEvent(eventId, { contributors });
  }

  /**
   * Supprime un contributeur d'un événement (mise à jour directe).
   * Avec PocketBase, pas de Label à nettoyer — on modifie directement le record.
   */
  async removeContributor(
    eventId: string,
    contributorId: string,
  ): Promise<EnrichedEvent> {
    try {
      const event = this.#enrichedMap.get(eventId);
      if (!event) throw new Error("Événement introuvable");

      const contributors = event.contributors.filter(
        (c) => c.id !== contributorId && c.email !== contributorId,
      );

      if (event.contributors.length === contributors.length) {
        return event;
      }

      // Écriture destructrice : l'union par clé du merge referait apparaître
      // l'entrée encore présente côté serveur. Retrait d'organisateur, action
      // rare — le RMW classique (dernier écrivain) reste assumé ici.
      return await this.updateEvent(
        eventId,
        { contributors },
        { merge: false },
      );
    } catch (err) {
      console.error(`[EventsStore] Erreur suppression contributeur:`, err);
      throw err;
    }
  }

  /**
   * Met à jour le statut d'un contributeur
   */
  async updateContributorStatus(
    eventId: string,
    contributorId: string,
    status: "accepted" | "declined",
  ): Promise<EnrichedEvent> {
    try {
      const event = this.#enrichedMap.get(eventId);
      if (!event) throw new Error("Événement introuvable");

      const contributors = [...event.contributors];
      const index = contributors.findIndex(
        (c) => c.id === contributorId || c.email === contributorId,
      );

      if (index === -1) throw new Error("Contributeur introuvable");

      contributors[index] = {
        ...contributors[index],
        status,
        respondedAt: new Date().toISOString(),
      };

      return await this.updateEvent(eventId, { contributors });
    } catch (err) {
      console.error(`[EventsStore] Erreur maj statut:`, err);
      throw err;
    }
  }

  // =============================================================================
  // PUBLIC API - TEAMS
  // =============================================================================

  /**
   * Invite des participants à un événement.
   *
   * Règle d'écriture actée :
   *   - `teamIds` : équipes ENTIÈREMENT invitées — seul cas où le canal équipe
   *     est écrit (grant vivant : les futurs membres hériteront). Les membres
   *     actuels ne sont pas individualisés ; leur statut invité se dérive de
   *     l'équipe.
   *   - `userIds` : personnes invitées individuellement et déjà connues de
   *     l'application (membres d'équipes partiellement cochées) — visibilité
   *     individuelle (guestUsers) + entrée au registre (invité, sans email :
   *     l'email des autres utilisateurs est illisible côté client).
   *   - `emails` : personnes saisies à la main. Connue (avec compte) →
   *     visibilité individuelle + entrée au registre ; inconnue → registre
   *     avec identifiant temporaire (nanoid) — le hook join-event la rattache
   *     au vrai userId au premier join.
   *   - `notifyUserIds` : utilisateurs à notifier sans écriture individuelle
   *     (membres d'équipes entièrement cochées).
   *   - `notifyEmails` : emails à notifier sans écriture individuelle.
   *
   * Une seule écriture atomique de l'event, puis get-or-create du lien et
   * expédition en fire-and-forget : l'invitation est déjà posée si l'un des
   * deux échoue.
   *
   * @param eventId - ID de l'événement
   * @param options.userIds - Utilisateurs connus à inviter individuellement
   * @param options.emails - Emails à inviter individuellement
   * @param options.teamIds - IDs des équipes entièrement invitées
   * @param options.notifyUserIds - Utilisateurs à notifier sans écriture
   * @param options.notifyEmails - Emails à notifier sans écriture
   */
  async inviteParticipants(
    eventId: string,
    options: {
      teamIds?: string[];
      userIds?: string[];
      emails?: string[];
      notifyUserIds?: string[];
      notifyEmails?: string[];
    },
  ): Promise<EnrichedEvent> {
    const event = this.#enrichedMap.get(eventId);
    if (!event) throw new Error("Événement introuvable");

    const {
      userIds = [],
      emails = [],
      teamIds = [],
      notifyUserIds = [],
      notifyEmails = [],
    } = options;

    if (
      userIds.length === 0 &&
      emails.length === 0 &&
      teamIds.length === 0 &&
      notifyUserIds.length === 0 &&
      notifyEmails.length === 0
    ) {
      return event;
    }

    // --- 1. Construire les nouveaux contributeurs (dédupliqués) ---
    // Les utilisateurs connus sont désignés par userId : l'email des autres
    // membres est illisible (users.emailVisibility = false), le serveur le
    // résout seul pour l'expédition. Les emails résolus vers un compte PB
    // gardent le vrai userId ; fallback nanoid pour les inconnus — le hook
    // join-event rattache l'id au vrai userId au premier join.
    const existingIds = new Set(
      event.contributors.map((c) => c.id).filter(Boolean),
    );
    const existingEmails = new Set(
      event.contributors
        .filter((c) => c.email)
        .map((c) => c.email!.toLowerCase()),
    );
    const newUserIds = [...new Set(userIds)].filter(
      (id) => !existingIds.has(id),
    );
    const newEmails = emails.filter(
      (email) => !existingEmails.has(email.toLowerCase()),
    );
    const knownUsers =
      newEmails.length > 0
        ? await lookupUsersByEmails(newEmails)
        : new Map<string, { id: string; name?: string }>();
    const knownNames =
      newUserIds.length > 0
        ? await resolveUserNames(newUserIds)
        : new Map<string, string>();

    const newContributors = [...event.contributors];
    for (const userId of newUserIds) {
      newContributors.push({
        id: userId,
        name: knownNames.get(userId) || undefined,
        status: "invited" as const,
        invitedAt: new Date().toISOString(),
      });
    }
    for (const email of newEmails) {
      const known = knownUsers.get(email.toLowerCase());
      newContributors.push({
        id: known ? known.id : nanoid(), // nanoid : id temporaire pour l'affichage
        email,
        name: known?.name || undefined,
        status: "invited" as const,
        invitedAt: new Date().toISOString(),
      });
      existingEmails.add(email.toLowerCase());
    }

    // --- 2. Construire les nouvelles teams (dédupliquées) ---
    // La relation teams porte des ids PocketBase — le canal équipe n'est
    // écrit que pour les équipes entièrement invitées.
    const currentTeams: string[] = event.teams || [];
    const updatedTeams = [...currentTeams];

    for (const teamId of teamIds) {
      if (!updatedTeams.includes(teamId)) {
        updatedTeams.push(teamId);
      }
    }

    // --- 2b. Résoudre les guestUsers (dédupliqués) ---
    // La relation guestUsers est le champ filtré par les règles events
    // (list/view/update) — contributors est un json non traversable par les
    // règles. N'écrire que contributors laisse l'invité connu hors de toute
    // règle : l'event ne lui est jamais livré et son RSVP est rejeté.
    const currentGuestUsers: string[] = Array.isArray(event.guestUsers)
      ? event.guestUsers
      : [];
    const guestUserIds = new Set(currentGuestUsers);
    for (const userId of userIds) {
      guestUserIds.add(userId);
    }
    for (const known of knownUsers.values()) {
      guestUserIds.add(known.id);
    }
    const updatedGuestUsers = [...guestUserIds];

    // --- 3. Mise à jour atomique de l'event ---
    const updatedEvent = await this.updateEvent(eventId, {
      contributors: newContributors,
      guestUsers: updatedGuestUsers,
      teams: updatedTeams,
    });

    // --- 4. Get-or-create du lien de partage ---
    // Chaque event porte son lien dès la création ; l'appel ici garantit
    // aussi les events créés avant cette garantie. Non bloquant : échouer
    // ici ne remet pas en cause l'invitation déjà posée.
    let shareLinkId: string | null = null;
    try {
      const userId = this.#userId || event.createdBy;
      if (userId) {
        const link = await getOrCreateShareLink(eventId, userId);
        shareLinkId = link.id;
      } else {
        console.warn(
          "[EventsStore] Pas de userId pour le share link de l'event",
          eventId,
        );
      }
    } catch (err) {
      console.warn("[EventsStore] Share link indisponible:", err);
    }

    // --- 5. Expédition groupée (fire-and-forget) ---
    // Les listes notify* s'ajoutent aux invités individuels sans écriture.
    if (
      shareLinkId &&
      userIds.length +
        emails.length +
        notifyUserIds.length +
        notifyEmails.length >
        0
    ) {
      this.#sendInvitationEmails(shareLinkId, {
        userIds: [...userIds, ...notifyUserIds],
        emails: [...emails, ...notifyEmails],
      });

      console.log(
        `[EventsStore] Invitation: ${userIds.length} utilisateur(s) individuel(s), ${emails.length} email(s), ${teamIds.length} équipe(s) entière(s) → event ${eventId}`,
      );
    }

    return updatedEvent;
  }

  /**
   * Retire une team d'un événement (mise à jour directe).
   * Avec PocketBase, pas de Label à nettoyer — on modifie directement le record.
   */
  async removeTeam(eventId: string, teamId: string): Promise<EnrichedEvent> {
    try {
      const event = this.#enrichedMap.get(eventId);
      if (!event) throw new Error("Événement introuvable");

      const teams = (event.teams ?? []).filter((t) => t !== teamId);

      return await this.updateEvent(eventId, {
        teams,
      });
    } catch (err) {
      console.error(`[EventsStore] Erreur retrait team:`, err);
      throw err;
    }
  }

  // =============================================================================
  // PUBLIC API - MEALS
  // =============================================================================

  /**
   * Récupère les meals d'un événement
   */
  getMeals(eventId: string): EventMeal[] {
    const event = this.#enrichedMap.get(eventId);
    if (!event) return [];
    return event.meals;
  }

  /**
   * Refuse une écriture hors formulaire quand l'event est verrouillé par un
   * autre utilisateur. La surface repas est protégée par le lock d'édition,
   * pas par un merge : un putaside qui l'ignorerait serait écrasé au save du
   * formulaire (draft gelé pendant toute la session d'édition).
   *
   * Publique pour l'orchestration de partage recette (fork, lien) : elle
   * vérifie le verrou AVANT de créer une recette, afin de ne pas laisser un
   * fork orphelin quand la réécriture du menu serait refusée.
   *
   * Lecture du lock impossible (réseau) → autorisé : les écritures sont
   * online-only, le push échouera de toute façon ; refuser ici transformerait
   * une panne réseau en faux « verrouillé ».
   */
  async assertEventUnlocked(eventId: string): Promise<void> {
    let lock: Lock | null;
    try {
      lock = await locksService.getLock(`event_${eventId}`);
    } catch (err) {
      console.warn(
        `[EventsStore] Lecture du verrou impossible pour ${eventId} — écriture autorisée:`,
        err,
      );
      return;
    }
    if (lock && lock.userId !== this.#userId) {
      throw new ResourceLockedError(lock.userName || "un autre utilisateur");
    }
  }

  /**
   * Ajoute une recette à un événement sans date (meal avec date: "")
   * Utilisé depuis RecipeDetailPage pour "mettre de côté" une recette
   */
  async addRecipeToEvent(
    eventId: string,
    recipeUuid: string,
    typeR: RecettesTypeR,
  ): Promise<EnrichedEvent> {
    // Lecture depuis Dexie : après une écriture attendue, le reflet dérivé
    // #enrichedMap peut retarder d'un tick. Lire le reflet ici rendrait l'ajout
    // non idempotent (doublon) ou faux (« déjà mise de côté ») selon le timing.
    const event = await this.getEventByIdFromDb(eventId);
    if (!event) throw new Error("Événement introuvable");

    await this.assertEventUnlocked(eventId);

    const meals = [...event.meals];

    // Chercher un meal existant sans date
    let undatedMeal = meals.find((m) => m.date === "");

    if (undatedMeal) {
      // Vérifier si la recette y est déjà
      if (undatedMeal.recipes.some((r) => r.recipeUuid === recipeUuid)) {
        // Idempotent : déjà mise de côté, rien à écrire (pas une erreur).
        return event;
      }
      // Ajouter la recette au meal existant
      undatedMeal = {
        ...undatedMeal,
        recipes: [
          ...undatedMeal.recipes,
          {
            recipeUuid,
            plates: 0,
            typeR,
            hasOwnPlatesNb: false,
          } satisfies EventMealRecipe,
        ],
      };
      // Remplacer dans le tableau
      const idx = meals.findIndex((m) => m.date === "");
      meals[idx] = undatedMeal;
    } else {
      // Créer un nouveau meal sans date
      const newMeal: EventMeal = {
        id: nanoid(6),
        date: "",
        guests: 0,
        recipes: [
          {
            recipeUuid,
            plates: 0,
            typeR,
            hasOwnPlatesNb: false,
          } satisfies EventMealRecipe,
        ],
      };
      meals.push(newMeal);
    }

    return await this.updateEvent(eventId, { meals });
  }

  /**
   * Réécrit toutes les références de menu d'une recette vers une autre, en
   * conservant couverts, type et flags de chaque entrée. L'écriture est un
   * RMW de `meals` sous le verrou d'édition de l'event : un fork ne peut pas
   * réécrire le menu pendant qu'un tiers édite l'event.
   *
   * Aucune référence trouvée → aucune écriture (l'appelant décide s'il doit
   * ajouter la recette, via `addRecipeToEvent`).
   */
  async rewriteMealRecipeReference(
    eventId: string,
    fromRecipeId: string,
    toRecipeId: string,
  ): Promise<{ event: EnrichedEvent; replaced: number }> {
    const event = this.#enrichedMap.get(eventId);
    if (!event) throw new Error("Événement introuvable");

    await this.assertEventUnlocked(eventId);

    if (fromRecipeId === toRecipeId) return { event, replaced: 0 };

    let replaced = 0;
    const meals = event.meals.map((meal) => {
      let mealChanged = false;
      const recipes = meal.recipes.map((reference) => {
        if (reference.recipeUuid !== fromRecipeId) return reference;
        replaced++;
        mealChanged = true;
        return { ...reference, recipeUuid: toRecipeId };
      });
      return mealChanged ? { ...meal, recipes } : meal;
    });

    if (replaced === 0) return { event, replaced: 0 };

    const updated = await this.updateEvent(eventId, { meals });
    return { event: updated, replaced };
  }

  /**
   * Pose les ajustements d'ingrédients d'une recette d'un repas, ou les
   * efface si la liste est vide/absente.
   *
   * RMW de `meals` sous le verrou d'édition de l'event, comme les autres
   * gestes du menu : l'event est relu depuis Dexie (le reflet dérivé peut
   * retarder d'un tick après une écriture précédente), l'occurrence est
   * identifiée par `meal.id` + `recipeUuid` — la même clé que les gestes
   * existants — et seule sa liste `adjustments` est posée ou retirée,
   * aucune transformation intermédiaire. Écriture optimiste via pb-sync,
   * comme les couverts d'une recette du repas.
   *
   * Occurrence introuvable → aucune écriture, l'event relu est retourné.
   */
  async setMealRecipeAdjustments(
    eventId: string,
    mealKey: string,
    recipeUuid: string,
    adjustments: MealIngredientAdjustment[] | undefined,
  ): Promise<EnrichedEvent> {
    const event = await this.getEventByIdFromDb(eventId);
    if (!event) throw new Error("Événement introuvable");

    await this.assertEventUnlocked(eventId);

    let touched = false;
    const meals = event.meals.map((meal) => {
      if (meal.id !== mealKey) return meal;
      let mealChanged = false;
      const recipes = meal.recipes.map((reference) => {
        if (reference.recipeUuid !== recipeUuid) return reference;
        mealChanged = true;
        touched = true;
        if (adjustments?.length) {
          return { ...reference, adjustments: [...adjustments] };
        }
        const cleared = { ...reference };
        delete cleared.adjustments;
        return cleared;
      });
      return mealChanged ? { ...meal, recipes } : meal;
    });

    if (!touched) return event;

    return await this.updateEvent(eventId, { meals });
  }

  // =============================================================================
  // POSTER CONFIGS (stockés dans db.recipeData, clé poster:${eventId})
  // =============================================================================

  /**
   * Charge la configuration d'affiche depuis Dexie
   */
  async loadPosterConfig(eventId: string): Promise<any | null> {
    const row = await db.recipeData.get(`poster:${eventId}`);
    return (row?.data as any) ?? null;
  }

  /**
   * Sauvegarde la configuration courante (Working Copy)
   * Met à jour le champ `current` du conteneur.
   */
  async savePosterConfig(eventId: string, config: any): Promise<void> {
    const existing = await this.loadPosterConfig(eventId);
    const container = existing || { versions: [] };

    container.current = config;

    await db.recipeData.put({
      key: `poster:${eventId}`,
      data: container,
    });
  }

  /**
   * Crée une nouvelle version archivée à partir de la config donnée
   * @throws Error si quota atteint (3 versions)
   */
  async createPosterVersion(
    eventId: string,
    config: any,
    name: string,
  ): Promise<any | undefined> {
    const existing = await this.loadPosterConfig(eventId);
    const container = existing || { current: config, versions: [] };

    if (!container.versions) container.versions = [];

    // Vérifier la limite
    if (container.versions.length >= 3) {
      throw new Error("Limite de 3 versions atteinte");
    }

    // Créer la version
    const newVersion = {
      id: crypto.randomUUID(),
      name,
      config: JSON.parse(JSON.stringify(config)), // Deep copy
      createdAt: new Date().toISOString(),
    };

    container.versions.push(newVersion);
    container.current = config;

    await db.recipeData.put({
      key: `poster:${eventId}`,
      data: container,
    });

    return newVersion;
  }

  /**
   * Supprime une version archivée
   */
  async deletePosterVersion(eventId: string, versionId: string): Promise<void> {
    const container = await this.loadPosterConfig(eventId);
    if (!container || !container.versions) return;

    container.versions = container.versions.filter(
      (v: any) => v.id !== versionId,
    );

    await db.recipeData.put({
      key: `poster:${eventId}`,
      data: container,
    });
  }

  // =============================================================================
  // UTILITAIRES
  // =============================================================================

  /**
   * Charge TOUS les événements (y compris les anciens).
   * Avec pb-sync delta sync, tous les événements sont déjà disponibles.
   * Méthode conservée pour compatibilité (no-op).
   */
  async loadAllPastEvents(): Promise<void> {
    console.log(
      `[EventsStore] loadAllPastEvents: ${this.#rawEvents.size} événements déjà disponibles via pb-sync`,
    );
  }

  /**
   * Calcule le scaleFactor pour une recette dans un repas
   * scaleFactor = plates / basePlates
   */
  calculateScaleFactor(recipePlates: number, recipeBasePlates: number): number {
    return recipePlates / recipeBasePlates;
  }

  /**
   * Force le rechargement des événements depuis PocketBase
   */
  async reload(): Promise<void> {
    console.log("[EventsStore] Rechargement...");
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.clearLocal();
      await this.#collection.initialFetch();

      console.log("[EventsStore] Rechargement complété");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur lors du rechargement";
      this.#error = message;
      console.error("[EventsStore]", message, err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Hard reset : Vide TOUT (Dexie) et recharge depuis PocketBase
   */
  async hardReset(): Promise<void> {
    console.log("[EventsStore] 🔄 HARD RESET - Vidage complet...");
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.clearLocal();
      await this.#collection.initialFetch();

      console.log("[EventsStore] ✓ HARD RESET terminé");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur lors du hard reset";
      this.#error = message;
      console.error("[EventsStore]", message, err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Nettoie les ressources et vide le cache local IndexedDB.
   * Async car clearLocal() doit être attendu pour éviter les fuites
   * de données entre utilisateurs sur un même navigateur.
   */
  async destroy(): Promise<void> {
    this.#bridge?.subscription.unsubscribe();
    this.#bridge = null;
    this.#collection.unsubscribeAll();
    // Nettoyer IndexedDB pour éviter les fuites de données entre utilisateurs
    await this.#collection.clearLocal();
    this.#isInitialized = false;
    this.#syncFailed = null;
    this.#notifiedSubmissions.clear();
    this.#ensureOutcomes.clear();
    console.log("[EventsStore] Ressources nettoyées");
  }

  /**
   * Purge d'identité (ADR 0007) : désabonne AVANT de vider (un événement
   * déjà délivré n'atterrit pas dans le cache), puis vide table + curseurs.
   * Le bridge liveQuery reste vivant — le store reste utilisable, et le
   * prochain `setupRealtime` ré-arme la souscription.
   */
  async purgeLocal(): Promise<void> {
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
    this.#isInitialized = false;
    this.#syncFailed = null;
    this.#notifiedSubmissions.clear();
    this.#ensureOutcomes.clear();
  }
}

// =============================================================================
// EXPORT SINGLETON
// =============================================================================

export const eventsStore = new EventsStore();
