/**
 * @vitest-environment happy-dom
 */

/**
 * pb-sync — lot multi-collections atomique (`createSyncBatch`).
 *
 * Seam : vrai client `pb` (faux transport) + vrai Dexie. Le faux transport
 * exécute un lot sur des copies d'ombre et ne committe que si toutes les
 * sous-requêtes passent ; `failBatchAt` injecte l'échec de la seconde
 * collection. Contrat : un échec ne committe aucune des collections du lot et
 * restaure le miroir collection par collection, sans ligne orpheline. Au-delà
 * de `PB_BATCH_MAX_REQUESTS`, le lot est refusé AVANT toute écriture — jamais
 * découpé en transactions successives.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import {
  makeProductRecord,
  makePurchaseRecord,
  TEST_PRODUCT2_ID,
  TEST_PRODUCT_ID,
  TEST_PURCHASE_ID,
} from "../../stores/__tests__/harness/fixtures";
import {
  createSyncBatch,
  createSyncCollection,
  db,
  pb,
  PB_BATCH_MAX_REQUESTS,
  SyncBatchLimitError,
} from "$lib/db-sync/pb-sync";
import type { Products } from "$lib/types/pb";

/** 15 chars, PB-id shaped — produit absent du serveur et du cache. */
const NEW_PRODUCT_ID = "poivre000000001";

/** Charge create (champs système retirés). */
function productPayload(overrides: Partial<Products> = {}) {
  const {
    id: _id,
    created: _created,
    updated: _updated,
    ...payload
  } = makeProductRecord(overrides);
  return payload;
}

/** 15 chars, PB-id shaped — cible d'un upsert existant dans la parité. */
const PARITY_UPSERT_ID = "sel_parity00001";
/** 15 chars, PB-id shaped — id client d'un create dans la parité. */
const PARITY_NEW_ID = "new_parity00001";

/**
 * Contrat minimal partagé par les deux builders — c'est exactement la surface
 * dont la parité est testée, sans dépendre de leurs types publics distincts.
 */
interface ParityBuilder {
  create(data: Record<string, unknown>): unknown;
  upsert(data: Record<string, unknown>): unknown;
  update(id: string, data: Record<string, unknown>): unknown;
  delete(id: string): unknown;
}

interface RecordedCall {
  kind: "create" | "upsert" | "update" | "delete";
  collection: string;
  id?: string;
  data?: unknown;
}

/** Wraps the fake `createBatch` and records the queued sub-requests in order. */
function recordServerCalls(
  fake: ReturnType<typeof currentFakePb>,
): RecordedCall[] {
  const calls: RecordedCall[] = [];
  const originalCreateBatch = fake.createBatch;
  vi.spyOn(fake, "createBatch").mockImplementation(() => {
    const inner = originalCreateBatch.call(fake);
    const originalCollection = inner.collection.bind(inner);
    inner.collection = (name: string) => {
      const sub = originalCollection(name);
      return {
        create: (data?: Record<string, unknown>) => {
          calls.push({ kind: "create", collection: name, data });
          sub.create(data);
        },
        upsert: (data?: Record<string, unknown>) => {
          calls.push({ kind: "upsert", collection: name, data });
          sub.upsert(data);
        },
        update: (id: string, data?: Record<string, unknown>) => {
          calls.push({ kind: "update", collection: name, id, data });
          sub.update(id, data);
        },
        delete: (id: string) => {
          calls.push({ kind: "delete", collection: name, id });
          sub.delete(id);
        },
      } as typeof sub;
    };
    return inner;
  });
  return calls;
}

/** Champs stables entre deux exécutions (les timestamps serveur varient). */
function stableRow(record: {
  id: string;
  productName?: unknown;
  ingredientRef?: unknown;
}) {
  return {
    id: record.id,
    productName: record.productName,
    ingredientRef: record.ingredientRef,
  };
}

/**
 * Joue les quatre opérations sur un builder donné, après avoir semé serveur et
 * miroir à l'identique, et renvoie appels serveur + états finaux observables.
 */
