/**
 * EventTodosStore — todos d'un event sur la collection `event_todos`.
 *
 * Architecture :
 * - Dexie table `eventTodos` (persistance offline) — table indexée depuis v1,
 *   dormante jusqu'ici (0 usage runtime).
 * - Collection PB `event_todos` : participant event-scoped du registre
 *   (fetch scoppé `eventId`, curseur par scope comme `event_materiel`).
 *   Pas de `sessionCursor` : le grant passe par `eventId.*`, le scope du
 *   curseur aligne déjà le grant. Pas de `resetCursorAndSync` : le join
 *   d'équipe n'élargit pas event_todos au-delà de la visibilité de l'event,
 *   réparée par `events`.
 * - bridgeToMapFiltered scoped par eventId (réactivité fine)
 * - CRUD via pb-sync (create / createBatch / update / remove).
 *
 * Décisions de mapping (documentées) :
 * - Le store expose le type UI `EventTodo` (types/events.d.ts) pour minimiser
 *   le churn : `task` PB → `taskName` UI ; relation `assignedTo` mono-valuée
 *   → tableau UI (`[assignedTo]` ou null).
 * - `locked` non exposé : champ PB sans consommateur UI ; écrit à false à la
 *   création, jamais lu par l'app.
 * - `assignedTo` : relation PB multi-valuée (maxSelect 99) alignée sur le type
 *   UI `string[] | null` — mapping direct, sans perte ; `[]` côté PB ↔ `null`
 *   côté UI (aucun assigné).
 * - `taskOn` : select PB (`beforeEvent`/`onEvent`/`afterEvent`) ; une
 *   valeur vide ou inconnue reste `null` côté UI (`normalizeTaskOn`) : le
 *   moment non précisé est un état légitime, classé à l'affichage par
 *   l'échéance (`taskColumnFor`), jamais forcé à `onEvent`.
 */

