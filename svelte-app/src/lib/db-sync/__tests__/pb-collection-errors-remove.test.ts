/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — erreurs typées et remove.
 *
 * Filet de régression sur des chemins absents des autres fichiers :
 * - attach serveur impossible (id absent du cache ET du serveur) →
 *   RecordNotFoundError (et non l'erreur générique Dexie) ;
 * - record hard-deleted côté serveur pendant qu'il est au cache →
 *   RecordDeletedError + row locale supprimée (hard delete partout, ADR 0006) ;
 * - remove hard / idempotent sur 404 serveur.
 *
 * Erreurs domaine (meilleur effort, jamais sur le texte du message) :
 * - 400 sur remove → RecordReferencedError (le hook serveur reste la
 *   garantie autoritaire) ;
 * - 400 de validation sur create/update → RecordValidationError ;
 * - 400 d'unicité ou 409 → RecordConflictError ;
 * - 403 → RecordForbiddenError.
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
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
} from "../../stores/__tests__/harness/fixtures";
import {
  createSyncCollection,
  db,
  pb,
  RecordConflictError,
  RecordDeletedError,
  RecordForbiddenError,
  RecordNotFoundError,
  RecordReferencedError,
  RecordValidationError,
} from "$lib/db-sync/pb-sync";
import type { Products } from "$lib/types/pb";

/** 15 chars, PB-id shaped — id absent du serveur ET du cache. */
const MISSING_ID = "absent000000001";

interface ServerRejection extends Error {
  status: number;
  response: {
    code: number;
    message: string;
    data: Record<string, { code: string; message?: string }>;
  };
}

/** Forme d'un rejet PocketBase (status + corps), sans dépendre du texte. */
function serverRejection(
  status: number,
  field?: { name: string; code: string },
): ServerRejection {
  const err = new Error("Failed to process record.") as ServerRejection;
  err.status = status;
  err.response = {
    code: status,
    message: "Failed to process record.",
    data: field
      ? { [field.name]: { code: field.code, message: "Rejected." } }
      : {},
  };
  return err;
}

/** Rejette toute écriture de la collection donnée avec l'erreur fournie. */
function rejectWrites(collection: string, error: Error): void {
  const fake = currentFakePb();
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const col = original(name);
    if (name !== collection) return col;
    return {
      ...col,
      create: vi.fn().mockRejectedValue(error),
      update: vi.fn().mockRejectedValue(error),
      delete: vi.fn().mockRejectedValue(error),
    };
  }) as typeof fake.collection);
}

function productsCollection(options?: {
  scopeField?: "eventId";
  reconcileExclude?: (row: Products) => boolean;
}) {
  return createSyncCollection<Products>(pb, db.products, "products", options);
}

describe("pb-collection — erreurs typées", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("update d'un id absent du cache ET du serveur → RecordNotFoundError", async () => {
    const col = productsCollection();

    await expect(
      col.update(MISSING_ID, { productName: "X" }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it("update d'un id hard-deleted côté serveur → RecordDeletedError + row locale supprimée", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    // Hard-delete côté serveur sans passer par la collection (autre device)
    currentFakePb().seed("products", []);

    await expect(
      col.update(TEST_PRODUCT_ID, { productName: "X" }),
    ).rejects.toBeInstanceOf(RecordDeletedError);

    // Hard delete partout (ADR 0006) : le 404 d'update purge la row locale.
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeUndefined();
  });
});

describe("pb-collection — remove", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await clearDexie();
  });

  it("hard-delete (défaut) : absent du serveur et du cache", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    await col.remove(TEST_PRODUCT_ID);

    expect(await pb.collection("products").getFullList()).toHaveLength(0);
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeUndefined();
  });

  it("remove d'un id déjà supprimé côté serveur (404) → idempotent", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    // Retirer côté serveur sans passer par la collection
    currentFakePb().seed("products", []);

    await expect(col.remove(TEST_PRODUCT_ID)).resolves.toBeUndefined();
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeUndefined();
  });

  it("400 sur remove → RecordReferencedError, row locale restaurée", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();

    rejectWrites("products", serverRejection(400));

    const failure = col.remove(TEST_PRODUCT_ID);
    await expect(failure).rejects.toBeInstanceOf(RecordReferencedError);
    await expect(failure).rejects.toMatchObject({
      collectionId: "products",
      recordId: TEST_PRODUCT_ID,
      status: 400,
    });

    // Le refus serveur ne doit pas laisser la liste amputée.
    expect(await db.products.get(TEST_PRODUCT_ID)).toBeDefined();
  });
});

describe("pb-collection — classement des erreurs d'écriture", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await clearDexie();
  });

  it("400 de validation sur create → RecordValidationError", async () => {
    rejectWrites(
      "products",
      serverRejection(400, {
        name: "productName",
        code: "validation_required",
      }),
    );
    const col = productsCollection();

    await expect(
      col.create({ eventId: TEST_EVENT_ID, productName: "X" } as never),
    ).rejects.toBeInstanceOf(RecordValidationError);
  });

  it("400 d'unicité sur create → RecordConflictError", async () => {
    rejectWrites(
      "products",
      serverRejection(400, {
        name: "productName",
        code: "validation_not_unique",
      }),
    );
    const col = productsCollection();

    await expect(
      col.create({ eventId: TEST_EVENT_ID, productName: "X" } as never),
    ).rejects.toBeInstanceOf(RecordConflictError);
  });

  it("403 sur create → RecordForbiddenError", async () => {
    rejectWrites("products", serverRejection(403));
    const col = productsCollection();

    await expect(
      col.create({ eventId: TEST_EVENT_ID, productName: "X" } as never),
    ).rejects.toBeInstanceOf(RecordForbiddenError);
  });

  it("409 sur update → RecordConflictError et rollback local", async () => {
    currentFakePb().seed("products", [makeProductRecord()]);
    const col = productsCollection();
    await col.initialFetch();
    rejectWrites("products", serverRejection(409));

    await expect(
      col.update(TEST_PRODUCT_ID, { productName: "X" }),
    ).rejects.toBeInstanceOf(RecordConflictError);

    const row = await db.products.get(TEST_PRODUCT_ID);
    expect(row?.productName).toBe(makeProductRecord().productName);
  });
});
