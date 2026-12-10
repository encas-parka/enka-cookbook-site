/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — 404 d'update : discriminant suppression vs perte d'accès.
 *
 * Un 404 au push d'un `update` est ambigu : record hard-deleted côté serveur,
 * OU rejet de la règle d'update sur un record resté lisible (PocketBase répond
 * 404 par leak-protection dans les deux cas). Le re-fetch (getOne) tranche :
 *
 * - fetch 200 → perte d'accès en **écriture** : copie locale conservée
 *   (rollback au snapshot pré-écriture), `RecordWriteDeniedError` sur le canal
 *   silencieux (ADR 0009 — canal par information) — pas de purge ;
 * - fetch 404 → suppression réelle : purge locale (hard delete, ADR 0006) —
 *   comportement conservé (déjà épinglé par `pb-collection-errors-remove`).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import {
  makeProductRecord,
  TEST_PRODUCT_ID,
} from "../../stores/__tests__/harness/fixtures";
import {
  createSyncCollection,
  db,
  pb,
  RecordDeletedError,
  RecordWriteDeniedError,
} from "$lib/db-sync/pb-sync";
import type { Products } from "$lib/types/pb";

function productsCollection() {
  return createSyncCollection<Products>(pb, db.products, "products");
}

/** Rejette uniquement `update` (pas `getOne`) de la collection avec une 404. */
function rejectUpdates(collection: string): void {
  const fake = currentFakePb();
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const col = original(name);
    if (name !== collection) return col;
    return {
      ...col,
      update: vi.fn().mockRejectedValue(
        Object.assign(new Error("Failed to process record."), {
          status: 404,
        }),
      ),
    };
  }) as typeof fake.collection);
}

describe("pb-collection — 404 d'update : discriminant", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await clearDexie();
  });

  it("404 au push + fetch 200 → RecordWriteDeniedError, ligne locale conservée", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    rejectUpdates("products");

    await expect(
      col.update(TEST_PRODUCT_ID, { productName: "X" }),
    ).rejects.toBeInstanceOf(RecordWriteDeniedError);

    // Le re-fetch a bien servi de discriminant (getOne est reparti).
    expect(currentFakePb().getOneCalls("products")).toBe(1);

    // La copie locale reste consultable et reflète l'état serveur confirmé :
    // la saisie rejetée est annulée, la ligne n'est pas purgée.
    const row = await db.products.get(TEST_PRODUCT_ID);
    expect(row).toBeDefined();
    expect(row?.productName).toBe(makeProductRecord().productName);
  });

  it("404 au push + fetch 404 → RecordDeletedError + purge locale", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    // Hard-delete côté serveur sans passer par la collection (autre device).
    currentFakePb().seed("products", []);

    await expect(
      col.update(TEST_PRODUCT_ID, { productName: "X" }),
    ).rejects.toBeInstanceOf(RecordDeletedError);

    expect(await db.products.get(TEST_PRODUCT_ID)).toBeUndefined();
  });
});
