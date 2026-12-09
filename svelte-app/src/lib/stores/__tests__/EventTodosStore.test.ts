/**
 * @vitest-environment jsdom
 */

/**
 * EventTodosStore — store event-scoped de la collection `event_todos`.
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice (sans réseau),
 * fake-indexeddb pour le vrai Dexie. Même machinerie que
 * events-store-create / teamdocs-store-tags.
 *
 * Couvre :
 *  - fetch scoppé `eventId` (initializeForEvent) + bridge Dexie ;
 *  - mapping PB → UI : `task` → `taskName`, relation `assignedTo` multi-valuée,
 *    `locked` jamais exposé ;
 *  - création simple (`collection.create`) avec `locked: false` forcé ;
 *  - création en lot (`collection.createBatch`) ;
 *  - mise à jour (`collection.update`) et suppression (`collection.remove`) ;
 *  - curseur par scope : le delta de revalidation ne ramène que les rows
 *    modifiées après le curseur, et chaque event garde son propre curseur.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user-0000001",
    isAuthenticated: true,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import type { FakePocketBase } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import { clearDexie } from "./harness/seed-dexie";
import { pbDate } from "./harness/stub-pb";
import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
import {
  peekSessionRealtime,
  resetSessionRealtime,
  reconcileSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { IntentKey, intentSlots } from "$lib/db-sync/intent-key";
import {
  armIdentityBarrier,
  db,
  pb,
  PB_BATCH_MAX_REQUESTS,
  PartialBatchError,
  resetIdentityBarrier,
} from "$lib/db-sync/pb-sync";
import type { EventTodoRecord } from "$lib/types/pb";
import type { EventTodo } from "$lib/types/events";

const EVENT_A = "t13eventa0000001";
const EVENT_B = "t13eventb0000001";
const USER_ID = "t13user000000001";
const TODO_ID_1 = "t13todo000000001";
const TODO_ID_2 = "t13todo000000002";
const TODO_ID_3 = "t13todo000000003";

const T0 = new Date("2026-06-08T10:00:00.000Z");
const T1 = new Date("2026-06-08T11:30:00.000Z");

/** Déclarations de session du scope `event_todos` (topic préfixé). */
function todoDeclarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) => declaration.topic.startsWith("event_todos/")) ??
    []
  );
}

function todoLive(): boolean {
  const keys = todoDeclarations().map((declaration) => declaration.key);
  if (keys.length === 0) return false;
  return peekSessionRealtime()?.supervisor.liveFor(keys) ?? false;
}

/** PB row for the `event_todos` collection. */
function makeEventTodoRecord(
  overrides: Partial<EventTodoRecord> = {},
): EventTodoRecord {
  return {
    id: TODO_ID_1,
    created: pbDate(T0),
    updated: pbDate(T0),
    eventId: EVENT_A,
    task: "Acheter du pain",
    taskDescription: null,
    dueDate: null,
    priority: null,
    status: "todo",
    taskOn: "beforeEvent",
    requiredPeopleNb: 1,
    assignedTo: [],
    locked: false,
    ...overrides,
  };
}

/**
 * Fait rejeter la PREMIÈRE souscription SSE de la collection, puis laisse
 * passer les suivantes — init hors-ligne dont le submit initial a échoué.
 */
function failFirstSubscription(
  fakePb: ReturnType<typeof currentFakePb>,
  collectionName: string,
): { restore(): void } {
  const originalCollection = fakePb.collection;
  let failed = false;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== collectionName) return collection;
    const originalSubscribe = collection.subscribe.bind(collection);
    collection.subscribe = (topic, cb, options) => {
      if (!failed) {
        failed = true;
        return Promise.reject(
          Object.assign(new Error("subscribe refused"), { status: 400 }),
        );
      }
      return originalSubscribe(topic, cb, options);
    };
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

/**
 * Arme l'injection d'échec du harnais sur le `nth` (1-based)
 * `createBatch().send()` — ciblage d'un lot précis du découpage.
 */
function failNthBatch(nth: number, collection: string, index: number) {
  const fake = currentFakePb();
  const original = fake.createBatch.bind(fake);
  let calls = 0;
  return vi.spyOn(fake, "createBatch").mockImplementation(() => {
    calls += 1;
    const batch = original();
    if (calls === nth) {
      const send = batch.send.bind(batch);
      batch.send = async () => {
        fake.failBatchAt(collection, index);
        return send();
      };
    }
    return batch;
  });
}

