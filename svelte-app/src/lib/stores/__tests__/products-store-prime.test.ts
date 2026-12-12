/**
 * @vitest-environment happy-dom
 */

/**
 * ProductsStore — prime du scope produits (ADR 0023 — propriété du scope produits).
 *
 * Le prime est une lecture seule best-effort : il remplit db.products pour les
 * vues dérivées de la page recettes, sans déclarer le périmètre au store. Les
 * tests ci-dessous pincent la frontière : une seule requête products, aucun
 * état de page, aucune écriture locale sur abandon/échec, et la réconciliation
 * consommée par la première passe exhaustive.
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
import type { FakePocketBase } from "./harness/stub-pb";
import { clearDexie, seedProductNeeds } from "./harness/seed-dexie";
import { waitForCondition } from "./harness/wait-for-condition";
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

const OTHER_EVENT_ID = "t12event00000002";
const GHOST_ID = "t12ghost0000001";
const GHOST2_ID = "t12ghost0000002";

/** Enregistre les filtres réellement passés au transport SSE. */
function recordSubscriptions(fake: FakePocketBase): {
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

describe("ProductsStore — prime du scope produits", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await productsStore.softReset();
    await clearDexie();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? makeEvent({ date: [TEST_DATE] }) : null,
    );
  });

  it("cache froid : remplit Dexie sans déclarer le périmètre au store", async () => {
    const fake = currentFakePb();
    // Cache d'une session antérieure : les rows existent, le store ne les a
    // jamais rendues (pas d'initialize, donc pas de liveQuery ni de dates).
    await db.products.put(makeProductRecord());
    fake.seed("products", [makeProductRecord()]);

    expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(false);
    expect(productsStore.dateStore.current).toEqual({ start: null, end: null });
    expect(productsStore.dateStore.dates).toEqual([]);

    await expect(productsStore.primeEventProducts(TEST_EVENT_ID)).resolves.toBe(
      undefined,
    );

    expect(fake.fetchCalls("products")).toHaveLength(1);
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeDefined();
    expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(false);
    expect(productsStore.currentMainId).toBeNull();
    expect(productsStore.dateStore.current).toEqual({ start: null, end: null });
    expect(productsStore.dateStore.dates).toEqual([]);
    expect(productsStore.error).toBeNull();
  });

  it("après initialize(eventId), un prime du même event est un no-op", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);
    await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
      "ready",
    );
    const before = fake.fetchCalls("products").length;

    await productsStore.primeEventProducts(TEST_EVENT_ID);

    expect(fake.fetchCalls("products")).toHaveLength(before);
  });

  it("deux appels concurrents partagent une seule requête", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    const gate = fake.deferFetch("products");

    const first = productsStore.primeEventProducts(TEST_EVENT_ID);
    const second = productsStore.primeEventProducts(TEST_EVENT_ID);
    await waitForCondition(
      () => fake.fetchCalls("products").length === 1,
      "premier fetch products parti",
    );
    gate.release();
    await Promise.all([first, second]);

    expect(fake.fetchCalls("products")).toHaveLength(1);
  });

  it("softReset puis prime relance une requête (aucun succès mémorisé)", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);

    await productsStore.primeEventProducts(TEST_EVENT_ID);
    expect(fake.fetchCalls("products")).toHaveLength(1);

    await productsStore.softReset();
    await productsStore.primeEventProducts(TEST_EVENT_ID);

    expect(fake.fetchCalls("products")).toHaveLength(2);
  });

  it("barrière d'identité pendant le prime : résout sans écrire, puis refetch possible", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    const gate = fake.deferFetch("products");

    const inFlight = productsStore.primeEventProducts(TEST_EVENT_ID);
    await waitForCondition(
      () => fake.fetchCalls("products").length === 1,
      "fetch products en vol",
    );

    // Transition d'identité entre la demande et l'écriture : la passe est
    // abandonnée par la lib, sans rejet artificiel vers l'appelant.
    armIdentityBarrier();
    gate.release();
    await expect(inFlight).resolves.toBeUndefined();

    expect(await db.products.count()).toBe(0);
    expect(productsStore.error).toBeNull();
    expect(fake.fetchCalls("products")).toHaveLength(1);

    await productsStore.primeEventProducts(TEST_EVENT_ID);
    expect(fake.fetchCalls("products")).toHaveLength(2);
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeDefined();
  });

  it("échec serveur : promesse résolue, error null, rien dans Dexie", async () => {
    const fake = currentFakePb();
    fake.failNextFetch("products", new Error("serveur indisponible"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(
        productsStore.primeEventProducts(TEST_EVENT_ID),
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }

    expect(productsStore.error).toBeNull();
    expect(await db.products.count()).toBe(0);
    expect(productsStore.hasDataFor(TEST_EVENT_ID)).toBe(false);
  });

  it("initialisé sur B : prime(A) ne touche ni B, ni ses dates, ni ses abonnements", async () => {
    const fake = currentFakePb();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === OTHER_EVENT_ID
        ? makeEvent({ id: OTHER_EVENT_ID, date: [TEST_DATE] })
        : null,
    );
    fake.seed("products", [makeProductRecord({ eventId: OTHER_EVENT_ID })]);
    fake.seed("purchases", [makePurchaseRecord({ eventId: OTHER_EVENT_ID })]);
    await seedProductNeeds([makeNeedRow({ mainId: OTHER_EVENT_ID })]);
    const subs = recordSubscriptions(fake);
    try {
      await expect(productsStore.initialize(OTHER_EVENT_ID)).resolves.toBe(
        "ready",
      );
      await waitForCondition(
        () => productsStore.hasDataFor(OTHER_EVENT_ID),
        "scope B rendu",
      );
      const datesBefore = productsStore.dateStore.current;
      const subscriptionsBefore = [...subs.calls];
      const fetchBefore = fake.fetchCalls("products").length;

      await productsStore.primeEventProducts(TEST_EVENT_ID);

      // Une seule passe supplémentaire, sur A ; le store reste possesseur de B.
      expect(fake.fetchCalls("products")).toHaveLength(fetchBefore + 1);
      expect(fake.fetchCalls("products").at(-1)?.filter).toContain(
        TEST_EVENT_ID,
      );
      expect(productsStore.hasDataFor(OTHER_EVENT_ID)).toBe(true);
      expect(productsStore.dateStore.current).toEqual(datesBefore);
      expect(subs.calls).toEqual(subscriptionsBefore);
    } finally {
      subs.restore();
    }
  });

  it("le premier prime exhaustif purge un fantôme ; l'initialize suivant (delta) ne le purge pas", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    await db.products.put(
      makeProductRecord({
        id: GHOST_ID,
        productName: "Fantôme",
        ingredientRef: "fantome",
      }),
    );

    await productsStore.primeEventProducts(TEST_EVENT_ID);

    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeDefined();
    expect(fake.fetchCalls("products")).toHaveLength(1);

    // Le curseur du scope est posé : la passe d'initialize suivante est un
    // delta, qui ne purge pas les lignes locales absentes de sa réponse.
    await seedProductNeeds([makeNeedRow()]);
    await db.products.put(
      makeProductRecord({
        id: GHOST2_ID,
        productName: "Fantôme 2",
        ingredientRef: "fantome2",
      }),
    );
    await expect(productsStore.initialize(TEST_EVENT_ID)).resolves.toBe(
      "ready",
    );

    expect(await db.products.get(GHOST2_ID)).toBeDefined();
    expect(fake.fetchCalls("products")).toHaveLength(2);
  });
});
