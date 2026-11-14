/**
 * @vitest-environment jsdom
 */

/**
 * pb-sync delta & realtime — server-driven reactivity through the fake PB.
 *
 * These tests pin the PocketBase wire contract that the scoped cursor
 * (Étape 3 du portage) relies on:
 *  - records are `PbDoc { id, created, updated }`, dates in PB format
 *    `YYYY-MM-DD HH:mm:ss.SSSZ` (space, no `T`)
 *  - the delta filter `updated >= {:since}` is evaluated LEXICALLY
 *    server-side — a mutation only reaches Dexie when its PB datetime
 *    string sorts strictly after the local maximum
 *  - SSE realtime events (`{ action, record }`) land in Dexie through the
 *    real `subscribe()` handler and propagate reactively to the store
 *  - `collection.create()` stamps PB-format datetimes server-side and
 *    mirrors the confirmed record into Dexie
 */

// Mocks MUST be declared before importing the store under test.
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
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { clearDexie, seedProductNeeds } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeEvent,
  makeNeedRow,
  makeProductRecord,
  makePurchaseRecord,
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
  T0,
  T1,
} from "./harness/fixtures";
import type { DeletionRecord } from "$lib/db-sync/aw-db";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";

/**
 * The GlobalState mock replaces a getter-only `userId` — the runtime mock is
 * a plain mutable object, only the (real) type is read-only.
 */
const setMockUserId = (id: string) => {
  (globalState as { userId: string }).userId = id;
};
import { db } from "$lib/db-sync/pb-sync";

