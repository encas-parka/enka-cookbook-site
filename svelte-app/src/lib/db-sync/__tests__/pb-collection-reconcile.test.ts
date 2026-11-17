/**
 * @vitest-environment jsdom
 */

/**
 * pb-collection — réconciliation par diff (ticket 12, ADR 0006).
 *
 * Filet de sécurité sur la primitive `reconcile()` de `runFetch` :
 * - un fetch EXHAUSTIF purge les rows locales absentes de la réponse ;
 * - un DELTA ne purge jamais (une row absente du delta peut être hors fenêtre) ;
 * - une collection event-scoped ne purge que les rows du scope fetché ;
 * - `reconcileExclude` protège les produits virtuels locaux ;
 * - `reconcileFilter` borne la purge au périmètre réellement interrogé
 *   (un event local hors fenêtre survit à une passe bornée,
 *   ADR 0008 — périmètre de purge) ;
 * - une tombstone locale bloque la réinsertion d'une réponse en vol ;
 * - `reconcile: false` exclut le miroir tombstone `deletions` ;
 * - l'échec d'une purge annule la transaction entière (upserts + purge + curseur).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import {
  makeEvent,
  makeProductRecord,
  T0,
  T1,
} from "../../stores/__tests__/harness/fixtures";
import { createSyncCollection, db, pb } from "$lib/db-sync/pb-sync";
import type { DeletionRecord } from "$lib/db-sync/aw-db";
import type { Main, Products } from "$lib/types/pb";

const EVENT_A = "eventa000000001";
const EVENT_B = "eventb000000001";

/** Id PocketBase : exactement 15 caractères [a-z0-9]. */
const PB_ID_RE = /^[a-z0-9]{15}$/;
const PB_PRODUCT_ID = "t12product00001";
const GHOST_PB_ID = "ghost1234567890";
const VIRTUAL_ID = "virtual_product";

function productsCollection(options?: {
  sessionCursor?: true;
  scopeField?: "eventId";
  reconcile?: boolean;
  reconcileExclude?: (row: Products) => boolean;
}) {
  return createSyncCollection<Products>(pb, db.products, "products", options);
}

/** Filtre event-scoped standard : `eventId = '...'`. */
function eventFilter(eventId: string): [string, Record<string, unknown>] {
  return ["eventId = {:eventId}", { eventId }];
}

