/**
 * @vitest-environment jsdom
 */

/**
 * Stores event-scoped — join-in-flight de `syncRevalidate` (ADR 0005 §4).
 *
 * Un resync concurrent (orchestrateur + page event) doit JOINDRE le fetch en
 * vol, jamais skipper : sinon l'appelant conclut `connected` alors que le
 * fetch qu'il représente n'a pas tourné. Contrats épinglés, par store :
 *  - deux appels concurrents ne déclenchent qu'un seul fetch ;
 *  - aucun appel ne résout avant la fin réelle du fetch ;
 *  - le résultat du resync reflète les rows rapportées par ce fetch.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate, type FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeEventMaterielRecord,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
} from "./harness/fixtures";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
import type { EventTodoRecord } from "$lib/types/pb";

const T0 = pbDate(new Date("2026-06-08T10:00:00.000Z"));
const T1 = pbDate(new Date("2026-06-08T11:30:00.000Z"));

function makeEventTodoRecord(
  overrides: Partial<EventTodoRecord> = {},
): EventTodoRecord {
  return {
    id: "t03todo00000001",
    created: T0,
    updated: T0,
    eventId: TEST_EVENT_ID,
    task: "Préparer la salle",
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
 * Retarde le prochain `getFullList` d'une collection : l'appelant garde la
 * main sur `release()` pour observer l'état « fetch en vol ».
 */
function gateCollectionFetch(
  fakePb: FakePocketBase,
  collectionName: string,
): { release: () => void; fetches: () => number; restore: () => void } {
  const originalCollection = fakePb.collection;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;

  // Remplacement direct (pas `vi.spyOn`) : le mock doit appeler la méthode
  // d'origine, qu'un spy sur la même propriété ré-acheminerait vers lui-même.
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== collectionName) return collection;
    const originalGetFullList = collection.getFullList.bind(collection);
    collection.getFullList = async (options) => {
      count++;
      await gate;
      return originalGetFullList(options);
    };
    return collection;
  } as typeof fakePb.collection;

  return {
    release: () => release(),
    fetches: () => count,
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

describe("EventMaterielStore.syncRevalidate — join-in-flight", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await eventMaterielStore.destroy();
  });

  it("deux appels concurrents partagent le fetch en vol et résolvent avec lui", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);

    // Row arrivée pendant la coupure, rapportée seulement par le fetch delta.
    fakePb.putRecord(
      "event_materiel",
      makeEventMaterielRecord({
        id: "t03evem00000002",
        eventId: TEST_EVENT_ID,
        updated: T1,
        name: "Row manquée",
      }),
    );

    const gate = gateCollectionFetch(fakePb, "event_materiel");
    let settled = 0;
    const first = eventMaterielStore.syncRevalidate().then(() => settled++);
    const second = eventMaterielStore.syncRevalidate().then(() => settled++);

    await waitForTick(5);
    // Un seul fetch, et aucun appelant n'a reçu de résolution prématurée.
    expect(gate.fetches()).toBe(1);
    expect(settled).toBe(0);

    gate.release();
    await Promise.all([first, second]);

    expect(gate.fetches()).toBe(1);
    expect(settled).toBe(2);
    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.id === "t03evem00000002"),
      "la row rapportée par le fetch joint apparaît dans les items",
    );
    gate.restore();
  });
});

describe("EventTodosStore.syncRevalidate — join-in-flight", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await eventTodosStore.destroy();
  });

  it("deux appels concurrents partagent le fetch en vol et résolvent avec lui", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("event_todos", [
      makeEventTodoRecord({ id: "t03todo00000001", updated: T0 }),
    ]);
    await eventTodosStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);

    fakePb.putRecord(
      "event_todos",
      makeEventTodoRecord({
        id: "t03todo00000002",
        updated: T1,
        task: "Row manquée",
      }),
    );

    const gate = gateCollectionFetch(fakePb, "event_todos");
    let settled = 0;
    const first = eventTodosStore.syncRevalidate().then(() => settled++);
    const second = eventTodosStore.syncRevalidate().then(() => settled++);

    await waitForTick(5);
    expect(gate.fetches()).toBe(1);
    expect(settled).toBe(0);

    gate.release();
    await Promise.all([first, second]);

    expect(gate.fetches()).toBe(1);
    expect(settled).toBe(2);
    await waitForCondition(
      () => eventTodosStore.todos.some((t) => t.id === "t03todo00000002"),
      "la row rapportée par le fetch joint apparaît dans les todos",
    );
    gate.restore();
  });
});