describe("pb-sync — delta fetch et realtime via le serveur PB simulé", () => {
  beforeEach(async () => {
    const fakePb = currentFakePb();
    fakePb.reset();
    await productsStore.softReset();
    await clearDexie();

    fakePb.seed("products", [makeProductRecord()]);
    fakePb.seed("purchases", [makePurchaseRecord()]);
    await seedProductNeeds([makeNeedRow()]);

    const event = makeEvent();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID ? event : null,
    );

    await productsStore.initialize(TEST_EVENT_ID);
    await waitForTick(5); // amorçage : le bridge publie l'état initial
  });

  it("mutation serveur (updated bumpé) → delta initialFetch → store mis à jour", async () => {
    // Sanity: pre-sync state
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Eau");

    // Server-side mutation with a STRICTLY GREATER PB datetime — the delta
    // cursor (`updated >= since`, lexical) must pick it up.
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Eau minérale", updated: pbDate(T1) }),
    );

    await productsStore.syncRevalidate();
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.productName ===
        "Eau minérale",
      "le delta est propagé au store",
    );

    const model = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(model!.productName).toBe("Eau minérale");
  });

  it("mutation serveur SANS bump updated → delta ne ramène rien (curseur lexical)", async () => {
    // Remote edit with an updated string STRICTLY BEFORE the local max:
    // a real PB server never returns it for `updated >= since` — the fake
    // must behave the same, otherwise the tests lie about the cursor.
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Hors curseur" }),
    );

    await productsStore.syncRevalidate();
    await waitForTick(5); // observation bornée : le delta ne doit rien ramener

    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Eau");
  });

  it("événement realtime (SSE simulé) → Dexie → store réactif", async () => {
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.purchases,
    ).toHaveLength(1);

    const emitted = makePurchaseRecord({
      id: "t12purchase0003",
      updated: pbDate(T1),
    });
    currentFakePb().emit("purchases", "create", emitted);
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.purchases
          .length === 2,
      "la livraison realtime est propagée au store",
    );

    const model = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(model!.purchases).toHaveLength(2);
    expect(model!.purchases.map((p) => p.id)).toContain("t12purchase0003");
    // The realtime handler mirrored the record into Dexie
    expect(await db.purchases.get("t12purchase0003")).not.toBeUndefined();
  });

  it("livraison SSE strictement plus ancienne que le cache → ignorée", async () => {
    // Réponse capturée avant une écriture confirmée (updated T0 en cache) :
    // elle arrive après, et ne doit pas faire régresser la ligne.
    currentFakePb().emit(
      "products",
      "update",
      makeProductRecord({
        productName: "Périmé",
        updated: pbDate(new Date("2026-06-08T09:00:00.000Z")),
      }),
    );
    await waitForTick(5); // observation bornée : la livraison périmée est ignorée

    expect((await db.products.get(TEST_PRODUCT_ID))!.productName).toBe("Eau");
  });

  it("réponse de delta plus ancienne que l'écriture locale → ignorée", async () => {
    // Écriture confirmée localement (T1) ; le serveur renvoie encore la
    // version T0 du record, que le delta `>= T0` ramène (frontière).
    await db.products.update(TEST_PRODUCT_ID, {
      updated: pbDate(T1),
      productName: "Écriture locale",
    });
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Vieilli", updated: pbDate(T0) }),
    );

    await productsStore.syncRevalidate();
    await waitForTick(5); // observation bornée : le delta périmé est ignoré

    expect((await db.products.get(TEST_PRODUCT_ID))!.productName).toBe(
      "Écriture locale",
    );
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Écriture locale");
  });

  it("réponse de delta de même `updated` → écrite (rejeu de frontière)", async () => {
    // Le cache local porte déjà T0 (seed) et le curseur aussi : le delta
    // ramène le record frontière, dont l'égalité doit être écrite — sinon
    // une mutation à la même milliseconde serait perdue.
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Égalité" }),
    );

    await productsStore.syncRevalidate();
    await waitForCondition(
      async () =>
        (await db.products.get(TEST_PRODUCT_ID))?.productName === "Égalité",
      "le record frontière est écrit",
    );

    expect((await db.products.get(TEST_PRODUCT_ID))!.productName).toBe(
      "Égalité",
    );
  });

  it("tombstone locale gagnante — la réponse en vol ne réinsère pas la ligne", async () => {
    const stone: DeletionRecord = {
      id: "t12tombstone001",
      created: pbDate(T0),
      updated: pbDate(T0),
      targetCollection: "products",
      targetId: TEST_PRODUCT_ID,
    };
    // Effet du drain : la cible a été purgée, la tombstone reste en miroir.
    await db.products.delete(TEST_PRODUCT_ID);
    await db.deletions.put(stone);

    // Réponse capturée avant la suppression : elle atterrit après elle.
    currentFakePb().putRecord(
      "products",
      makeProductRecord({
        productName: "Ressuscité",
        updated: pbDate(T1),
      }),
    );
    await productsStore.syncRevalidate();
    await waitForTick(5); // observation bornée : la ligne ne doit pas resurgir

    expect(await db.products.get(TEST_PRODUCT_ID)).toBeUndefined();
    // Le miroir conserve la tombstone : le drain suivant la retrouve.
    expect(await db.deletions.get(stone.id)).toBeDefined();
  });

  it("une modification d'un autre event n'entre pas dans le cache (filtre serveur)", async () => {
    const otherEventId = "t12event00000002";
    currentFakePb().emit(
      "purchases",
      "create",
      makePurchaseRecord({
        id: "t12purchase0009",
        eventId: otherEventId,
        updated: pbDate(T1),
      }),
    );
    await waitForTick(5); // observation bornée : le filtre serveur rejette l'autre scope

    expect(await db.purchases.get("t12purchase0009")).toBeUndefined();
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.purchases,
    ).toHaveLength(1);
  });

  it("changer d'event réabonne les deux collections au filtre du nouvel event", async () => {
    const otherEventId = "t12event00000002";
    const otherProductId = "pain_t12test0001";
    const otherPurchaseId = "t12purchase0002";

    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === TEST_EVENT_ID
        ? makeEvent()
        : id === otherEventId
          ? makeEvent({ id: otherEventId })
          : null,
    );
    currentFakePb().seed("products", [
      makeProductRecord(),
      makeProductRecord({
        id: otherProductId,
        eventId: otherEventId,
        productName: "Pain",
      }),
    ]);
    currentFakePb().seed("purchases", [
      makePurchaseRecord(),
      makePurchaseRecord({
        id: otherPurchaseId,
        eventId: otherEventId,
        products: [otherProductId],
      }),
    ]);

    await productsStore.initialize(otherEventId);
    await waitForTick(5); // laisse les souscriptions du nouveau scope s'enregistrer

    // Mutation de l'ancien scope : rejetée par le filtre serveur.
    currentFakePb().emit(
      "purchases",
      "create",
      makePurchaseRecord({
        id: "t12purchase0010",
        eventId: TEST_EVENT_ID,
        updated: pbDate(T1),
      }),
    );
    // Mutation du scope courant : livrée.
    currentFakePb().emit(
      "purchases",
      "create",
      makePurchaseRecord({
        id: "t12purchase0011",
        eventId: otherEventId,
        products: [otherProductId],
        updated: pbDate(T1),
      }),
    );
    await waitForCondition(
      async () => (await db.purchases.get("t12purchase0011")) !== undefined,
      "la mutation du scope courant est miroitée",
    );

    expect(await db.purchases.get("t12purchase0010")).toBeUndefined();
    expect(await db.purchases.get("t12purchase0011")).toBeDefined();
  });

  it("createPurchase → create() PB → dates système au format PB + miroir Dexie", async () => {
    await productsStore.createPurchase(TEST_PRODUCT_ID, [{ q: 3, u: "l" }], {});
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.purchases
          .length >= 2,
      "l'achat créé est propagé au store",
    );

    // Server side: the fake stamped native PB system fields
    const serverRecords = currentFakePb().records("purchases");
    const created = serverRecords.find(
      (r) =>
        (r.products as string[] | null)?.includes(TEST_PRODUCT_ID) &&
        r.quantity === 3,
    );
    expect(created).toBeDefined();
    expect(typeof created!.created).toBe("string");
    expect(created!.created).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(created!.updated).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );

    // Dexie mirror (optimistic confirm) + reactive propagation
    const local = await db.purchases.get(created!.id);
    expect(local).toBeDefined();
    expect(local!.updated).toBe(created!.updated);
    const model = productsStore.getEnrichedProductById(TEST_PRODUCT_ID);
    expect(model!.purchases.length).toBeGreaterThanOrEqual(2);
  });

  it("syncRevalidate() ne toggle pas #loading (revalidation silencieuse)", async () => {
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Silencieux", updated: pbDate(T1) }),
    );

    expect(productsStore.loading).toBe(false);
    const pending = productsStore.syncRevalidate();
    expect(productsStore.loading).toBe(false); // pendant le fetch
    await pending;
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.productName ===
        "Silencieux",
      "la revalidation silencieuse est propagée",
    );
    expect(productsStore.loading).toBe(false); // après

    // ...et la revalidation a bien livré la donnée
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Silencieux");
  });

  it("syncInitial() toggle #loading (premier chargement)", async () => {
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Avec loading", updated: pbDate(T1) }),
    );

    const pending = productsStore.syncInitial();
    // runWithLoading pose #loading = true de façon synchrone
    expect(productsStore.loading).toBe(true);
    await pending;
    await waitForCondition(
      () =>
        productsStore.getEnrichedProductById(TEST_PRODUCT_ID)?.productName ===
        "Avec loading",
      "le chargement initial est propagé",
    );
    expect(productsStore.loading).toBe(false); // finally
    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Avec loading");
  });

  it("syncRevalidate() concurrent → deux passes sérialisées (aucun fetch annulé)", async () => {
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Garde", updated: pbDate(T1) }),
    );
    const fakePb = currentFakePb();
    const gate = fakePb.deferFetch("products");
    const callsBefore = fakePb.fetchCalls("products").length;

    const first = productsStore.syncRevalidate();
    const second = productsStore.syncRevalidate();
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === callsBefore + 1,
      "la première passe est partie",
    );
    await waitForTick(5);
    // Seule la première passe a interrogé products : la seconde est en file.
    expect(fakePb.fetchCalls("products")).toHaveLength(callsBefore + 1);

    gate.release();
    await Promise.all([first, second]);
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === callsBefore + 2,
      "la seconde passe est partie",
    );
    // Chaque appel exécute sa passe : aucun n'est joint ni annulé.
    expect(fakePb.fetchCalls("products")).toHaveLength(callsBefore + 2);

    expect(
      productsStore.getEnrichedProductById(TEST_PRODUCT_ID)!.productName,
    ).toBe("Garde");
  });

  it("logout en vol → résultat discardé (lastSync non avancé)", async () => {
    currentFakePb().putRecord(
      "products",
      makeProductRecord({ productName: "Discard", updated: pbDate(T1) }),
    );
    const fakePb = currentFakePb();
    const gate = fakePb.deferFetch("products");
    const lastSyncBefore = productsStore.lastSync;
    const callsBefore = fakePb.fetchCalls("products").length;

    const pending = productsStore.syncRevalidate();
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === callsBefore + 1,
      "la passe est partie",
    );

    // Un autre utilisateur prend le relais pendant que le fetch est en vol.
    setMockUserId("next-user");
    try {
      gate.release();
      await pending;
      await waitForTick(5); // observation bornée : lastSync ne doit pas avancer

      // Le résultat de la passe de l'utilisateur précédent est discardé : il
      // ne doit pas marquer la cache fraîche (lastSync inchangé).
      expect(productsStore.lastSync).toBe(lastSyncBefore);

      // La file est bien relâchée : une passe suivante marche.
      await productsStore.syncRevalidate();
      await waitForCondition(
        () => productsStore.lastSync !== lastSyncBefore,
        "la passe suivante marque le cache frais",
      );
      expect(productsStore.lastSync).not.toBe(lastSyncBefore);
    } finally {
      setMockUserId("test-user");
    }
  });
});