describe("pb-collection — réconciliation par diff", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("fetch EXHAUSTIF : purge les rows locales absentes de la réponse", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    ]);

    // Ghost local absent du serveur
    await db.products.put(
      makeProductRecord({
        id: GHOST_PB_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );

    // sessionCursor: true → initialFetch toujours full (exhaustif)
    const col = productsCollection({ sessionCursor: true });
    await col.initialFetch();

    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    expect(await db.products.get(GHOST_PB_ID)).toBeUndefined();
  });

  it("DELTA : ne purge PAS les rows locales absentes de la réponse", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    ]);

    // Sans sessionCursor, le premier initialFetch est exhaustif, le second delta.
    const col = productsCollection();
    await col.initialFetch(); // full — pose le curseur à T0

    await db.products.put(
      makeProductRecord({
        id: GHOST_PB_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );

    // Une mutation serveur postérieure au curseur : le delta renvoie quelque chose.
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T1),
      }),
    ]);

    await col.initialFetch(); // delta (meta présent) — exhaustive = false

    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    // Le ghost survit : un delta ne prouve pas son absence serveur.
    expect(await db.products.get(GHOST_PB_ID)).toBeDefined();
  });

  it("event-scoped : purge uniquement les rows du scope fetché", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
      makeProductRecord({
        id: "t12product00002",
        eventId: EVENT_B,
        updated: pbDate(T0),
      }),
    ]);

    const col = productsCollection({
      sessionCursor: true,
      scopeField: "eventId",
    });

    // Fetch scope A
    await col.initialFetch({
      filter: eventFilter(EVENT_A),
      scopeKey: EVENT_A,
    });
    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    expect(await db.products.get("t12product00002")).toBeUndefined();

    // Ghosts locaux pour A et B
    await db.products.put(
      makeProductRecord({
        id: "ghost1234567890",
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );
    await db.products.put(
      makeProductRecord({
        id: "ghost1234567891",
        eventId: EVENT_B,
        updated: pbDate(T0),
      }),
    );

    // Re-fetch scope A : le ghost A est purgé, le ghost B survit.
    await col.initialFetch({
      filter: eventFilter(EVENT_A),
      scopeKey: EVENT_A,
    });

    expect(await db.products.get("ghost1234567890")).toBeUndefined();
    expect(await db.products.get("ghost1234567891")).toBeDefined();
  });

  it("reconcileExclude protège les produits virtuels locaux", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    ]);

    await db.products.put(
      makeProductRecord({
        id: VIRTUAL_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );

    const col = productsCollection({
      sessionCursor: true,
      reconcileExclude: (row) => !PB_ID_RE.test(row.id),
    });
    await col.initialFetch();

    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    expect(await db.products.get(VIRTUAL_ID)).toBeDefined();
  });

  it("reconcile: false exclut le miroir tombstone deletions", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    ]);

    await db.products.put(
      makeProductRecord({
        id: GHOST_PB_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );

    const col = productsCollection({
      sessionCursor: true,
      reconcile: false,
    });
    await col.initialFetch();

    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    // Le miroir gère ses propres purges : aucune row n'est supprimée par diff.
    expect(await db.products.get(GHOST_PB_ID)).toBeDefined();
  });

  it("reconcileFilter borne la purge : un event local hors fenêtre survit", async () => {
    const fakePb = currentFakePb();
    const floor = pbDate(new Date("2026-07-01T00:00:00.000Z"));
    const epochFilter: [string, Record<string, unknown>] = [
      "dateEnd >= {:floor} || dateEnd = ''",
      { floor },
    ];

    fakePb.seed("events", [
      makeEvent({
        id: "t12eventwin0001",
        dateEnd: "2026-12-19",
        updated: pbDate(T1),
      }),
    ]);
    // Local : un event hors fenêtre (absent de la réponse par construction),
    // un event sans date et un fantôme DANS la fenêtre (purgeable).
    await db.events.put(
      makeEvent({
        id: "t12oldevent0001",
        dateEnd: "2026-02-01",
        updated: pbDate(T0),
      }),
    );
    await db.events.put(
      makeEvent({
        id: "t12nodateevent1",
        dateEnd: null,
        updated: pbDate(T0),
      }),
    );
    await db.events.put(
      makeEvent({
        id: "t12neweight0001",
        dateEnd: "2026-12-20",
        updated: pbDate(T0),
      }),
    );

    const col = createSyncCollection<Main>(pb, db.events, "events", {
      sessionCursor: true,
    });
    await col.initialFetch({
      epochFilter,
      reconcileFilter: (row) => !row.dateEnd || row.dateEnd >= floor,
    });

    expect(await db.events.get("t12eventwin0001")).toBeDefined();
    // Hors fenêtre : absent de la réponse, mais hors du périmètre interrogé.
    expect(await db.events.get("t12oldevent0001")).toBeDefined();
    // Sans date et dans la fenêtre : le serveur les interroge (`= ''`), donc
    // absents de la réponse = supprimés côté serveur, purgeables.
    expect(await db.events.get("t12nodateevent1")).toBeUndefined();
    expect(await db.events.get("t12neweight0001")).toBeUndefined();
  });

  it("tombstone locale gagnante — un fetch en vol ne réinsère pas la ligne", async () => {
    const fakePb = currentFakePb();
    // Réponse capturée AVANT le delete, servie APRÈS : sans la précédence de
    // la tombstone, l'upsert ressusciterait la ligne purgée par le drain.
    fakePb.seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T1),
      }),
    ]);
    const stone: DeletionRecord = {
      id: "t12tombstone002",
      created: pbDate(T0),
      updated: pbDate(T0),
      targetCollection: "products",
      targetId: PB_PRODUCT_ID,
    };
    await db.deletions.put(stone);

    const col = productsCollection({ sessionCursor: true });
    await col.initialFetch();

    expect(await db.products.get(PB_PRODUCT_ID)).toBeUndefined();
    expect(await db.deletions.get(stone.id)).toBeDefined();
  });

  it("échec de purge → transaction annulée (rollback upserts + curseur)", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T1),
      }),
    ]);

    await db.products.put(
      makeProductRecord({
        id: GHOST_PB_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    );

    const col = productsCollection({ sessionCursor: true });

    // Le hook Dexie « deleting » fait échouer la purge du ghost.
    const hook = (primKey: unknown, _obj: unknown, _tx: unknown): void => {
      if (primKey === GHOST_PB_ID) throw new Error("purge boom");
    };
    db.products.hook("deleting", hook);

    try {
      await expect(col.initialFetch()).rejects.toThrow("purge boom");

      // Transaction annulée : l'upsert du produit serveur est rollbacké, le
      // ghost est toujours là.
      expect(await db.products.get(PB_PRODUCT_ID)).toBeUndefined();
      expect(await db.products.get(GHOST_PB_ID)).toBeDefined();
    } finally {
      db.products.hook("deleting").unsubscribe(hook);
    }
  });
});