/** UI todo used as input to addTodo / addTodos. */
function makeUiTodo(overrides: Partial<EventTodo> = {}): EventTodo {
  return {
    id: "ui-nanoid-ignored",
    taskName: "Préparer la salle",
    taskDescription: null,
    dueDate: null,
    priority: null,
    status: "todo",
    taskOn: "beforeEvent",
    requiredPeopleNb: 2,
    assignedTo: null,
    ...overrides,
  };
}

describe("EventTodosStore — event-scoped CRUD sur event_todos", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await resetSessionRealtime("logout");
    vi.restoreAllMocks();
    sessionStorage.clear();
    await clearDexie();
    await eventTodosStore.destroy();
  });

  afterEach(async () => {
    await eventTodosStore.destroy();
  });

  // ===========================================================================
  // FETCH SCOPÉ + MAPPING
  // ===========================================================================

  it("initializeForEvent charge les rows du seul event demandé et les mappe en UI", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        task: "Acheter du pain",
        assignedTo: [USER_ID],
        locked: true,
      }),
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_A,
        task: "Réserver la salle",
        status: "done",
      }),
      // Row d'un autre event — ne doit pas fuiter dans le scope A.
      makeEventTodoRecord({
        id: TODO_ID_3,
        eventId: EVENT_B,
        task: "Tâche de l'event B",
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.isInitialized && eventTodosStore.count === 2,
      "les rows du scope sont propagées",
    );

    expect(eventTodosStore.isInitialized).toBe(true);
    expect(eventTodosStore.count).toBe(2);
    const todos = eventTodosStore.todos;
    expect(todos.map((t) => t.id).sort()).toEqual([TODO_ID_1, TODO_ID_2]);

    const first = todos.find((t) => t.id === TODO_ID_1)!;
    expect(first.taskName).toBe("Acheter du pain");
    // Relation PB multi-valuée : le tableau est exposé tel quel.
    expect(first.assignedTo).toEqual([USER_ID]);
    // `locked` n'est jamais exposé à l'UI.
    expect("locked" in first).toBe(false);

    const second = todos.find((t) => t.id === TODO_ID_2)!;
    expect(second.status).toBe("done");
    expect(second.assignedTo).toBeNull();
  });

  it("une row sans moment (taskOn vide) est exposée à onEvent — filet de lecture", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      // Valeur servie par une ligne importée avant la bascule select.
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        taskOn: "",
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.taskOn === "onEvent",
      "la row sans moment est propagée",
    );

    expect(eventTodosStore.todos[0].taskOn).toBe("onEvent");
  });

  it("initializeForEvent sur un event vide laisse todos vide", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.isInitialized,
      "le scope vide est initialisé",
    );
    // Observation bornée : aucune ligne ne doit arriver après l'init.
    await waitForTick();

    expect(eventTodosStore.isInitialized).toBe(true);
    expect(eventTodosStore.todos).toEqual([]);
  });

  it("changer d'event réinitialise le bridge et ne montre que le nouveau scope", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A, task: "A1" }),
      makeEventTodoRecord({ id: TODO_ID_2, eventId: EVENT_B, task: "B1" }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.id === TODO_ID_1,
      "le scope A est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.id)).toEqual([TODO_ID_1]);

    await eventTodosStore.initializeForEvent(EVENT_B);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.id === TODO_ID_2,
      "le scope B est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.id)).toEqual([TODO_ID_2]);
  });

  // ===========================================================================
  // PÉRIMÈTRE REALTIME (ADR 0007 — filtrage serveur des souscriptions event-scoped)
  // ===========================================================================

  it("une modification d'un autre event n'entre pas dans le cache", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
      makeEventTodoRecord({ id: TODO_ID_3, eventId: EVENT_B, task: "B" }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.isRealtimeActive,
      "la souscription du scope est vivante",
    );
    expect(eventTodosStore.isRealtimeActive).toBe(true);
    expect(await db.eventTodos.get(TODO_ID_3)).toBeUndefined();

    // Mutation SSE de l'autre event : le filtre serveur la rejette.
    fake.emit(
      "event_todos",
      "update",
      makeEventTodoRecord({
        id: TODO_ID_3,
        eventId: EVENT_B,
        task: "B modifiée",
        updated: pbDate(T1),
      }),
    );
    // Contrôle positif : une mutation du même event est livrée.
    fake.emit(
      "event_todos",
      "create",
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_A,
        task: "Nouvelle A",
        updated: pbDate(T1),
      }),
    );
    await waitForCondition(
      async () => (await db.eventTodos.get(TODO_ID_2)) !== undefined,
      "la row du scope est miroitée",
    );

    expect(await db.eventTodos.get(TODO_ID_3)).toBeUndefined();
    expect(await db.eventTodos.get(TODO_ID_2)).toBeDefined();
  });

  it("une souscription rejetée reste déclarée et la réconciliation la rejoue", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [makeEventTodoRecord({ eventId: EVENT_A })]);

    const first = failFirstSubscription(fake, "event_todos");
    try {
      await eventTodosStore.initializeForEvent(EVENT_A);
      await waitForCondition(
        () => todoDeclarations().some((d) => d.state === "unacked"),
        "la souscription rejetée est enregistrée (unacked)",
      );
      // Rejet de protocole : la déclaration reste enregistrée (`unacked`),
      // mais le participant n'est pas vivant et l'erreur est exposée.
      expect(todoDeclarations().length).toBeGreaterThan(0);
      expect(todoLive()).toBe(false);
    } finally {
      first.restore();
    }

    // La réconciliation suivante re-soumet (aucun écouteur orphelin) et le
    // participant redevient vivant.
    await reconcileSessionRealtime();
    await waitForCondition(() => todoLive(), "le participant redevient vivant");
    expect(todoDeclarations().length).toBeGreaterThan(0);
    expect(todoLive()).toBe(true);

    // Le stub délivre le filtre du scope courant.
    fake.emit(
      "event_todos",
      "create",
      makeEventTodoRecord({
        id: "t13todo000000099",
        eventId: EVENT_A,
        updated: pbDate(T1),
      }),
    );
    await waitForCondition(
      async () => (await db.eventTodos.get("t13todo000000099")) !== undefined,
      "la row émise par le serveur est miroitée",
    );
    expect(await db.eventTodos.get("t13todo000000099")).toBeDefined();

    await resetSessionRealtime("logout");
    expect(eventTodosStore.isRealtimeActive).toBe(false);
    await eventTodosStore.purgeLocal();
    await eventTodosStore.initializeForEvent(EVENT_A);
    expect(eventTodosStore.isRealtimeActive).toBe(true);
  });

  it("changer d'event réabonne au filtre du nouvel event, sans doublon", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
      makeEventTodoRecord({ id: TODO_ID_3, eventId: EVENT_B }),
    ]);

    const calls: Array<string | undefined> = [];
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_todos") {
        const originalSubscribe = collection.subscribe.bind(collection);
        collection.subscribe = (topic, cb, options) => {
          calls.push(options?.filter);
          return originalSubscribe(topic, cb, options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await eventTodosStore.initializeForEvent(EVENT_A);
      await waitForCondition(
        () => calls.length === 1,
        "la souscription du scope A est posée",
      );
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: EVENT_A }),
      ]);

      await eventTodosStore.initializeForEvent(EVENT_B);
      await waitForCondition(
        () => calls.length === 2,
        "le réabonnement au scope B est posé",
      );
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: EVENT_A }),
        pb.filter("eventId = {:eventId}", { eventId: EVENT_B }),
      ]);
    } finally {
      fake.collection = originalCollection;
    }

    // L'ancien scope ne livre plus, le nouveau oui.
    fake.emit(
      "event_todos",
      "create",
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_A,
        updated: pbDate(T1),
      }),
    );
    fake.emit(
      "event_todos",
      "create",
      makeEventTodoRecord({
        id: "t13todo000000004",
        eventId: EVENT_B,
        updated: pbDate(T1),
      }),
    );
    await waitForCondition(
      async () => (await db.eventTodos.get("t13todo000000004")) !== undefined,
      "la row du nouveau scope est miroitée",
    );

    expect(await db.eventTodos.get(TODO_ID_2)).toBeUndefined();
    expect(await db.eventTodos.get("t13todo000000004")).toBeDefined();
  });

  it("deux initializeForEvent entrelacés : seule la dernière abonne son filtre", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
      makeEventTodoRecord({ id: TODO_ID_3, eventId: EVENT_B }),
    ]);

    const calls: Array<string | undefined> = [];
    const originalCollection = fake.collection;
    let releaseFirst!: () => void;
    let deferred = true;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "event_todos") return collection;
      const originalGetFullList = collection.getFullList.bind(collection);
      const originalSubscribe = collection.subscribe.bind(collection);
      collection.getFullList = (options) => {
        if (deferred && options?.filter?.includes(EVENT_A)) {
          deferred = false;
          return new Promise((resolve) => {
            releaseFirst = () => resolve(originalGetFullList(options));
          });
        }
        return originalGetFullList(options);
      };
      collection.subscribe = (topic, cb, options) => {
        calls.push(options?.filter);
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      const first = eventTodosStore.initializeForEvent(EVENT_A);
      await waitForTick(1);
      const second = eventTodosStore.initializeForEvent(EVENT_B);
      await second;
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: EVENT_B }),
      ]);

      releaseFirst();
      await first;
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: EVENT_B }),
      ]);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("une purge pendant une init en vol ne ré-arme ni l'event ni sa souscription", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
    ]);
    const calls: Array<string | undefined> = [];
    const originalCollection = fake.collection;
    let releaseFirst!: () => void;
    let deferred = true;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_todos") {
        const originalGetFullList = collection.getFullList.bind(collection);
        const originalSubscribe = collection.subscribe.bind(collection);
        collection.getFullList = (options) => {
          if (deferred && options?.filter?.includes(EVENT_A)) {
            deferred = false;
            return new Promise((resolve) => {
              releaseFirst = () => resolve(originalGetFullList(options));
            });
          }
          return originalGetFullList(options);
        };
        collection.subscribe = (topic, cb, options) => {
          calls.push(options?.filter);
          return originalSubscribe(topic, cb, options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      const first = eventTodosStore.initializeForEvent(EVENT_A);
      await waitForCondition(
        () => typeof releaseFirst === "function",
        "la première passe est bloquée dans son fetch",
      );
      await eventTodosStore.purgeLocal();
      releaseFirst();

      await expect(first).resolves.toBe("stale");
      expect(calls).toEqual([]);
      expect(eventTodosStore.error).toBeNull();
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("un échec de transition libère la garde (try/finally)", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_todos") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = (options) => {
          if (options?.filter?.includes(EVENT_A)) {
            throw new Error("fetch boom");
          }
          return originalGetFullList(options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await eventTodosStore.initializeForEvent(EVENT_A);
      expect(eventTodosStore.error).toContain("fetch boom");
    } finally {
      fake.collection = originalCollection;
    }

    await eventTodosStore.initializeForEvent(EVENT_A);
    expect(eventTodosStore.isRealtimeActive).toBe(true);
  });

  // ===========================================================================
  // CRÉATION
  // ===========================================================================

  it("addTodo crée une row PB, force locked=false, ignore l'id UI et mappe le retour", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);

    const created = await eventTodosStore.addTodo(
      EVENT_A,
      makeUiTodo({
        taskName: "Dresser les tables",
        assignedTo: [USER_ID],
      }),
    );
    await waitForCondition(
      () => eventTodosStore.todos.some((t) => t.id === created.id),
      "la row créée entre dans le store",
    );

    // L'id UI a été ignoré : PB a généré son propre id de row.
    expect(created.id).not.toBe("ui-nanoid-ignored");
    expect(created.taskName).toBe("Dresser les tables");
    expect(created.assignedTo).toEqual([USER_ID]);

    const server = currentFakePb().records("event_todos");
    expect(server).toHaveLength(1);
    const row = server[0] as EventTodoRecord;
    expect(row.id).toBe(created.id);
    expect(row.eventId).toBe(EVENT_A);
    expect(row.task).toBe("Dresser les tables");
    expect(row.assignedTo).toEqual([USER_ID]);
    expect(row.locked).toBe(false);

    // Le store expose la nouvelle row via le bridge Dexie.
    expect(eventTodosStore.todos.map((t) => t.id)).toContain(created.id);
  });

  it("addTodo écrit locked=false même si le payload UI n'en porte pas", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const created = await eventTodosStore.addTodo(EVENT_A, makeUiTodo());
    const server = currentFakePb().records("event_todos");
    expect((server[0] as EventTodoRecord).locked).toBe(false);
    expect(created).toBeDefined();
  });

  it("addTodos crée plusieurs rows en un seul batch", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);

    const created = await eventTodosStore.addTodos(EVENT_A, [
      makeUiTodo({ taskName: "Tâche 1" }),
      makeUiTodo({ taskName: "Tâche 2" }),
      makeUiTodo({ taskName: "Tâche 3" }),
    ]);
    await waitForCondition(
      () => currentFakePb().records("event_todos").length === 3,
      "les trois rows sont committées",
    );

    expect(created).toHaveLength(3);
    const server = currentFakePb().records("event_todos");
    expect(server).toHaveLength(3);
    expect(server.map((r) => r.task).sort()).toEqual([
      "Tâche 1",
      "Tâche 2",
      "Tâche 3",
    ]);
    expect(server.every((r) => r.locked === false)).toBe(true);
    expect(server.every((r) => r.eventId === EVENT_A)).toBe(true);
  });

  it("addTodos partiel : l'erreur porte le committé, le rejeu n'envoie que les manquants", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t18:todos:partial");
    const todos = Array.from({ length: PB_BATCH_MAX_REQUESTS + 5 }, (_, i) =>
      makeUiTodo({ taskName: `Tâche ${i}` }),
    );

    const batchSpy = failNthBatch(2, "event_todos", 0);
    const error = await eventTodosStore
      .addTodos(EVENT_A, todos, intent)
      .catch((err: unknown) => err);
    batchSpy.mockRestore();

    expect(error).toBeInstanceOf(PartialBatchError);
    expect(
      (error as PartialBatchError<EventTodoRecord[]>).committed,
    ).toHaveLength(PB_BATCH_MAX_REQUESTS);
    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS,
    );

    // Rejeu : seuls les 5 manquants sont envoyés, les 50 committés restent
    // tels quels.
    const retry = await eventTodosStore.addTodos(EVENT_A, todos, intent);
    expect(retry).toHaveLength(PB_BATCH_MAX_REQUESTS + 5);
    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS + 5,
    );
  });

  it("échec partiel puis rejeu depuis un autre événement : les clés ne sont pas réutilisées", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t18:todos:cross-event");
    const todos = Array.from({ length: PB_BATCH_MAX_REQUESTS + 5 }, (_, i) =>
      makeUiTodo({ taskName: `Tâche ${i}` }),
    );

    const batchSpy = failNthBatch(2, "event_todos", 0);
    const error = await eventTodosStore
      .addTodos(EVENT_A, todos, intent)
      .catch((err: unknown) => err);
    batchSpy.mockRestore();

    expect(error).toBeInstanceOf(PartialBatchError);
    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS,
    );

    await eventTodosStore.initializeForEvent(EVENT_B);
    const second = await eventTodosStore.addTodos(EVENT_B, todos, intent);

    expect(second).toHaveLength(todos.length);
    const rows = currentFakePb().records("event_todos");
    expect(rows.filter((r) => r.eventId === EVENT_A)).toHaveLength(
      PB_BATCH_MAX_REQUESTS,
    );
    expect(rows.filter((r) => r.eventId === EVENT_B)).toHaveLength(
      todos.length,
    );
  });

  it("échec partiel puis rejeu d'une sélection réduite ou réordonnée : les clés suivent la tâche", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t18:todos:selection");
    const todos = Array.from({ length: PB_BATCH_MAX_REQUESTS + 2 }, (_, i) =>
      makeUiTodo({ taskName: `Tâche ${i}` }),
    );

    const batchSpy = failNthBatch(2, "event_todos", 0);
    await eventTodosStore.addTodos(EVENT_A, todos, intent).catch(() => null);
    batchSpy.mockRestore();

    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS,
    );

    // Seules les deux tâches manquantes, dans l'ordre inverse : elles ne
    // prennent pas la clé des tâches déjà committées.
    const retry = await eventTodosStore.addTodos(
      EVENT_A,
      [todos[PB_BATCH_MAX_REQUESTS + 1], todos[PB_BATCH_MAX_REQUESTS]],
      intent,
    );
    expect(retry).toHaveLength(2);
    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS + 2,
    );

    // Rejeu complet réordonné : chaque clé retrouve sa row committée.
    const full = await eventTodosStore.addTodos(
      EVENT_A,
      [...todos].reverse(),
      intent,
    );
    expect(full).toHaveLength(todos.length);
    expect(currentFakePb().records("event_todos")).toHaveLength(
      PB_BATCH_MAX_REQUESTS + 2,
    );
  });

  it("pré-filtre de rejeu : une row étrangère sous la clé est réécrite, pas comptée", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t18:todos:foreign");
    const todo = makeUiTodo({ taskName: "Tâche étrangère" });
    const [slot] = intentSlots(EVENT_A, [
      JSON.stringify([todo.taskOn, todo.taskName]),
    ]);
    const key = intent.key(slot);

    await db.eventTodos.put(
      makeEventTodoRecord({
        id: key,
        eventId: EVENT_B,
        task: todo.taskName,
      }),
    );

    const created = await eventTodosStore.addTodos(EVENT_A, [todo], intent);

    expect(created).toHaveLength(1);
    const rows = currentFakePb().records("event_todos");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(key);
    expect(rows[0].eventId).toBe(EVENT_A);
  });

  it("réponse perdue d'un lot de tâches : la relecture rétablit les rows sans doublon", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t18:todos:lost-response");
    const todos = [
      makeUiTodo({ taskName: "Tâche A" }),
      makeUiTodo({ taskName: "Tâche B" }),
    ];

    const first = await eventTodosStore.addTodos(EVENT_A, todos, intent);
    // Le miroir local est perdu ; le serveur a committé le lot.
    await db.eventTodos.clear();

    const second = await eventTodosStore.addTodos(EVENT_A, todos, intent);

    expect(second.map((todo) => todo.id)).toEqual(first.map((todo) => todo.id));
    expect(currentFakePb().records("event_todos")).toHaveLength(2);
  });

  it("addTodos sur un tableau vide ne touche ni PB ni le store", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const result = await eventTodosStore.addTodos(EVENT_A, []);
    expect(result).toEqual([]);
    expect(currentFakePb().records("event_todos")).toHaveLength(0);
  });

  // ===========================================================================
  // IDEMPOTENCE — CLÉ D'INTENTION
  // ===========================================================================

  it("même intention resoumise après une réponse perdue : un seul record, le même id", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t17:todos:lost-response");
    const todo = makeUiTodo({ taskName: "Acheter du pain" });

    const first = await eventTodosStore.addTodo(EVENT_A, todo, intent);
    // Le SSE et la confirmation n'ont jamais atteint le cache local.
    await db.eventTodos.clear();

    const second = await eventTodosStore.addTodo(EVENT_A, todo, intent);
    await waitForCondition(
      async () => (await db.eventTodos.get(first.id)) !== undefined,
      "le record relu est remiroité",
    );

    expect(second.id).toBe(first.id);
    expect(currentFakePb().records("event_todos")).toHaveLength(1);
    // Le record relu est remiroité : la vue locale ne reste pas vide.
    expect(await db.eventTodos.get(first.id)).toBeDefined();
  });

  it("resoumission après rechargement : la clé persistée ne duplique pas", async () => {
    const scope = "t17:todos:reload";
    await eventTodosStore.initializeForEvent(EVENT_A);
    const todo = makeUiTodo({ taskName: "Dresser les tables" });

    const first = await eventTodosStore.addTodo(
      EVENT_A,
      todo,
      new IntentKey(scope, { persist: true }),
    );

    // Rechargement : la mémoire du composant est perdue, sessionStorage non.
    await eventTodosStore.destroy();
    await eventTodosStore.initializeForEvent(EVENT_A);

    const second = await eventTodosStore.addTodo(
      EVENT_A,
      todo,
      new IntentKey(scope, { persist: true }),
    );
    await waitForCondition(
      () => currentFakePb().records("event_todos").length === 1,
      "le rejeu n'a créé qu'une row",
    );

    expect(second.id).toBe(first.id);
    expect(currentFakePb().records("event_todos")).toHaveLength(1);
  });

  it("clé inconnue du serveur : l'erreur d'origine est relancée, rien n'est créé", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const fake = currentFakePb();
    const originalCollection = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const collection = originalCollection(name);
      if (name !== "event_todos") return collection;
      return {
        ...collection,
        create: async () => {
          throw new Error("network unreachable");
        },
      };
    });

    await expect(
      eventTodosStore.addTodo(
        EVENT_A,
        makeUiTodo({ taskName: "Jamais parti" }),
        new IntentKey("t17:todos:unknown"),
      ),
    ).rejects.toThrow("network unreachable");

    expect(currentFakePb().records("event_todos")).toHaveLength(0);
  });

  it("addTodos resoumis avec la même intention : le lot n'est pas dupliqué", async () => {
    await eventTodosStore.initializeForEvent(EVENT_A);
    const intent = new IntentKey("t17:todos:batch");
    const todos = [
      makeUiTodo({ taskName: "Tâche 1" }),
      makeUiTodo({ taskName: "Tâche 2" }),
    ];

    const first = await eventTodosStore.addTodos(EVENT_A, todos, intent);
    const second = await eventTodosStore.addTodos(EVENT_A, todos, intent);

    expect(second.map((todo) => todo.id)).toEqual(first.map((todo) => todo.id));
    expect(currentFakePb().records("event_todos")).toHaveLength(2);
  });

  // ===========================================================================
  // MISE À JOUR
  // ===========================================================================

  it("updateTodo patche la row PB (statut) et le store reflète le changement", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A, status: "todo" }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.status === "todo",
      "la row initiale est propagée",
    );
    expect(eventTodosStore.todos[0].status).toBe("todo");

    await eventTodosStore.updateTodo(EVENT_A, TODO_ID_1, { status: "done" });
    await waitForCondition(
      () => eventTodosStore.todos[0]?.status === "done",
      "le statut mis à jour est propagé",
    );

    const server = currentFakePb().records("event_todos");
    expect((server[0] as EventTodoRecord).status).toBe("done");
    expect(eventTodosStore.todos[0].status).toBe("done");
  });

  it("updateTodo pousse assignedTo en relation multi-valuée", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        assignedTo: [],
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForTick();

    await eventTodosStore.updateTodo(EVENT_A, TODO_ID_1, {
      assignedTo: [USER_ID],
    });
    await waitForCondition(
      () => eventTodosStore.todos[0]?.assignedTo?.includes(USER_ID) === true,
      "la relation assignée est propagée",
    );

    const server = currentFakePb().records("event_todos");
    expect((server[0] as EventTodoRecord).assignedTo).toEqual([USER_ID]);
    expect(eventTodosStore.todos[0].assignedTo).toEqual([USER_ID]);
  });

  it("updateTodo avec assignedTo vide efface la relation", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        assignedTo: [USER_ID],
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForTick();

    await eventTodosStore.updateTodo(EVENT_A, TODO_ID_1, { assignedTo: null });
    await waitForCondition(
      () => eventTodosStore.todos[0]?.assignedTo === null,
      "l'effacement de la relation est propagé",
    );

    const server = currentFakePb().records("event_todos");
    expect((server[0] as EventTodoRecord).assignedTo).toEqual([]);
    expect(eventTodosStore.todos[0].assignedTo).toBeNull();
  });

  // ===========================================================================
  // SUPPRESSION
  // ===========================================================================

  it("deleteTodo supprime la row PB et la retire du store", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
      makeEventTodoRecord({ id: TODO_ID_2, eventId: EVENT_A }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos.length === 2,
      "les deux rows du scope sont propagées",
    );
    expect(eventTodosStore.todos).toHaveLength(2);

    await eventTodosStore.deleteTodo(EVENT_A, TODO_ID_1);
    await waitForCondition(
      () =>
        eventTodosStore.todos.length === 1 &&
        eventTodosStore.todos[0]?.id === TODO_ID_2,
      "la suppression est propagée",
    );

    const server = currentFakePb().records("event_todos");
    expect(server.map((r) => r.id)).toEqual([TODO_ID_2]);
    expect(eventTodosStore.todos.map((t) => t.id)).toEqual([TODO_ID_2]);
  });

  // ===========================================================================
  // CURSEUR PAR SCOPE (delta de revalidation)
  // ===========================================================================

  it("syncRevalidate ramène les rows modifiées après le curseur du scope actif", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        task: "Initiale",
        updated: pbDate(T0),
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.taskName === "Initiale",
      "la row initiale est propagée",
    );
    expect(eventTodosStore.todos.map((t) => t.taskName)).toEqual(["Initiale"]);

    // Mutation serveur hors SSE (autre client) : row mise à jour après T0.
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        task: "Mise à jour distante",
        updated: pbDate(T1),
      }),
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_A,
        task: "Nouvelle distante",
        updated: pbDate(T1),
      }),
    ]);

    await eventTodosStore.syncRevalidate();
    await waitForCondition(
      () => eventTodosStore.todos.length === 2,
      "les rows du delta sont propagées",
    );

    expect(eventTodosStore.todos.map((t) => t.taskName).sort()).toEqual([
      "Mise à jour distante",
      "Nouvelle distante",
    ]);
  });

  it("syncRevalidate sans event actif est un no-op silencieux", async () => {
    await expect(eventTodosStore.syncRevalidate()).resolves.toBeUndefined();
  });

  it("le curseur est propre à chaque scope : le delta de B ne ramène pas les rows de A", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        task: "A initiale",
        updated: pbDate(T0),
      }),
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_B,
        task: "B initiale",
        updated: pbDate(T0),
      }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.id === TODO_ID_1,
      "le scope A initial est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.id)).toEqual([TODO_ID_1]);

    // Le scope B est initialisé après : son curseur démarre à T0.
    await eventTodosStore.initializeForEvent(EVENT_B);
    await waitForCondition(
      () => eventTodosStore.todos[0]?.id === TODO_ID_2,
      "le scope B initial est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.id)).toEqual([TODO_ID_2]);

    // Mutations distantes dans les deux events après T0.
    fake.seed("event_todos", [
      makeEventTodoRecord({
        id: TODO_ID_1,
        eventId: EVENT_A,
        task: "A distante",
        updated: pbDate(T1),
      }),
      makeEventTodoRecord({
        id: TODO_ID_2,
        eventId: EVENT_B,
        task: "B distante",
        updated: pbDate(T1),
      }),
      makeEventTodoRecord({
        id: TODO_ID_3,
        eventId: EVENT_A,
        task: "A nouvelle",
        updated: pbDate(T1),
      }),
    ]);

    // Revalidation sur B : le delta ne doit ramener que B.
    await eventTodosStore.syncRevalidate();
    await waitForCondition(
      () =>
        eventTodosStore.todos.length === 1 &&
        eventTodosStore.todos[0]?.taskName === "B distante",
      "le delta du scope B est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.taskName).sort()).toEqual([
      "B distante",
    ]);

    // Retour sur A : initializeForEvent recharge le scope A (rows A de T1).
    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos.length === 2,
      "le scope A rechargé est propagé",
    );
    expect(eventTodosStore.todos.map((t) => t.taskName).sort()).toEqual([
      "A distante",
      "A nouvelle",
    ]);
  });

  // ===========================================================================
  // NETTOYAGE
  // ===========================================================================

  it("purgeLocal vide le cache local et réinitialise le scope", async () => {
    const fake = currentFakePb();
    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
    ]);

    await eventTodosStore.initializeForEvent(EVENT_A);
    await waitForCondition(
      () => eventTodosStore.todos.length === 1,
      "le cache du scope est propagé",
    );
    expect(eventTodosStore.todos).toHaveLength(1);

    await eventTodosStore.purgeLocal();
    expect(eventTodosStore.todos).toEqual([]);
    expect(eventTodosStore.isInitialized).toBe(false);
    expect(await db.eventTodos.count()).toBe(0);
  });
});