import type { EventTodoRecord } from "$lib/types/pb";
import type { EventTodo } from "$lib/types/events";
import {
  createSyncCollection,
  bridgeToMapFiltered,
  db,
  pb,
  hasPassVerdict,
  passVerdict,
  syncRegistry,
  type BridgeResult,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";
import { globalState } from "./GlobalState.svelte";
import type { InitVerdict } from "./init-verdict";
import { currentInitPass, startInitPass, type InitPass } from "./init-pass";
import { normalizeTaskOn } from "$lib/utils/event-todo.utils";
import {
  createWithIntent,
  intentSlot,
  intentSlots,
  newPbId,
  reconcileIntents,
  type IntentKey,
} from "$lib/db-sync/intent-key";

/** Convertit une row PB en EventTodo UI. */
function toUiTodo(row: EventTodoRecord): EventTodo {
  return {
    id: row.id,
    taskName: row.task,
    taskDescription: row.taskDescription ?? null,
    dueDate: row.dueDate ?? null,
    priority: row.priority ?? null,
    status: row.status ?? null,
    taskOn: normalizeTaskOn(row.taskOn),
    requiredPeopleNb: row.requiredPeopleNb ?? 1,
    assignedTo: row.assignedTo?.length ? row.assignedTo : null,
  };
}

/** Convertit un EventTodo UI en payload PB (sans id ni champs système). */
function toPbPayload(
  eventId: string,
  todo: EventTodo,
): Omit<EventTodoRecord, "id" | "created" | "updated"> {
  return {
    eventId,
    task: todo.taskName,
    taskDescription: todo.taskDescription ?? null,
    dueDate: todo.dueDate ?? null,
    priority: todo.priority ?? null,
    status: todo.status ?? null,
    taskOn: todo.taskOn ?? null,
    requiredPeopleNb: todo.requiredPeopleNb ?? 1,
    assignedTo: todo.assignedTo ?? [],
    locked: false,
  };
}

/** Convertit un patch UI en patch PB (champs présents seulement). */
function toPbUpdate(updates: Partial<EventTodo>): Partial<EventTodoRecord> {
  const pbUpdate: Partial<EventTodoRecord> = {};
  if (updates.taskName !== undefined) pbUpdate.task = updates.taskName;
  if (updates.taskDescription !== undefined)
    pbUpdate.taskDescription = updates.taskDescription;
  if (updates.dueDate !== undefined) pbUpdate.dueDate = updates.dueDate;
  if (updates.priority !== undefined) pbUpdate.priority = updates.priority;
  if (updates.status !== undefined) pbUpdate.status = updates.status;
  if (updates.taskOn !== undefined) pbUpdate.taskOn = updates.taskOn;
  if (updates.requiredPeopleNb !== undefined)
    pbUpdate.requiredPeopleNb = updates.requiredPeopleNb;
  if (updates.assignedTo !== undefined)
    pbUpdate.assignedTo = updates.assignedTo ?? [];
  return pbUpdate;
}

export class EventTodosStore {
  // pb-sync collection (CRUD + sync)
  #collection = createSyncCollection<EventTodoRecord>(
    pb,
    db.eventTodos,
    "event_todos",
    {
      requiresIdentity: true,
      scopeField: "eventId",
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    },
  );

  // Bridge scoped dynamiquement par eventId
  #bridge: BridgeResult<EventTodoRecord> | null = null;
  #rows = $state<Map<string, EventTodoRecord>>(new Map());

  // État réactif
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /**
   * Dernier verdict du périmètre courant (ADR 0009 — init d'une page event) : rendu tel quel quand
   * l'initialisation est redemandée pour le même event.
   */
  #lastVerdict: InitVerdict | null = null;
  #currentEventId: string | null = null;
  /**
   * Transitions de scope en vol (`initializeForEvent`) : compteur ré-entrant.
   * la déclaration du scope est no-op tant qu'au moins une transition court — un
   * booléen laissait deux initialisations entrelacées se libérer la garde
   * mutuellement (resync sur l'ancien filtre).
   */
  #scopeTransitions = 0;
  /**
   * Dernière transition demandée : une initialisation dépassée abandonne ses
   * écritures (état, bridge, souscription) au lieu de ré-armer l'ancien
   * event après le fetch.
   */
  #scopeEpoch = 0;
  /**
   * Issue de la passe d'initialisation en cours, posée par `onPassOutcome` :
   * un abandon ou un skip n'écrivent ni verdict ni erreur (ADR 0009).
   */
  #initPass: InitPass | null = null;

  constructor() {
    // Déclaration SyncManager (ADR 0005) : participant event-scoped —
    // exclu des phases de session (boot/login), revalidation no-op hors
    // event actif. Le realtime est armé par initializeForEvent (chemin de
    // données du scope), hors contrat du registre.
    const store = this;
    syncRegistry.register({
      id: "event_todos",
      scope: "event-scoped",
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.purgeLocal(),
    });
  }

  /**
   * L'issue de passe décide de l'état : `complete` efface l'erreur, `failed`
   * est porté par le verdict d'init, abandon et skip n'écrivent rien. L'epoch
   * garde l'issue de la passe courante, pas celle d'un scope dépassé.
   */
  #recordPassOutcome(outcome: PassOutcome): void {
    const initPass = currentInitPass(this.#initPass, this.#scopeEpoch);
    if (initPass) initPass.outcome = outcome;
    if (passVerdict(outcome) === "success") this.#error = null;
  }

  // Getters simples
  get loading() {
    return this.#loading;
  }
  get error() {
    return this.#error;
  }
  get isInitialized() {
    return this.#isInitialized;
  }
  get isRealtimeActive() {
    // « Rien à armer » hors session ou hors event ouvert (ADR 0011 — superviseur unique).
    if (!globalState.isAuthenticated || this.#currentEventId === null) {
      return true;
    }
    return this.#collection.isRegistered();
  }
  get count() {
    return this.#rows.size;
  }

  // Propriétés réactives ($derived)
  #rowsList = $derived(Array.from(this.#rows.values()));
  #todos = $derived(this.#rowsList.map(toUiTodo));
  get todos() {
    return this.#todos;
  }

  // =============================================================================
  // INITIALISATION PAR EVENT
  // =============================================================================

  async initializeForEvent(eventId: string): Promise<InitVerdict> {
    // Si déjà chargé pour le même event, ne pas recharger
    if (this.#currentEventId === eventId && this.#isInitialized) {
      console.log(`[EventTodosStore] Déjà initialisé pour event ${eventId}`);
      return this.#lastVerdict ?? "ready";
    }

    // Transition de scope : la déclaration du scope devient no-op jusqu'à la fin,
    // et une initialisation dépassée par une plus récente abandonne ses
    // écritures au prochain point d'attente.
    const epoch = ++this.#scopeEpoch;
    this.#scopeTransitions++;
    const initPass = startInitPass(epoch);
    this.#initPass = initPass;

    try {
      // Changement de périmètre (ADR 0007 — filtrage serveur des souscriptions event-scoped) : la souscription en place
      // porte le filtre de l'event quitté. La fermer AVANT d'en ouvrir une
      // nouvelle — sinon elle continue d'écrire les mutations de l'ancien
      // event dans le cache pendant que la page affiche le nouveau.
      await this.#collection.unsubscribeAll();
      if (epoch !== this.#scopeEpoch) return "stale";

      // Si on change d'event, détruire le bridge précédent
      if (this.#bridge) {
        this.#bridge.subscription.unsubscribe();
        this.#bridge = null;
        this.#rows = new Map();
      }

      this.#loading = true;
      this.#error = null;
      this.#currentEventId = eventId;
      this.#lastVerdict = null;

      // Phase 1+2: Bridge + Sync via pb-sync
      const bridge = bridgeToMapFiltered(db.eventTodos, (t) =>
        t.where("eventId").equals(eventId).toArray(),
      );
      this.#bridge = bridge;
      this.#rows = bridge.map;

      await this.#collection.initialFetch({
        filter: ["eventId = {:eventId}", { eventId }],
        scopeKey: eventId,
      });
      if (epoch !== this.#scopeEpoch) {
        // Un autre event a pris la main : ne pas ré-armer son périmètre
        // avec le filtre de celui-ci.
        bridge.subscription.unsubscribe();
        return "stale";
      }
      // Issue de passe : un abandon n'est pas une panne réseau, aucun verdict.
      if (initPass.outcome !== null && !hasPassVerdict(initPass.outcome)) {
        bridge.subscription.unsubscribe();
        return "stale";
      }

      // Phase 3: Realtime — même prédicat serveur que `initialFetch`
      // (ADR 0007 — filtrage serveur des souscriptions event-scoped) : le serveur ne délivre que les mutations de cet event,
      // celles des autres n'entrent jamais dans le cache. L'idempotence
      // (topic + filtre résolu) reste interne à la collection.
      if (globalState.isAuthenticated) {
        this.#collection.ensureSubscribed({
          filter: this.#eventFilter(eventId),
        });
      }

      this.#isInitialized = true;
      this.#lastVerdict = "ready";
      console.log(
        `[EventTodosStore] Initialisé pour event ${eventId}: ${this.#rows.size} items`,
      );
      return "ready";
    } catch (err) {
      if (epoch !== this.#scopeEpoch) return "stale";
      // Abandon/skip : ni verdict ni erreur, même si le catch a été atteint.
      if (initPass.outcome !== null && !hasPassVerdict(initPass.outcome)) {
        return "stale";
      }

      // Le pont est déjà ouvert : du cache présent rend le périmètre affichable
      // (`stale`) ; sans cache ni réseau, la page doit proposer « Réessayer ».
      const hasCache = await this.#hasCache(eventId);
      if (epoch !== this.#scopeEpoch) return "stale";

      this.#error =
        err instanceof Error ? err.message : "Erreur d'initialisation";
      console.error("[EventTodosStore] InitializeForEvent error:", err);
      const verdict: InitVerdict = hasCache ? "stale" : "failed";
      this.#lastVerdict = verdict;
      return verdict;
    } finally {
      if (this.#initPass === initPass) this.#initPass = null;
      this.#scopeTransitions--;
      if (epoch === this.#scopeEpoch) this.#loading = false;
    }
  }

  /**
   * Action « Réessayer » d'une page (ADR 0009 — init d'une page event) : relance l'initialisation
   * du périmètre. Le cache déjà présent reste rendu par le pont ; une reprise
   * réussie rend `ready` et arme la souscription.
   */
  async retry(eventId: string): Promise<InitVerdict> {
    return this.initializeForEvent(eventId);
  }

  /** Une row au moins pour cet event dans le cache Dexie. */
  async #hasCache(eventId: string): Promise<boolean> {
    const count = await db.eventTodos.where("eventId").equals(eventId).count();
    return count > 0;
  }

  /** Même prédicat serveur que le fetch scoppé (ADR 0007 — filtrage serveur des souscriptions event-scoped). */
  #eventFilter(eventId: string): [string, Record<string, unknown>] {
    return ["eventId = {:eventId}", { eventId }];
  }

  // =============================================================================
  // REVALIDATION (resync orchestrateur)
  // =============================================================================

  /**
   * Révalidation du scope courant (retour réseau, reconnexion SSE) : delta
   * pur honnétant le curseur scopé de l'event actif — rattrape sans reload
   * les rows manquées pendant la coupure. No-op silencieux sans event actif :
   * le resync est app-level et l'absence d'event ouvert est l'état normal,
   * rien à rattraper. Les appels concurrents sont sérialisés par la file du
   * moteur (collection + scope) : chacun exécute son fetch, dans l'ordre.
   * Rethrow pour laisser l'orchestrateur décider du signalement.
   */
  async syncRevalidate(): Promise<void> {
    if (!this.#currentEventId) return;
    return this.#runRevalidate();
  }

  async #runRevalidate(): Promise<void> {
    this.#error = null;
    // Figé avant le fetch : purgeLocal (logout) peut annuler le champ en vol.
    const eventId = this.#currentEventId;
    if (!eventId) return;
    try {
      await this.#collection.revalidate({
        filter: ["eventId = {:eventId}", { eventId }],
        scopeKey: eventId,
      });
      this.#error = null;
    } catch (err) {
      // Échec de transport : StatusBar / bannière, pas l'état de page.
      console.error("[EventTodosStore] syncRevalidate error:", err);
      throw err;
    }
  }

  // =============================================================================
  // API PUBLIQUE - CRUD
  // =============================================================================

  /**
   * Crée une tâche. L'id UI (nanoid) est ignoré : la clé d'intention devient
   * l'id client de la row, PB le préserve.
   * `locked` est écrit à false (champ PB sans consommateur UI, jamais lu).
   */
  async addTodo(
    eventId: string,
    todo: EventTodo,
    intent?: IntentKey,
  ): Promise<EventTodo> {
    this.#loading = true;
    this.#error = null;

    const accept = (record: EventTodoRecord) => record.eventId === eventId;

    try {
      const row = await createWithIntent(
        this.#collection,
        toPbPayload(eventId, todo),
        intent?.key(intentSlot(eventId, "single")) ?? newPbId(),
        { accept },
      );
      return toUiTodo(row);
    } catch (err) {
      this.#error = err instanceof Error ? err.message : "Erreur de création";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Crée plusieurs tâches en lots PB (`bulkCreate`, découpe à 50). Chaque row
   * porte sa clé d'intention, dérivée de l'événement et de l'identité stable
   * de la tâche (moment, intitulé) — pas de sa position. Après une réponse
   * perdue, toutes les clés sont relues : le lot a été committé ou pas du tout.
   *
   * Un rejeu pré-filtre les ids déjà miroités et appartenant à l'événement :
   * seuls les manquants partent, aucun overwrite de rejeu et aucune ligne
   * étrangère comptée comme committée. Un échec au-delà du premier lot remonte
   * `PartialBatchError` avec le committé réel.
   */
  async addTodos(
    eventId: string,
    todos: EventTodo[],
    intent?: IntentKey,
  ): Promise<EventTodo[]> {
    if (todos.length === 0) return [];
    this.#loading = true;
    this.#error = null;

    const accept = (record: EventTodoRecord) => record.eventId === eventId;
    const keys = intentSlots(
      eventId,
      todos.map((todo) => JSON.stringify([todo.taskOn, todo.taskName])),
    ).map((slot) => intent?.key(slot) ?? newPbId());

    try {
      const cached = await db.eventTodos.bulkGet(keys);
      const committed = cached.map((record) =>
        record && accept(record) ? record : undefined,
      );
      const payloads = todos
        .map((todo, index) => ({
          ...toPbPayload(eventId, todo),
          id: keys[index],
        }))
        .filter((_, index) => committed[index] === undefined);
      const created =
        payloads.length > 0 ? await this.#collection.bulkCreate(payloads) : [];
      const createdById = new Map(created.map((row) => [row.id, row]));
      return keys.map((key, index) =>
        toUiTodo(committed[index] ?? createdById.get(key)!),
      );
    } catch (err) {
      const reconciled = await reconcileIntents(this.#collection, keys, {
        accept,
      }).catch(() => null);
      if (reconciled) return reconciled.map(toUiTodo);

      this.#error =
        err instanceof Error ? err.message : "Erreur de création en lot";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Met à jour une tâche (patch partiel). `eventId` est conservé pour la
   * symétrie d'appel avec les autres méthodes mais n'est pas utilisé : l'id
   * de row suffit.
   */
  async updateTodo(
    _eventId: string,
    todoId: string,
    updates: Partial<EventTodo>,
  ): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.update(todoId, toPbUpdate(updates));
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de mise à jour";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Supprime une tâche (remove optimiste + rollback pb-sync).
   */
  async deleteTodo(_eventId: string, todoId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.remove(todoId);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de suppression";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /** Supprime plusieurs tâches en un seul batch PB. */
  async deleteTodos(_eventId: string, todoIds: string[]): Promise<void> {
    if (todoIds.length === 0) return;
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.bulkDelete(todoIds);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de suppression";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  // =============================================================================
  // CLEANUP
  // =============================================================================

  async destroy(): Promise<void> {
    // Invalide toute initialisation en vol avant le premier await.
    ++this.#scopeEpoch;
    this.#collection.unsubscribeAll();
    if (this.#bridge) {
      this.#bridge.subscription.unsubscribe();
      this.#bridge = null;
    }
    // Nettoyer IndexedDB pour éviter les fuites de données entre utilisateurs
    await this.#collection.clearLocal();
    this.#rows = new Map();
    this.#currentEventId = null;
    this.#isInitialized = false;
    this.#lastVerdict = null;
    this.#loading = false;
    this.#error = null;
    console.log("[EventTodosStore] Store détruit");
  }

  /**
   * Purge d'identité (ADR 0007) : désabonne AVANT de vider, puis vide table
   * et curseurs scopés. Le store reste utilisable — le prochain
   * `initializeForEvent` ré-arme la souscription.
   */
  async purgeLocal(): Promise<void> {
    // Avancée synchrone : l'init en vol revérifie après ses awaits et
    // abandonne au lieu de ré-armer l'ancien event et sa souscription.
    ++this.#scopeEpoch;
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
    this.#rows = new Map();
    this.#currentEventId = null;
    this.#isInitialized = false;
    this.#lastVerdict = null;
    this.#loading = false;
    this.#error = null;
  }
}

// Singleton
export const eventTodosStore = new EventTodosStore();
