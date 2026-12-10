/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — révision locale `_rev` des écritures optimistes.
 *
 * Seam : vraie `createSyncCollection` + vrai Dexie (fake-indexeddb) +
 * transport PB factice. La réponse `update` est retenue à la demande, ce qui
 * ouvre la fenêtre « écriture locale faite, confirmation serveur absente » :
 * c'est exactement là que l'état doit être observable sans avoir touché
 * `updated`, et là que la charge réellement envoyée peut être inspectée.
 *
 * Contrat (ADR 0009 — révision locale _rev) : `_rev` est local, jamais envoyé
 * (`create`, `update`, `createBatch`) ; l'écriture optimiste l'incrémente ; le
 * rollback restitue la révision précédente ; la confirmation serveur remplace
 * la ligne (`put`, comme `bulkPut`) et l'efface — `_rev` ne marque qu'une
 * écriture en attente ; un delta qui rejoue la frontière au même `updated` ne
 * réinstalle pas les champs serveur par-dessus l'optimisme.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { deferNextUpdate } from "../../stores/__tests__/harness/defer-update";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import {
  makeProductRecord,
  TEST_PRODUCT_ID,
  T1,
} from "../../stores/__tests__/harness/fixtures";
import { createSyncCollection, db, pb } from "$lib/db-sync/pb-sync";
import type { Products } from "$lib/types/pb";

/** 15 chars, PB-id shaped — id client d'un create. */
const CLIENT_ID = "selclientid001";
/** 15 chars, PB-id shaped — id absent du serveur au départ. */
const NEW_ID = "poivre000000001";

function productsCollection() {
  return createSyncCollection<Products>(pb, db.products, "products");
}

/** Charge d'un record serveur, sans les champs système. */
function productPayload(overrides: Partial<Products> = {}) {
  const record = makeProductRecord(overrides);
  const { id: _id, created: _created, updated: _updated, ...payload } = record;
  return payload;
}

