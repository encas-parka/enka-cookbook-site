/**
 * @vitest-environment happy-dom
 */

/**
 * Bascule Appwrite → PocketBase : le cache local change de base
 * (`EnkaDB` → `EnkaPB`). L'ancienne base — clé primaire `$id`, ids Appwrite,
 * curseurs d'une autre ère — doit disparaître au boot sans dépendre du refus
 * de changement de clé primaire par Dexie.
 */
import { describe, it, expect, vi } from "vitest";
import Dexie from "dexie";

const LEGACY_DB = "EnkaDB";

/** Recrée la forme du cache Appwrite : PK `$id`, curseurs `collectionId`. */
async function seedLegacyAppwriteCache(): Promise<void> {
  const legacy = new Dexie(LEGACY_DB);
  legacy.version(7).stores({
    recipes: "$id, status",
    syncMeta: "collectionId",
  });
  await legacy.open();
  await legacy
    .table("recipes")
    .add({ $id: "appwriteRecipe00001", status: "published" });
  await legacy.table("syncMeta").add({
    collectionId: "recipes",
    lastSync: "2026-01-01T00:00:00.000+00:00",
  });
  legacy.close();
}

describe("cutover Appwrite → PocketBase — invalidation du cache Dexie", () => {
  it("supprime la base Appwrite et ouvre EnkaPB vide", async () => {
    await seedLegacyAppwriteCache();

    // Import dynamique : aucun open avant la purge de l'ancienne base.
    const mod = await import("$lib/db-sync/aw-db");
    expect(mod.db.name).toBe("EnkaPB");

    await mod.cleanupLegacyCaches();
    // `deleteDatabase` est lancée sans être attendue (une connexion legacy
    // peut la bloquer) : on attend la fin de l'opération asynchrone.
    await vi.waitFor(async () => {
      const databases = await indexedDB.databases();
      expect(databases.map((info) => info.name)).not.toContain(LEGACY_DB);
    });

    await mod.ensureDbReady();
    expect(await mod.db.recipes.count()).toBe(0);
    expect(await mod.db.syncMeta.count()).toBe(0);
  });
});