/** Réseau coupé sur `event_todos` : chaque `getFullList` rejette. */
function rejectFetches(fakePb: FakePocketBase): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === "event_todos") {
      collection.getFullList = () =>
        Promise.reject(new TypeError("réseau indisponible"));
    }
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

/**
 * Verdict d'initialisation (ADR 0009 — init d'une page event) — le contrat consommé par les pages :
 * `ready` (réseau), `stale` (cache seul), `failed` (rien), et `retry` qui
 * rétablit sans navigation.
 */
describe("EventTodosStore — verdict d'initialisation (ADR 0009 — init d'une page event)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await resetSessionRealtime("logout");
    await clearDexie();
    await eventTodosStore.destroy();
  });

  afterEach(async () => {
    await eventTodosStore.destroy();
  });

  it("ready : le fetch réussi marque le périmètre", async () => {
    currentFakePb().seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
    ]);

    await expect(eventTodosStore.initializeForEvent(EVENT_A)).resolves.toBe(
      "ready",
    );
    await waitForCondition(
      () => eventTodosStore.count === 1 && eventTodosStore.isInitialized,
      "le périmètre ready est propagé",
    );
    expect(eventTodosStore.count).toBe(1);
    expect(eventTodosStore.isInitialized).toBe(true);
  });

  it("stale : le cache reste rendu quand le réseau échoue", async () => {
    await db.eventTodos.bulkPut([
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
    ]);
    const offline = rejectFetches(currentFakePb());
    try {
      await expect(eventTodosStore.initializeForEvent(EVENT_A)).resolves.toBe(
        "stale",
      );
      await waitForCondition(
        () => eventTodosStore.count === 1,
        "cache todos rendu sans réseau",
      );
      // Le réseau n'a pas abouti : le marqueur de store reste faux, mais la
      // page reçoit `stale` et affiche le cache.
      expect(eventTodosStore.isInitialized).toBe(false);
    } finally {
      offline.restore();
    }
  });

  it("une passe abandonnée rend stale sans erreur ni abonnement", async () => {
    const fake = currentFakePb();
    const calls: Array<string | undefined> = [];
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_todos") {
        const originalGetFullList = collection.getFullList.bind(collection);
        const originalSubscribe = collection.subscribe.bind(collection);
        collection.getFullList = async (options) => {
          const rows = await originalGetFullList(options);
          armIdentityBarrier();
          return rows;
        };
        collection.subscribe = (topic, cb, options) => {
          calls.push(options?.filter);
          return originalSubscribe(topic, cb, options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await expect(eventTodosStore.initializeForEvent(EVENT_A)).resolves.toBe(
        "stale",
      );
      expect(eventTodosStore.error).toBeNull();
      expect(eventTodosStore.isInitialized).toBe(false);
      expect(calls).toEqual([]);
    } finally {
      fake.collection = originalCollection;
      resetIdentityBarrier();
    }
  });

  it("failed : ni cache ni réseau, puis retry rétablit sans navigation", async () => {
    const fake = currentFakePb();
    const offline = rejectFetches(fake);
    try {
      await expect(eventTodosStore.initializeForEvent(EVENT_A)).resolves.toBe(
        "failed",
      );
      expect(eventTodosStore.count).toBe(0);
      expect(eventTodosStore.error).toBeTruthy();
    } finally {
      offline.restore();
    }

    fake.seed("event_todos", [
      makeEventTodoRecord({ id: TODO_ID_1, eventId: EVENT_A }),
    ]);
    await expect(eventTodosStore.retry(EVENT_A)).resolves.toBe("ready");
    await waitForCondition(
      () => eventTodosStore.count === 1,
      "row arrivée au retry",
    );
    expect(eventTodosStore.isInitialized).toBe(true);
  });
});