describe("pb-collection — révision locale des écritures optimistes", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("update : `_rev` incrémenté, `updated` serveur intact, charge sans `_rev`", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    const before = await db.products.get(TEST_PRODUCT_ID);
    expect(before).toBeDefined();
    expect(before!._rev).toBeUndefined();

    const held = deferNextUpdate(currentFakePb(), "products");
    try {
      const pending = col.update(TEST_PRODUCT_ID, { who: ["alice"] });
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );

      const optimistic = await db.products.get(TEST_PRODUCT_ID);
      expect(optimistic?.who).toEqual(["alice"]);
      expect(optimistic?._rev).toBe(1);
      // `updated` reste la vérité serveur : l'optimisme ne le falsifie pas
      expect(optimistic?.updated).toBe(before!.updated);

      // La révision locale ne fait pas partie de la charge envoyée
      expect(held.payload).not.toHaveProperty("_rev");
      expect(held.payload).not.toHaveProperty("updated");
      expect(held.payload?.who).toEqual(["alice"]);

      held.release();
      const confirmed = await pending;
      expect(confirmed.who).toEqual(["alice"]);
      expect(confirmed.updated).not.toBe(before!.updated);

      // Confirmation : le record affiché est l'état serveur, sans disparition
      const after = await db.products.get(TEST_PRODUCT_ID);
      expect(after?.who).toEqual(["alice"]);
      expect(after?.updated).toBe(confirmed.updated);
    } finally {
      held.restore();
    }
  });

  it("update : le rollback restitue la révision et la valeur précédentes", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    const before = await db.products.get(TEST_PRODUCT_ID);
    const held = deferNextUpdate(currentFakePb(), "products");
    try {
      const pending = col.update(TEST_PRODUCT_ID, { who: ["bob"] });
      const rejection = expect(pending).rejects.toMatchObject({ status: 403 });

      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );
      expect((await db.products.get(TEST_PRODUCT_ID))?._rev).toBe(1);

      held.reject(Object.assign(new Error("forbidden"), { status: 403 }));
      await rejection;

      const restored = await db.products.get(TEST_PRODUCT_ID);
      expect(restored?.who).toBe(before!.who);
      expect(restored?.updated).toBe(before!.updated);
      expect(restored?._rev).toBeUndefined();
    } finally {
      held.restore();
    }
  });

  it("createBatch : l'écriture optimiste incrémente `_rev` avant l'envoi", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    const fakePb = currentFakePb();
    const originalCreateBatch = fakePb.createBatch.bind(fakePb);
    let observedRev: number | undefined;
    let observedUpdated: string | undefined;
    fakePb.createBatch = (() => {
      const batch = originalCreateBatch();
      const originalSend = batch.send.bind(batch);
      batch.send = async () => {
        const row = await db.products.get(TEST_PRODUCT_ID);
        observedRev = row?._rev;
        observedUpdated = row?.updated;
        return originalSend();
      };
      return batch;
    }) as typeof fakePb.createBatch;

    const batch = col.createBatch();
    batch.update(TEST_PRODUCT_ID, { who: ["carol"] });
    await batch.send();

    expect(observedRev).toBe(1);
    expect(observedUpdated).toBe(makeProductRecord().updated);
  });

  it("un delta qui rejoue la frontière ne réinstalle pas les champs serveur sur un optimisme local", async () => {
    const fakePb = currentFakePb();
    const OTHER_ID = "vinaigre00000001";
    fakePb.seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();
    const before = await db.products.get(TEST_PRODUCT_ID);

    const held = deferNextUpdate(fakePb, "products");
    try {
      const pending = col.update(TEST_PRODUCT_ID, { who: ["alice"] });
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );
      expect((await db.products.get(TEST_PRODUCT_ID))?._rev).toBe(1);

      // Une mutation d'un AUTRE record fait repartir un delta : sa réponse
      // contient la frontière du produit modifié (même `updated` que le
      // cache) et pourrait réinstaller les champs serveur par-dessus
      // l'écriture optimiste non confirmée.
      fakePb.putRecord(
        "products",
        makeProductRecord({
          id: OTHER_ID,
          productName: "Vinaigre",
          updated: pbDate(T1),
        }),
      );
      await col.initialFetch(); // curseur posé par le full initial → delta

      const kept = await db.products.get(TEST_PRODUCT_ID);
      expect(kept?.who).toEqual(["alice"]);
      expect(kept?._rev).toBe(1);
      expect(kept?.updated).toBe(before!.updated);
      // Le curseur avance quand même : il se calcule sur la réponse, pas sur
      // les rows réellement écrites.
      expect((await db.syncMeta.get("products"))?.lastSync).toBe(pbDate(T1));

      held.release();
      await pending;
    } finally {
      held.restore();
    }
  });

  it("confirmation : l'état serveur remplace la ligne et efface `_rev`", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    await col.update(TEST_PRODUCT_ID, { who: ["alice"] });

    const confirmed = await db.products.get(TEST_PRODUCT_ID);
    expect(confirmed?.who).toEqual(["alice"]);
    // `_rev` ne marque que l'écriture en attente : la confirmation l'efface.
    expect(confirmed?._rev).toBeUndefined();

    // L'égalité redevient écrivable : une mutation serveur au même `updated`
    // (même milliseconde) est rejouée par la frontière du curseur.
    fakePb.putRecord(
      "products",
      makeProductRecord({
        who: ["alice"],
        productName: "Serveur",
        updated: confirmed!.updated,
      }),
    );
    await col.initialFetch();
    expect((await db.products.get(TEST_PRODUCT_ID))?.productName).toBe(
      "Serveur",
    );
  });

  it("aucune révision locale n'atteint le transport (create, update, createBatch)", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    // create — charge avec id client et révision locale parasite
    const created = await col.create({
      ...productPayload({ productName: "Sel fin", ingredientRef: "sel" }),
      id: CLIENT_ID,
      _rev: 12,
    } as Parameters<typeof col.create>[0]);
    expect(created.id).toBe(CLIENT_ID);
    expect(
      fakePb.records("products").find((r) => r.id === CLIENT_ID),
    ).not.toHaveProperty("_rev");
    expect((await db.products.get(CLIENT_ID))?._rev).toBeUndefined();

    // update — la révision locale du patch n'est pas transmise
    await col.update(TEST_PRODUCT_ID, { productName: "Eau gazeuse", _rev: 12 });
    expect(
      fakePb.records("products").find((r) => r.id === TEST_PRODUCT_ID),
    ).not.toHaveProperty("_rev");

    // createBatch — toutes les jambes portent une révision locale parasite
    const fresh = makeProductRecord({ id: NEW_ID, productName: "Poivre" });
    const batch = col.createBatch();
    batch.create({
      ...productPayload({ productName: "Muscade", ingredientRef: "muscade" }),
      id: "muscade00000001",
      _rev: 12,
    } as Parameters<typeof batch.create>[0]);
    batch.update(TEST_PRODUCT_ID, { who: ["dave"], _rev: 12 });
    batch.upsert({ ...fresh, _rev: 12 });
    await batch.send();

    for (const record of fakePb.records("products")) {
      expect(record).not.toHaveProperty("_rev");
    }
  });
});
