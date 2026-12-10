/**
 * @vitest-environment happy-dom
 */

/**
 * aw-bridge — comparaison du couple (updated, _rev).
 *
 * Seam : vrai Dexie (fake-indexeddb) + vrai liveQuery + vrai SvelteMap, sans
 * transport. `table.update` simule une écriture optimiste : les champs
 * changent, `updated` (vérité serveur) ne bouge pas — la révision locale
 * `_rev` est le seul signal disponible pour le pont.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { bridgeToMap } from "$lib/db-sync/aw-bridge";
import { db } from "$lib/db-sync/aw-db";
import {
  makeProductRecord,
  TEST_PRODUCT_ID,
} from "../../stores/__tests__/harness/fixtures";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import type { Products } from "$lib/types/pb";

describe("bridgeToMap — révision locale", () => {
  beforeEach(async () => {
    await db.products.clear();
  });

  it("une écriture sans bump d'`updated` change la map (révision locale)", async () => {
    await db.products.put(makeProductRecord());
    const bridge = bridgeToMap<Products>(() => db.products.toArray());
    try {
      await waitForCondition(
        () => bridge.map.size === 1,
        "le pont charge la ligne",
      );
      const before = bridge.map.get(TEST_PRODUCT_ID)!;
      expect(before.who).toBeNull();

      await db.products.update(TEST_PRODUCT_ID, {
        who: ["alice"],
        _rev: 1,
      });
      await waitForCondition(
        () => bridge.map.get(TEST_PRODUCT_ID)?.who?.[0] === "alice",
        "le pont voit l'écriture optimiste",
      );

      const after = bridge.map.get(TEST_PRODUCT_ID)!;
      expect(after.updated).toBe(before.updated);
      expect(after._rev).toBe(1);
      expect(after.who).toEqual(["alice"]);
    } finally {
      bridge.subscription.unsubscribe();
    }
  });

  it("le rollback (put du snapshot) ramène l'état précédent dans la map", async () => {
    await db.products.put(makeProductRecord());
    const bridge = bridgeToMap<Products>(() => db.products.toArray());
    try {
      await waitForCondition(
        () => bridge.map.size === 1,
        "le pont charge la ligne",
      );
      const snapshot = await db.products.get(TEST_PRODUCT_ID);

      await db.products.update(TEST_PRODUCT_ID, {
        who: ["bob"],
        _rev: 1,
      });
      await waitForCondition(
        () => bridge.map.get(TEST_PRODUCT_ID)?.who?.[0] === "bob",
        "le pont voit l'écriture optimiste",
      );

      await db.products.put(snapshot!);
      await waitForCondition(
        () => bridge.map.get(TEST_PRODUCT_ID)?.who === null,
        "le pont voit le rollback",
      );

      const restored = bridge.map.get(TEST_PRODUCT_ID)!;
      expect(restored._rev).toBeUndefined();
      expect(restored.updated).toBe(snapshot!.updated);
    } finally {
      bridge.subscription.unsubscribe();
    }
  });

  it("même couple (updated, _rev) : la map ne réapplique pas l'entrée", async () => {
    await db.products.put(makeProductRecord());
    const bridge = bridgeToMap<Products>(() => db.products.toArray());
    try {
      await waitForCondition(
        () => bridge.map.size === 1,
        "le pont charge la ligne",
      );
      const loaded = bridge.map.get(TEST_PRODUCT_ID)!;

      // Écriture Dexie réelle, couple inchangé : le pont doit l'ignorer pour
      // préserver la stabilité de référence des modèles.
      await db.products.put({ ...loaded, productName: "Nom non affiché" });
      await db.products.get(TEST_PRODUCT_ID);
      await waitForTick(5);

      expect(bridge.map.get(TEST_PRODUCT_ID)).toBe(loaded);
      expect(bridge.map.get(TEST_PRODUCT_ID)!.productName).toBe(
        loaded.productName,
      );
    } finally {
      bridge.subscription.unsubscribe();
    }
  });

  it("un `updated` serveur plus récent change la map même sans `_rev`", async () => {
    await db.products.put(makeProductRecord());
    const bridge = bridgeToMap<Products>(() => db.products.toArray());
    try {
      await waitForCondition(
        () => bridge.map.size === 1,
        "le pont charge la ligne",
      );
      const before = bridge.map.get(TEST_PRODUCT_ID)!;

      await db.products.put({
        ...before,
        updated: "2026-11-04 10:00:00.000Z",
        productName: "Eau gazeuse",
      });
      await waitForCondition(
        () => bridge.map.get(TEST_PRODUCT_ID)?.productName === "Eau gazeuse",
        "le pont voit la confirmation serveur",
      );
      expect(bridge.map.get(TEST_PRODUCT_ID)!.updated).not.toBe(before.updated);
    } finally {
      bridge.subscription.unsubscribe();
    }
  });
});
