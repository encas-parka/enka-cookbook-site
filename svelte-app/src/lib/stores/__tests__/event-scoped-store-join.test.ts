/**
 * @vitest-environment happy-dom
 */

/**
 * Stores event-scoped — sérialisation de `syncRevalidate` par la file du
 * moteur (ADR 0008 — file sérialisée, remplace le join-in-flight).
 *
 * Un resync concurrent (orchestrateur + page event) ne doit ni skipper son
 * fetch ni l'annuler : chaque appel exécute sa propre passe, dans l'ordre de
 * la file. Contrats épinglés, par store :
 *  - un seul fetch de la collection est parti pendant que la première passe
 *    est en vol ;
 *  - aucun appel ne résout avant la fin de sa propre passe ;
 *  - la row rapportée par la première passe atterrit dans le store.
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
import { currentFakePb, pbDate } from "./harness/stub-pb";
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

describe("EventMaterielStore.syncRevalidate — file de fetch", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await eventMaterielStore.destroy();
  });

  it("deux appels concurrents exécutent deux passes sérialisées", async () => {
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
    const callsBefore = fakePb.fetchCalls("event_materiel").length;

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

    const gate = fakePb.deferFetch("event_materiel");
    let settled = 0;
    const first = eventMaterielStore.syncRevalidate().then(() => settled++);
    const second = eventMaterielStore.syncRevalidate().then(() => settled++);

    await waitForCondition(
      () => fakePb.fetchCalls("event_materiel").length === callsBefore + 1,
      "la première passe est partie",
    );
    await waitForTick(5);
    // La seconde passe attend la première : aucun chevauchement, aucune
    // résolution prématurée.
    expect(fakePb.fetchCalls("event_materiel")).toHaveLength(callsBefore + 1);
    expect(settled).toBe(0);

    gate.release();
    await Promise.all([first, second]);

    expect(fakePb.fetchCalls("event_materiel")).toHaveLength(callsBefore + 2);
    expect(settled).toBe(2);
    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.id === "t03evem00000002"),
      "la row rapportée par la passe apparaît dans les items",
    );
  });
});

describe("EventTodosStore.syncRevalidate — file de fetch", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await eventTodosStore.destroy();
  });

  it("deux appels concurrents exécutent deux passes sérialisées", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("event_todos", [
      makeEventTodoRecord({ id: "t03todo00000001", updated: T0 }),
    ]);
    await eventTodosStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);
    const callsBefore = fakePb.fetchCalls("event_todos").length;

    fakePb.putRecord(
      "event_todos",
      makeEventTodoRecord({
        id: "t03todo00000002",
        updated: T1,
        task: "Row manquée",
      }),
    );

    const gate = fakePb.deferFetch("event_todos");
    let settled = 0;
    const first = eventTodosStore.syncRevalidate().then(() => settled++);
    const second = eventTodosStore.syncRevalidate().then(() => settled++);

    await waitForCondition(
      () => fakePb.fetchCalls("event_todos").length === callsBefore + 1,
      "la première passe est partie",
    );
    await waitForTick(5);
    expect(fakePb.fetchCalls("event_todos")).toHaveLength(callsBefore + 1);
    expect(settled).toBe(0);

    gate.release();
    await Promise.all([first, second]);

    expect(fakePb.fetchCalls("event_todos")).toHaveLength(callsBefore + 2);
    expect(settled).toBe(2);
    await waitForCondition(
      () => eventTodosStore.todos.some((t) => t.id === "t03todo00000002"),
      "la row rapportée par la passe apparaît dans les todos",
    );
  });
});
