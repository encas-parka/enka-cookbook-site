/**
 * @vitest-environment happy-dom
 */

/**
 * ProductsStore — invariant d'écriture des achats.
 *
 * Toute écriture non-`expense` et non-`deleted` doit porter au moins un
 * produit. Les seules exceptions légitimes sont les lignes `expense`
 * (`createExpense`, jambe facture de `createGroupPurchase`) et le statut
 * `deleted`. Sans ce garde-fou, un futur chemin d'écriture peut recréer
 * silencieusement l'angle mort des achats sans carte produit.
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
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import {
  makeEvent,
  makeProductRecord,
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
  TEST_PRODUCT2_ID,
} from "./harness/fixtures";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

describe("ProductsStore — invariant des écritures d'achat", () => {
  beforeEach(async () => {
    const fakePb = currentFakePb();
    fakePb.reset();
    await productsStore.softReset();
    await clearDexie();

    const event = makeEvent();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? event : null,
    );

    const products = [
      makeProductRecord(),
      makeProductRecord({
        id: TEST_PRODUCT2_ID,
        ingredientRef: "riz",
        productName: "Riz",
      }),
    ];
    await db.products.bulkPut(products);
    fakePb.seed("products", products);
    await productsStore.initialize(TEST_EVENT_ID);
    await waitForTick(5);
  });

  it("createPurchase écrit products: [productId] sur chaque quantité", async () => {
    await productsStore.createPurchase(
      TEST_PRODUCT_ID,
      [
        { q: 2, u: "kg" },
        { q: 3, u: "kg" },
      ],
      { status: "ordered" },
    );

    const records = currentFakePb().records("purchases");
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record.status).toBe("ordered");
      expect(record.products).toEqual([TEST_PRODUCT_ID]);
    }
  });

  it("createGroupPurchase écrit un produit par ligne et une expense sans produit", async () => {
    await productsStore.createGroupPurchase(
      [
        {
          productId: TEST_PRODUCT_ID,
          isSynced: true,
          missingQuantities: [{ q: 2, u: "kg" }],
        },
        {
          productId: TEST_PRODUCT2_ID,
          isSynced: true,
          missingQuantities: [{ q: 1, u: "kg" }],
        },
      ],
      {
        invoiceId: "FACTURE_TEST",
        invoiceTotal: 100,
        purchaseStatus: "ordered",
      },
    );

    const records = currentFakePb().records("purchases");
    const productLines = records.filter((r) => r.status !== "expense");
    const expenses = records.filter((r) => r.status === "expense");

    expect(productLines).toHaveLength(2);
    for (const line of productLines) {
      expect(line.products).toHaveLength(1);
      expect([TEST_PRODUCT_ID, TEST_PRODUCT2_ID]).toContain(
        (line.products as string[])[0],
      );
      expect(line.invoiceId).toBe("FACTURE_TEST");
    }

    expect(expenses).toHaveLength(1);
    expect(expenses[0].products).toEqual([]);
    expect(expenses[0].price).toBe(100);
    expect(expenses[0].invoiceTotal).toBe(100);
  });

  it("createExpense reste l'exception légitime : products vide et status expense", async () => {
    await productsStore.createExpense({ invoiceTotal: 42, notes: "test" });

    const records = currentFakePb().records("purchases");
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe("expense");
    expect(records[0].products).toEqual([]);
  });
});
