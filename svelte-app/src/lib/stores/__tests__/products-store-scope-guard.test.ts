/**
 * @vitest-environment happy-dom
 */

/**
 * ProductsStore — garde de transition de scope (ré-entrante).
 *
 * Deux `initialize` entrelacés ne doivent jamais aboutir à une souscription
 * sur l'ancien event (le fetch différé de la première se réveille après la
 * seconde), et un échec de transition libère la garde (`try/finally`) pour
 * que le ré-armement du scope courant fonctionne.
 */

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: vi.fn(),
    initialize: vi.fn(),
  });
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    syncReady: Promise.resolve(),
    getRecipeUpdatedAt: vi.fn(),
    getRecipesByUuidsBulk: vi.fn(async () => new Map()),
    getRecipeByUuid: vi.fn(async () => null),
  },
}));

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
import { currentFakePb } from "./harness/stub-pb";
import { clearDexie, seedProductNeeds } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import {
  makeEvent,
  makeNeedRow,
  makeProductRecord,
  makePurchaseRecord,
  TEST_DATE,
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
} from "./harness/fixtures";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import {
  armIdentityBarrier,
  pb,
  resetIdentityBarrier,
} from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";

const OTHER_EVENT_ID = "t12event00000002";

/** Enregistre les filtres réellement passés au transport SSE. */
function recordSubscriptions(fake: ReturnType<typeof currentFakePb>): {
  calls: Array<string | undefined>;
  restore(): void;
} {
  const originalCollection = fake.collection;
  const calls: Array<string | undefined> = [];
  fake.collection = function (name: string) {
    const collection = originalCollection.call(fake, name);
    if (name !== "products" && name !== "purchases") return collection;
    const originalSubscribe = collection.subscribe.bind(collection);
    collection.subscribe = (topic, cb, options) => {
      calls.push(options?.filter);
      return originalSubscribe(topic, cb, options);
    };
    return collection;
  } as typeof fake.collection;
  return {
    calls,
    restore: () => {
      fake.collection = originalCollection;
    },
  };
}

// Déclarations de session : vider le foyer entre deux cas.
beforeEach(async () => {
  await resetSessionRealtime("logout");
});

describe("ProductsStore — garde de transition de scope", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await productsStore.softReset();
    await clearDexie();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID
        ? makeEvent()
        : id === OTHER_EVENT_ID
          ? makeEvent({ id: OTHER_EVENT_ID })
          : null,
    );
  });

  it("deux initialize entrelacés : seule la dernière abonne son filtre", async () => {
    const fake = currentFakePb();
    const subs = recordSubscriptions(fake);
    const originalCollection = fake.collection;
    let releaseFirst!: () => void;
    let deferred = true;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "products") return collection;
      const originalGetFullList = collection.getFullList.bind(collection);
      collection.getFullList = (options) => {
        if (deferred && options?.filter?.includes(TEST_EVENT_ID)) {
          deferred = false;
          return new Promise((resolve) => {
            releaseFirst = () => resolve(originalGetFullList(options));
          });
        }
        return originalGetFullList(options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      const first = productsStore.initialize(TEST_EVENT_ID);
      await waitForTick(1);
      await productsStore.initialize(OTHER_EVENT_ID);
      // Les déclarations des deux collections partent sur des lots successifs.
      await waitForTick(1);
      const expected = pb.filter("eventId = {:eventId}", {
        eventId: OTHER_EVENT_ID,
      });
      // Une déclaration par collection concernée (products + purchases), au
      // filtre de la DERNIÈRE initialisation : la perte de l'une des deux
      // doit rougir ici.
      expect(subs.calls).toEqual([expected, expected]);

      // L'init dépassée se réveille : elle abandonne au lieu de ré-armer
      // l'ancien event.
      releaseFirst();
      await first;
      expect(subs.calls).toEqual([expected, expected]);
    } finally {
      fake.collection = originalCollection;
      subs.restore();
    }
  });

  it("un échec de transition libère la garde (try/finally)", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "products") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = (options) => {
          if (options?.filter?.includes(TEST_EVENT_ID)) {
            throw new Error("fetch boom");
          }
          return originalGetFullList(options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      const verdict = await productsStore.initialize(TEST_EVENT_ID);
      expect(verdict).toBe("failed");
      // Le verdict porte l'échec ; `#error` reste réservé aux pages non
      // rendables (ADR 0009 — canal par information).
      expect(productsStore.error).toBeNull();
    } finally {
      fake.collection = originalCollection;
    }

    await productsStore.initialize(TEST_EVENT_ID);
    expect(
      peekSessionRealtime()
        ?.diagnostics()
        .some((declaration) => declaration.topic.startsWith("products/")),
    ).toBe(true);
  });

  it("une passe abandonnée n'avance pas lastSync et n'est pas une panne réseau", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? makeEvent({ date: [TEST_DATE] }) : null,
    );
    await productsStore.initialize(TEST_EVENT_ID);
    const syncedAt = productsStore.lastSync;
    expect(syncedAt).not.toBeNull();
    // La vue est peuplée : l'abandon ne doit pas la déclarer périmée.
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID),
    ).not.toBeNull();

    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "products" || name === "purchases") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = async (options) => {
          const rows = await originalGetFullList(options);
          // Transition d'identité entre la réponse et l'écriture locale.
          armIdentityBarrier();
          return rows;
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      // Aucun rejet artificiel : la passe rend normalement, mais la fraîcheur
      // reste celle de la dernière passe complétée.
      await expect(productsStore.syncRevalidate()).resolves.toBeUndefined();
      expect(productsStore.lastSync).toBe(syncedAt);
      expect(productsStore.error).toBeNull();
    } finally {
      fake.collection = originalCollection;
      resetIdentityBarrier();
    }
  });
});
