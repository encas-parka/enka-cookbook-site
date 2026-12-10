/**
 * @vitest-environment happy-dom
 */

/**
 * ProductsStore reactivity — sync initiale → mutation réactive (port adapté pb-sync).
 *
 * Validates the basic reactive chain against the FAKE PocketBase transport:
 * a real `initialFetch` (delta cursor over PB-format dates) fills Dexie,
 * then a Dexie write propagates through `liveQuery` → `#onDataChange` →
 * `#productModels` → `getEnrichedProductById()`.
 *
 * Exercises:
 *  - fake-indexeddb (real Dexie) + real Svelte 5 reactivity (no mocking of
 *    the reactive layer — requires `conditions: ["browser"]` in vitest.config)
 *  - the fake PocketBase SDK (no network) with contract-faithful records
 *    (`PbDoc { id, created, updated }`, PB datetime `YYYY-MM-DD HH:mm:ss.SSSZ`)
 *  - mocked singleton stores (eventsStore, recipesStore, globalState)
 */

// Mocks MUST be declared before importing the store under test
// (Vitest hoists `vi.mock` calls to the top of the file).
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
    // Fixed value: a fresh timestamp per call would flip the meals hash
    // between initialize() and the first $effect run, triggering an
    // unwanted needs recalc that would overwrite the seeded productNeeds.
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
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { clearDexie, seedProductNeeds } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import { deferNextUpdate } from "./harness/defer-update";
import {
  makeEvent,
  makeNeedRow,
  makeProductRecord,
  makePurchaseRecord,
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
  TEST_PURCHASE_ID,
  T1,
} from "./harness/fixtures";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
  reconcileSessionRealtime,
} from "$lib/db-sync/session-realtime";

/** Déclarations de session d'une collection (topic préfixé). */
function declarationsFor(collection: string) {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) =>
        declaration.topic.startsWith(`${collection}/`),
      ) ?? []
  );
}

function liveFor(collection: string): boolean {
  const keys = declarationsFor(collection).map(
    (declaration) => declaration.key,
  );
  if (keys.length === 0) return false;
  return peekSessionRealtime()?.supervisor.liveFor(keys) ?? false;
}

/**
 * Fait rejeter toute souscription SSE de la collection tant que le patch est
 * en place — init hors-ligne dont chaque submit échoue, jusqu'au `restore()`.
 */
function failFirstSubscription(
  fakePb: ReturnType<typeof currentFakePb>,
  collectionName: string,
): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== collectionName) return collection;
    collection.subscribe = () =>
      Promise.reject(
        Object.assign(new Error("subscribe refused"), { status: 400 }),
      );
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

// Déclarations de session : vider le foyer entre deux cas (voir event-materiel).
beforeEach(async () => {
  await resetSessionRealtime("logout");
});

