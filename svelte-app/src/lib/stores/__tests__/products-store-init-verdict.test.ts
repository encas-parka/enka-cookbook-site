/**
 * @vitest-environment happy-dom
 */

/**
 * ProductsStore — verdict d'initialisation (ADR 0009 — init d'une page event) et cache-first.
 *
 * Le liveQuery du périmètre est ouvert AVANT le fetch : du cache présent rend
 * `stale` quand le réseau échoue (la page reste utilisable), `failed` exige
 * l'absence des trois sources (produits, achats, besoins), et `retry` relance
 * la passe et rétablit sans navigation.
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

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import type { FakePocketBase } from "./harness/stub-pb";
import { clearDexie, seedProductNeeds } from "./harness/seed-dexie";
import { waitForCondition } from "./harness/wait-for-condition";
import { useFixtureClock } from "./harness/fixture-clock";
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
  db,
  resetIdentityBarrier,
} from "$lib/db-sync/pb-sync";

/** Au moins un produit groupé — la vue que rend la page, pas seulement le cache. */
function groupedIds(): string[] {
  return Object.values(productsStore.groupedProducts)
    .flat()
    .map((model) => model.data.id);
}

/** Réseau coupé sur les deux collections du store : `getFullList` rejette. */
function rejectProductFetches(fakePb: FakePocketBase): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === "products" || name === "purchases") {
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

describe("ProductsStore — verdict d'initialisation (ADR 0009 — init d'une page event)", () => {
  beforeEach(async () => {
    useFixtureClock();
    currentFakePb().reset();
    await productsStore.softReset();
    await clearDexie();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? makeEvent({ date: [TEST_DATE] }) : null,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ready : le fetch réussi marque le périmètre", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);

    await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
      "ready",
    );
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID),
    ).not.toBeNull();
    expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(true);
  });

  it("stale : le cache Dexie reste rendu quand le réseau échoue", async () => {
    // Cache d'un boot précédent, aucune donnée côté faux serveur.
    await db.products.bulkPut([makeProductRecord()]);
    await seedProductNeeds([makeNeedRow()]);
    const offline = rejectProductFetches(currentFakePb());
    try {
      await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
        "stale",
      );
      await waitForCondition(
        () => groupedIds().includes(TEST_PRODUCT_ID),
        "cache produits groupé sans réseau",
      );
      expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(true);
      // L'échec de transport n'est pas un état de page (ADR 0009 — canal par information).
      expect(productsStore.error).toBeNull();
      expect(productsStore.loading).toBe(false);
    } finally {
      offline.restore();
    }
  });

  it("failed : ni cache ni réseau, puis retry rétablit sans navigation", async () => {
    const fake = currentFakePb();
    const offline = rejectProductFetches(fake);
    try {
      await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
        "failed",
      );
      expect(productsStore.getEnrichedProductById(TEST_PRODUCT_ID)).toBeNull();
      expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(false);
      // La plage est posée dès la résolution de l'événement : un échec réseau
      // ne laisse pas le store sans dates.
      expect(productsStore.dateRange).toEqual({
        start: TEST_DATE,
        end: TEST_DATE,
      });
      expect(groupedIds()).toEqual([]);
      expect(productsStore.loading).toBe(false);
      expect(productsStore.syncing).toBe(false);
      // Le verdict `failed` porte l'échec, pas `#error`.
      expect(productsStore.error).toBeNull();
    } finally {
      offline.restore();
    }

    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);
    await expect(productsStore.retry(TEST_EVENT_ID)).resolves.toBe("ready");
    await waitForCondition(
      () => productsStore.getEnrichedProductById(TEST_PRODUCT_ID) !== null,
      "produit arrivé au retry",
    );
    expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(true);
    // Le verdict est le seul canal ; `#error` reste hors contrat.
    expect(productsStore.error).toBeNull();
  });

  it("une passe abandonnée rend stale sans lastSync ni erreur", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "products" || name === "purchases") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = async (options) => {
          const rows = await originalGetFullList(options);
          armIdentityBarrier();
          return rows;
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
        "stale",
      );
      // Un abandon n'est ni un succès (lastSync avancé) ni une panne (#error).
      expect(productsStore.lastSync).toBeNull();
      expect(productsStore.syncing).toBe(false);
      expect(productsStore.error).toBeNull();
      expect(groupedIds()).toEqual([]);
    } finally {
      fake.collection = originalCollection;
      resetIdentityBarrier();
    }
  });
});