async function runParityScenario(mode: "mono" | "multi") {
  // Une spy réutilisée d'un scénario à l'autre se rappellerait elle-même.
  vi.restoreAllMocks();
  const fake = currentFakePb();
  fake.reset();
  await clearDexie();

  const seed = [
    makeProductRecord(),
    makeProductRecord({
      id: PARITY_UPSERT_ID,
      ingredientRef: "sel",
      productName: "Sel",
    }),
    makeProductRecord({
      id: TEST_PRODUCT2_ID,
      ingredientRef: "riz",
      productName: "Riz",
    }),
  ];
  fake.seed("products", seed);
  await db.products.bulkPut(seed);

  const calls = recordServerCalls(fake);

  const applyOps = (builder: ParityBuilder) => {
    builder.create({
      ...productPayload({ ingredientRef: "poivre", productName: "Poivre" }),
      id: PARITY_NEW_ID,
    });
    builder.upsert(
      makeProductRecord({
        id: PARITY_UPSERT_ID,
        ingredientRef: "sel",
        productName: "Sel fin",
      }),
    );
    builder.update(TEST_PRODUCT_ID, { productName: "Eau gazeuse" });
    builder.delete(TEST_PRODUCT2_ID);
  };

  if (mode === "mono") {
    const collection = createSyncCollection<Products>(
      pb,
      db.products,
      "products",
    );
    const builder = collection.createBatch();
    applyOps(builder as unknown as ParityBuilder);
    await builder.send();
  } else {
    const batch = createSyncBatch(pb);
    applyOps(batch.collection("products"));
    await batch.send();
  }

  const byId = (a: { id: string }, b: { id: string }) =>
    a.id.localeCompare(b.id);
  const local = (await db.products.toArray()).map(stableRow).sort(byId);
  const server = fake.records("products").map(stableRow).sort(byId);
  return { calls, local, server };
}

