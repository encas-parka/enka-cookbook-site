/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielStore — l'observation Dexie est armée par `loadCache()`, jamais à
 * l'instanciation.
 *
 * Au boot, le store est instancié avant la purge d'identité ; une liveQuery
 * vivante dès le constructeur exposerait le matériel de l'identité précédente
 * (docs/svelte-app.md § Pattern store, ADR 0009 — observation Dexie avant le réseau). L'observation est
 * idempotente et `destroy()` la rend de nouveau armable.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { makeMaterielRecord } from "./harness/fixtures";
import { MaterielStore } from "$lib/stores/MaterielStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { db } from "$lib/db-sync/pb-sync";

const LEAKED_MATERIEL_ID = "materboot0000001";

describe("MaterielStore — observation au boot", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await resetSessionRealtime("logout");
    await clearDexie();
  });

  it("un store neuf ne lit pas le cache Dexie avant loadCache", async () => {
    // Cache laissé par un boot précédent, avant la purge d'identité.
    await db.materiels.put(makeMaterielRecord({ id: LEAKED_MATERIEL_ID }));
    await waitForTick(5);

    const store = new MaterielStore();
    expect(store.materiels).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.materiels.length === 1,
      "loadCache arme l'observation du cache",
    );
    expect(store.materiels[0]?.id).toBe(LEAKED_MATERIEL_ID);

    await store.destroy();
  });

  it("boot complet : purge → loadCache → syncInitial peuple la vue", async () => {
    const bootId = "materboot0000002";
    currentFakePb().seed("materiel", [makeMaterielRecord({ id: bootId })]);

    const store = new MaterielStore();
    await store.purgeLocal();
    await store.loadCache();
    await store.syncInitial();

    await waitForCondition(
      () => store.materiels.length === 1,
      "la vue est peuplée par la phase réseau du boot",
    );
    expect(store.materiels[0]?.id).toBe(bootId);

    await store.destroy();
  });

  it("destroy rend l'observation de nouveau armable", async () => {
    await db.materiels.put(makeMaterielRecord({ id: LEAKED_MATERIEL_ID }));

    const store = new MaterielStore();
    await store.loadCache();
    await waitForCondition(
      () => store.materiels.length === 1,
      "première observation armée",
    );

    await store.destroy();
    expect(store.materiels).toEqual([]);

    await db.materiels.put(makeMaterielRecord({ id: LEAKED_MATERIEL_ID }));
    expect(store.materiels).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.materiels.length === 1,
      "une nouvelle observation est armée après destroy",
    );

    await store.destroy();
  });

  it("loadCache pose isInitialized et arme l'observation sans réseau", async () => {
    await db.materiels.put(makeMaterielRecord({ id: LEAKED_MATERIEL_ID }));
    const store = new MaterielStore();
    expect(store.isInitialized).toBe(false);

    await store.loadCache();

    expect(store.isInitialized).toBe(true);
    await waitForCondition(
      () => store.materiels.length === 1,
      "l'observation armée lit le cache Dexie",
    );
    expect(currentFakePb().fetchCalls("materiel")).toHaveLength(0);
    expect(currentFakePb().fetchCalls("materiel_loan")).toHaveLength(0);

    await store.destroy();
  });

  it("loadCache sans userId : isInitialized true, observation armée, aucun fetch", async () => {
    const state = globalState as unknown as {
      userId: string | null;
      isAuthenticated: boolean;
    };
    const previousUserId = state.userId;
    const previousAuth = state.isAuthenticated;
    state.userId = null;
    state.isAuthenticated = false;
    try {
      await db.materiels.put(makeMaterielRecord({ id: LEAKED_MATERIEL_ID }));
      const store = new MaterielStore();

      await store.loadCache();

      expect(store.isInitialized).toBe(true);
      await waitForCondition(
        () => store.materiels.length === 1,
        "l'observation reste armée sans userId",
      );
      expect(currentFakePb().fetchCalls("materiel")).toHaveLength(0);
      expect(currentFakePb().fetchCalls("materiel_loan")).toHaveLength(0);

      await store.destroy();
    } finally {
      state.userId = previousUserId;
      state.isAuthenticated = previousAuth;
    }
  });

  it("purgeLocal et destroy remettent isInitialized à false", async () => {
    const store = new MaterielStore();
    await store.loadCache();
    expect(store.isInitialized).toBe(true);

    await store.purgeLocal();
    expect(store.isInitialized).toBe(false);

    await store.loadCache();
    expect(store.isInitialized).toBe(true);

    await store.destroy();
    expect(store.isInitialized).toBe(false);
  });
});
