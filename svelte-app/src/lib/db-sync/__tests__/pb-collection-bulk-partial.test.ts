/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — échec partiel explicite des `bulk*`.
 *
 * Un `bulk*` découpé en lots ne peut pas être transactionnel pour l'ensemble :
 * quand un lot échoue, les lots précédents sont committés. L'erreur typée
 * `PartialBatchError` porte ce committé réel (`committed`), la position de
 * l'échec (`failedAt`, index du premier item du lot fautif dans l'entrée) et
 * l'erreur serveur d'origine (`cause`). Aucune compensation destructive :
 * le premier lot reste committé des deux côtés.
 *
 * Seam : transport PB factice + injection d'échec du harnais (`failBatchAt`),
 * câblée sur le n-ième `createBatch` pour viser un lot précis du découpage.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  currentFakePb,
  type FakePocketBase,
} from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import {
  makeProductRecord,
  TEST_PRODUCT_ID,
} from "../../stores/__tests__/harness/fixtures";
import {
  createSyncCollection,
  db,
  pb,
  PartialBatchError,
} from "$lib/db-sync/pb-sync";
import type { Products } from "$lib/types/pb";

/** 15 chars, PB-id shaped, unique par index. */
const bulkId = (i: number) => `partial${String(i).padStart(8, "0")}`;

function productsCollection() {
  return createSyncCollection<Products>(pb, db.products, "products");
}

/** Payload create (champs système retirés) pour l'index i. */
function bulkPayload(i: number) {
  const {
    id: _id,
    created: _c,
    updated: _u,
    ...payload
  } = makeProductRecord({
    id: bulkId(i),
    productName: `Bulk ${i}`,
  });
  return payload;
}

/**
 * Fait échouer le `nth` (1-based) `createBatch().send()` sur une sous-requête
 * de `collection`. Le harnais ne consomme l'injection qu'au `send` suivant :
 * on l'arme donc au moment où le lot visé est construit.
 */
function failNthBatch(
  fake: FakePocketBase,
  nth: number,
  collection: string,
  index: number,
): void {
  const original = fake.createBatch.bind(fake);
  let calls = 0;
  vi.spyOn(fake, "createBatch").mockImplementation(() => {
    calls += 1;
    const batch = original();
    if (calls === nth) {
      const send = batch.send.bind(batch);
      batch.send = async () => {
        fake.failBatchAt(collection, index);
        return send();
      };
    }
    return batch;
  });
}

function seededProducts(count: number) {
  return Array.from({ length: count }, (_, i) =>
    makeProductRecord({
      id: i === 0 ? TEST_PRODUCT_ID : bulkId(i),
      productName: `Bulk ${i}`,
    }),
  );
}

describe("pb-collection — échec partiel des bulk*", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  afterEach(() => vi.restoreAllMocks());

  it("bulkUpdate : le premier lot reste committé, l'erreur porte son committé et la position", async () => {
    const fake = currentFakePb();
    fake.seed("products", seededProducts(4));
    const col = productsCollection();
    await col.initialFetch();

    // Second lot (items 2 et 3), échec sur sa seconde sous-requête.
    failNthBatch(fake, 2, "products", 1);

    const items = Array.from({ length: 4 }, (_, i) => ({
      id: i === 0 ? TEST_PRODUCT_ID : bulkId(i),
      data: { productName: `Modifié ${i}` },
    }));

    const error = await col
      .bulkUpdate(items, { batchSize: 2 })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(PartialBatchError);
    const partial = error as PartialBatchError<Products[]>;
    expect(partial.committed.map((r) => r.id).sort()).toEqual(
      [TEST_PRODUCT_ID, bulkId(1)].sort(),
    );
    expect(
      partial.committed.every((r) => r.productName.startsWith("Modifié")),
    ).toBe(true);
    expect(partial.failedAt).toBe(2);
    expect(partial.cause).toMatchObject({ status: 400 });

    // Aucune compensation : le lot 1 est resté appliqué serveur ET miroir,
    // le lot 2 (transactionnel) n'a rien laissé.
    const server = await pb.collection("products").getFullList();
    const names = Object.fromEntries(server.map((r) => [r.id, r.productName]));
    expect(names[TEST_PRODUCT_ID]).toBe("Modifié 0");
    expect(names[bulkId(1)]).toBe("Modifié 1");
    expect(names[bulkId(2)]).toBe("Bulk 2");
    expect(names[bulkId(3)]).toBe("Bulk 3");

    expect((await db.products.get(TEST_PRODUCT_ID))?.productName).toBe(
      "Modifié 0",
    );
    expect((await db.products.get(bulkId(2)))?.productName).toBe("Bulk 2");
  });

  it("bulkCreate : seuls les records du premier lot existent après l'échec du second", async () => {
    const fake = currentFakePb();
    failNthBatch(fake, 2, "products", 0);
    const col = productsCollection();

    const error = await col
      .bulkCreate([bulkPayload(0), bulkPayload(1), bulkPayload(2)], {
        batchSize: 2,
      })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(PartialBatchError);
    const partial = error as PartialBatchError<Products[]>;
    expect(partial.committed).toHaveLength(2);
    expect(partial.committed.map((r) => r.productName).sort()).toEqual([
      "Bulk 0",
      "Bulk 1",
    ]);
    expect(partial.failedAt).toBe(2);

    expect(await pb.collection("products").getFullList()).toHaveLength(2);
    expect(await db.products.count()).toBe(2);
    expect(await db.products.get(bulkId(2))).toBeUndefined();
  });

  it("bulkUpsert : même accumulation de committé", async () => {
    const fake = currentFakePb();
    failNthBatch(fake, 2, "products", 0);
    const col = productsCollection();

    const items = [0, 1, 2].map((i) => ({
      ...bulkPayload(i),
      id: bulkId(i),
    }));
    const error = await col
      .bulkUpsert(items, { batchSize: 2 })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(PartialBatchError);
    const partial = error as PartialBatchError<Products[]>;
    expect(partial.committed).toHaveLength(2);
    expect(partial.failedAt).toBe(2);
    expect(await pb.collection("products").getFullList()).toHaveLength(2);
    expect(await db.products.count()).toBe(2);
  });

  it("bulkDelete : le committé porte les ids supprimés des lots précédents", async () => {
    const fake = currentFakePb();
    fake.seed("products", seededProducts(4));
    const col = productsCollection();
    await col.initialFetch();

    failNthBatch(fake, 2, "products", 0);

    const ids = [TEST_PRODUCT_ID, bulkId(1), bulkId(2), bulkId(3)];
    const error = await col
      .bulkDelete(ids, { batchSize: 2 })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(PartialBatchError);
    const partial = error as PartialBatchError<string[]>;
    expect(partial.committed).toEqual([TEST_PRODUCT_ID, bulkId(1)]);
    expect(partial.failedAt).toBe(2);

    // Le second lot (transactionnel) n'a supprimé personne.
    const server = await pb.collection("products").getFullList();
    expect(server.map((r) => r.id).sort()).toEqual(
      [bulkId(2), bulkId(3)].sort(),
    );
    expect(await db.products.count()).toBe(2);
  });
});