describe("pb-sync — lot multi-collections atomique", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  afterEach(() => vi.restoreAllMocks());

  it("échec sur la seconde collection : rien n'est committé, miroirs restaurés", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await db.products.put(makeProductRecord({ _rev: 3 }));
    await db.purchases.put(makePurchaseRecord({ _rev: 2 }));

    fake.failBatchAt("purchases", 0);

    const batch = createSyncBatch(pb);
    batch
      .collection("products")
      .update(TEST_PRODUCT_ID, { productName: "Eau gazeuse" });
    batch.collection("purchases").update(TEST_PURCHASE_ID, { quantity: 12 });

    await expect(batch.send()).rejects.toMatchObject({ status: 400 });

    // Serveur : ni la première ni la seconde collection
    expect(fake.records("products")[0]?.productName).toBe("Eau");
    expect(fake.records("purchases")[0]?.quantity).toBe(6);

    // Miroir : chaque collection retrouve ses valeurs et sa révision d'avant
    const product = await db.products.get(TEST_PRODUCT_ID);
    expect(product?.productName).toBe("Eau");
    expect(product?._rev).toBe(3);
    const purchase = await db.purchases.get(TEST_PURCHASE_ID);
    expect(purchase?.quantity).toBe(6);
    expect(purchase?._rev).toBe(2);
  });

  it("succès : un seul lot, optimisme visible par collection, miroirs confirmés", async () => {
    const fake = currentFakePb();
    fake.seed("products", [makeProductRecord()]);
    fake.seed("purchases", [makePurchaseRecord()]);
    await db.products.put(makeProductRecord({ _rev: 3 }));
    await db.purchases.put(makePurchaseRecord({ _rev: 2 }));

    const originalCreateBatch = fake.createBatch;
    const spy = vi.spyOn(fake, "createBatch");
    let optimistic: Array<number | undefined> = [];
    spy.mockImplementation(() => {
      const inner = originalCreateBatch.call(fake);
      const originalSend = inner.send.bind(inner);
      inner.send = async () => {
        optimistic = [
          (await db.products.get(TEST_PRODUCT_ID))?._rev,
          (await db.purchases.get(TEST_PURCHASE_ID))?._rev,
        ];
        return originalSend();
      };
      return inner;
    });

    const batch = createSyncBatch(pb);
    batch
      .collection("products")
      .update(TEST_PRODUCT_ID, { productName: "Eau gazeuse" });
    batch.collection("purchases").update(TEST_PURCHASE_ID, { quantity: 12 });
    const { records } = await batch.send();

    // Une seule transaction pour les deux collections
    expect(spy).toHaveBeenCalledTimes(1);
    // Les deux écritures optimistes sont visibles pendant l'envoi
    expect(optimistic).toEqual([4, 3]);
    // Résultats dans l'ordre des opérations
    expect(records.map((record) => record.id)).toEqual([
      TEST_PRODUCT_ID,
      TEST_PURCHASE_ID,
    ]);
    // Serveur : les deux collections ont committé
    expect(fake.records("products")[0]?.productName).toBe("Eau gazeuse");
    expect(fake.records("purchases")[0]?.quantity).toBe(12);
    // Miroir : la confirmation serveur remplace l'état optimiste
    expect((await db.products.get(TEST_PRODUCT_ID))?.productName).toBe(
      "Eau gazeuse",
    );
    expect((await db.purchases.get(TEST_PURCHASE_ID))?.quantity).toBe(12);
  });

  it("rollback par collection : une ligne créée par un upsert optimiste n'est pas laissée orpheline", async () => {
    const fake = currentFakePb();
    fake.seed("purchases", [makePurchaseRecord()]);
    await db.purchases.put(makePurchaseRecord());
    fake.failBatchAt("purchases", 0);

    const batch = createSyncBatch(pb);
    batch.collection("products").upsert({
      id: NEW_PRODUCT_ID,
      ...productPayload({ id: NEW_PRODUCT_ID, productName: "Poivre" }),
    });
    batch.collection("purchases").update(TEST_PURCHASE_ID, { quantity: 12 });

    await expect(batch.send()).rejects.toMatchObject({ status: 400 });

    // L'upsert avait créé la ligne locale : elle est retirée au rollback
    expect(await db.products.get(NEW_PRODUCT_ID)).toBeUndefined();
    expect(fake.records("products")).toHaveLength(0);
    expect((await db.purchases.get(TEST_PURCHASE_ID))?.quantity).toBe(6);
  });

  it("au-delà de la limite : refus explicite, aucune écriture locale ni serveur", async () => {
    const fake = currentFakePb();
    const spy = vi.spyOn(fake, "createBatch");
    const batch = createSyncBatch(pb);
    for (let i = 0; i <= PB_BATCH_MAX_REQUESTS; i++) {
      batch
        .collection("products")
        .create(productPayload({ productName: `Bulk ${i}` }));
    }

    await expect(batch.send()).rejects.toMatchObject({
      name: "SyncBatchLimitError",
      count: PB_BATCH_MAX_REQUESTS + 1,
      limit: PB_BATCH_MAX_REQUESTS,
    });
    expect(spy).not.toHaveBeenCalled();
    expect(await db.products.count()).toBe(0);
    expect(fake.records("products")).toHaveLength(0);
  });

  it("à la limite exacte : le lot passe en une seule requête", async () => {
    const fake = currentFakePb();
    const spy = vi.spyOn(fake, "createBatch");
    const batch = createSyncBatch(pb);
    for (let i = 0; i < PB_BATCH_MAX_REQUESTS; i++) {
      batch
        .collection("products")
        .create(productPayload({ productName: `Bulk ${i}` }));
    }

    const { records } = await batch.send();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(records).toHaveLength(PB_BATCH_MAX_REQUESTS);
    expect(await db.products.count()).toBe(PB_BATCH_MAX_REQUESTS);
  });

  it("createBatch mono-collection hérite du même refus, sans découpage", async () => {
    const fake = currentFakePb();
    const spy = vi.spyOn(fake, "createBatch");
    const col = createSyncCollection<Products>(pb, db.products, "products");
    const batch = col.createBatch();
    for (let i = 0; i <= PB_BATCH_MAX_REQUESTS; i++) {
      batch.create(productPayload({ productName: `Bulk ${i}` }));
    }

    await expect(batch.send()).rejects.toBeInstanceOf(SyncBatchLimitError);
    expect(spy).not.toHaveBeenCalled();
    expect(await db.products.count()).toBe(0);
  });

  it("parité mono/multi : mêmes appels serveur, mêmes écritures locales", async () => {
    const mono = await runParityScenario("mono");
    const multi = await runParityScenario("multi");

    // Fabrique unique : les quatre branches produisent la même séquence.
    expect(multi.calls).toEqual(mono.calls);
    // Même cœur d'envoi : mêmes écritures locales et même état serveur.
    expect(multi.local).toEqual(mono.local);
    expect(multi.server).toEqual(mono.server);

    // Garde-fou : le scénario a bien exercé les quatre opérations.
    expect(mono.calls.map((call) => call.kind)).toEqual([
      "create",
      "upsert",
      "update",
      "delete",
    ]);
  });
});
