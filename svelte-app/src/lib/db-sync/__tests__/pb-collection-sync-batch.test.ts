/**
 * @vitest-environment jsdom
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
});
