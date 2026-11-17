/**
 * @vitest-environment jsdom
 */

/**
 * EventsStore — l'observation Dexie est armée par `loadCache()`, jamais à
 * l'instanciation.
 *
 * Au boot, le store est instancié avant la purge d'identité ; un pont vivant
 * dès le constructeur exposerait les événements de l'identité précédente
 * (docs/svelte-app.md § Pattern store, ADR 0009 — observation Dexie avant le réseau). L'observation est
 * idempotente et `destroy()` la rend de nouveau armable.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userboot0000001",
    userName: "boot-user",
    userTeams: [],
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeEvent, T1 } from "./harness/fixtures";
import { EventsStore } from "$lib/stores/EventsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const USER_ID = "userboot0000001";
const OTHER_USER_ID = "userother000001";
const LEAKED_EVENT_ID = "eventboot000001";

function bootEvent(id: string, createdBy = USER_ID) {
  return makeEvent({
    id,
    createdBy,
    updated: pbDate(T1),
  });
}

describe("EventsStore — observation au boot", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await db.events.clear();
  });

  it("un store neuf ne lit pas le cache Dexie avant loadCache", async () => {
    // Cache laissé par une autre identité, avant la purge d'identité de
    // l'orchestrateur.
    await db.events.put(bootEvent(LEAKED_EVENT_ID, OTHER_USER_ID));
    await waitForTick(5);

    const store = new EventsStore();
    expect(store.events).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.events.length === 1,
      "loadCache arme l'observation du cache",
    );
    expect(store.getEventById(LEAKED_EVENT_ID)).toBeDefined();

    await store.destroy();
  });

  it("boot complet : purge → loadCache → syncInitial peuple la vue", async () => {
    const bootId = "eventboot000002";
    currentFakePb().seed("events", [bootEvent(bootId)]);

    const store = new EventsStore();
    await store.purgeLocal();
    await store.loadCache();
    await store.syncInitial();

    await waitForCondition(
      () => store.events.length === 1,
      "la vue est peuplée par la phase réseau du boot",
    );
    expect(store.getEventById(bootId)).toBeDefined();

    await store.destroy();
  });

  it("destroy rend l'observation de nouveau armable", async () => {
    await db.events.put(bootEvent(LEAKED_EVENT_ID, OTHER_USER_ID));

    const store = new EventsStore();
    await store.loadCache();
    await waitForCondition(
      () => store.events.length === 1,
      "première observation armée",
    );

    await store.destroy();
    expect(store.events).toEqual([]);

    await db.events.put(bootEvent(LEAKED_EVENT_ID, OTHER_USER_ID));
    expect(store.events).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.events.length === 1,
      "une nouvelle observation est armée après destroy",
    );

    await store.destroy();
  });
});