describe("ProductsStore — sync initiale + réactivité (pb-sync)", () => {
  beforeEach(async () => {
    const fakePb = currentFakePb();
    fakePb.reset();
    // softReset: in-memory store state + Dexie tables (products/purchases/productNeeds)
    await productsStore.softReset();
    await clearDexie();

    // Server-side data — flows into Dexie through the REAL initialFetch
    fakePb.seed("products", [makeProductRecord()]);
    fakePb.seed("purchases", [makePurchaseRecord()]);
    // Locally-computed needs — seeded so initialize() skips recalculation
    await seedProductNeeds([makeNeedRow()]);

    const event = makeEvent();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? event : null,
    );

    await productsStore.initialize(TEST_EVENT_ID);
    // Let the liveQuery fire and #onDataChange build the models
    await waitForTick(5);
  });

  it("initialFetch peuplé depuis le serveur PB → modèles enrichis réactifs", () => {
    const model = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(model).not.toBeNull();
    // Product record (PB) merged over the seeded need row → isSynced
    expect(model!.isSynced).toBe(true);
    expect(model!.productName).toBe("Eau");
    // The purchase synced from the fake PB server is attached
    expect(model!.purchases).toHaveLength(1);
    expect(model!.purchases[0].id).toBe("t12purchase0001");
  });

  it("une souscription products rejetée reste déclarée et la réconciliation la rejoue", async () => {
    const fakePb = currentFakePb();
    fakePb.reset();
    await productsStore.softReset();
    await clearDexie();
    fakePb.seed("products", [makeProductRecord()]);
    fakePb.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);

    const first = failFirstSubscription(fakePb, "products");
    try {
      await productsStore.initialize(TEST_EVENT_ID);
      await waitForTick(5);
    } finally {
      first.restore();
    }

    // Le refus porte sur le lot : les deux collections restent déclarées
    // (`unacked`), aucune n'est vivante — l'erreur est exposée côté products.
    expect(declarationsFor("products").length).toBeGreaterThan(0);
    expect(declarationsFor("purchases").length).toBeGreaterThan(0);
    expect(liveFor("products")).toBe(false);
    expect(liveFor("purchases")).toBe(false);

    await reconcileSessionRealtime();
    await waitForTick(2);
    expect(declarationsFor("products").length).toBeGreaterThan(0);
    expect(liveFor("products")).toBe(true);
    expect(liveFor("purchases")).toBe(true);

    // Un reset de session invalide la paire ; le ré-armement du store la
    // restaure.
    await resetSessionRealtime("logout");
    expect(declarationsFor("products")).toEqual([]);
    expect(declarationsFor("purchases")).toEqual([]);
    productsStore.reset();
    await productsStore.initialize(TEST_EVENT_ID);
    expect(declarationsFor("products").length).toBeGreaterThan(0);
    expect(declarationsFor("purchases").length).toBeGreaterThan(0);
  });

  it("écriture Dexie brute → liveQuery → modèle mis à jour (réactivité pure)", async () => {
    const before = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(before).not.toBeNull();
    expect(before!.purchases).toHaveLength(1);

    const newPurchase = makePurchaseRecord({
      id: "t12purchase0002",
      updated: pbDate(T1),
    });
    await db.purchases.put(newPurchase);
    await waitForTick(5);

    const after = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(after!.purchases).toHaveLength(2);
    expect(after!.purchases.map((p) => p.id)).toContain("t12purchase0002");
  });

  it("un update produit est visible avant la confirmation, sans toucher `updated`", async () => {
    const fakePb = currentFakePb();
    const before = productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!;
    const beforeUpdated = before.updated;
    const stored = await db.products.get(TEST_PRODUCT_ID);

    const held = deferNextUpdate(fakePb, "products");
    try {
      const pending = productsStore.updateProduct(TEST_PRODUCT_ID, {
        who: ["alice"],
      });
      await waitForCondition(
        () =>
          productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.who?.[0] ===
          "alice",
        "le modèle affiche la valeur optimiste",
      );

      const optimistic = await db.products.get(TEST_PRODUCT_ID);
      expect(optimistic?._rev).toBe(1);
      expect(optimistic?.updated).toBe(stored!.updated);
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );
      expect(held.payload).not.toHaveProperty("_rev");

      held.release();
      await expect(pending).resolves.toBe(TEST_PRODUCT_ID);
    } finally {
      held.restore();
    }

    // La confirmation serveur remplace l'état sans perdre la valeur affichée
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.updated !==
        beforeUpdated,
      "le modèle reçoit la confirmation serveur",
    );
    const confirmed = productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!;
    expect(confirmed.who).toEqual(["alice"]);
    expect(confirmed.updated).not.toBe(beforeUpdated);
  });

  it("un update d'achat est visible avant la confirmation (révision dans l'empreinte)", async () => {
    const fakePb = currentFakePb();
    const stored = await db.purchases.get(TEST_PURCHASE_ID);

    const held = deferNextUpdate(fakePb, "purchases");
    try {
      const pending = productsStore.updatePurchase(TEST_PURCHASE_ID, {
        quantity: 9,
      });
      await waitForCondition(
        () =>
          productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.purchases[0]
            ?.quantity === 9,
        "l'achat optimiste est visible dans le modèle",
      );

      const optimistic = await db.purchases.get(TEST_PURCHASE_ID);
      expect(optimistic?._rev).toBe(1);
      expect(optimistic?.updated).toBe(stored!.updated);
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );

      held.release();
      await pending;
    } finally {
      held.restore();
    }

    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.purchases[0]
        ?.quantity,
    ).toBe(9);
  });

  it("un rollback ramène le modèle à son état précédent", async () => {
    const fakePb = currentFakePb();
    const previousWho =
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.who;

    const held = deferNextUpdate(fakePb, "products");
    try {
      const pending = productsStore.updateProduct(TEST_PRODUCT_ID, {
        who: ["bob"],
      });
      const rejection = expect(pending).rejects.toMatchObject({ status: 403 });

      await waitForCondition(
        () =>
          productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.who?.[0] ===
          "bob",
        "le modèle affiche la valeur optimiste",
      );
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );

      held.reject(Object.assign(new Error("forbidden"), { status: 403 }));
      await rejection;
    } finally {
      held.restore();
    }

    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.who ===
        previousWho,
      "le modèle voit le rollback",
    );
    const restored = await db.products.get(TEST_PRODUCT_ID);
    expect(restored?._rev).toBeUndefined();
  });
});
