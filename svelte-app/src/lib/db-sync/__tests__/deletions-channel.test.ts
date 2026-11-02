/**
 * @vitest-environment jsdom
 */

/**
 * Canal `deletions` — tombstones deletes serveur (ADR 0006, spec §8.1-§8.2).
 *
 * Seam : vrai canal + vrai Dexie (fake-indexeddb) + transport PB factice.
 * Contrats épinglés :
 *  - purge delta (fetch initial/revalidation) et purge SSE (événement reçu) ;
 *  - mapping complet targetCollection → table Dexie (11 collections +
 *    share_links) ;
 *  - tolérance : collection inconnue / notifications → no-op, jamais throw ;
 *  - purge d'identité : table `deletions` vidée + SSE désabonné ;
 *  - les tombstones restent en table (miroir) après purge de la cible.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import {
  createDeletionsChannel,
  type DeletionsChannel,
} from "$lib/db-sync/deletions-channel";
import { db } from "$lib/db-sync/pb-sync";
import type { DeletionRecord } from "$lib/db-sync/aw-db";

/** Timestamp PB canonique, décalé pour un ordre lexical stable. */
function pbStamp(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().replace("T", " ");
}

let stoneCounter = 0;

/** Tombstone PB-shaped (id 15 chars, created/updated) pour le fake. */
function makeTombstone(
  overrides: Partial<DeletionRecord> = {},
): DeletionRecord {
  stoneCounter++;
  const stamp = pbStamp(stoneCounter);
  return {
    id: `stone${String(stoneCounter).padStart(10, "0")}`,
    created: stamp,
    updated: stamp,
    targetCollection: "products",
    targetId: "product00000001",
    ...overrides,
  };
}

/** Seed direct dans une table Dexie par nom (typé lâche pour le mapping). */
async function putRow(
  tableName: string,
  row: Record<string, unknown>,
): Promise<void> {
  await db.table(tableName).put(row);
}

async function rowExists(tableName: string, id: string): Promise<boolean> {
  return (await db.table(tableName).get(id)) !== undefined;
}

describe("canal deletions", () => {
  let channel: DeletionsChannel;

  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await db.deletions.clear();
    stoneCounter = 0;
    channel = createDeletionsChannel();
  });

  it("purge delta — tombstone récupérée au fetch initial purge la cible", async () => {
    await putRow("products", { id: "product00000001" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000001",
    });
    currentFakePb().seed("deletions", [stone]);

    await channel.syncInitial();

    expect(await rowExists("products", "product00000001")).toBe(false);
    // Miroir conservé : la tombstone reste en table (le cron serveur la purge).
    expect(await db.deletions.get(stone.id)).toBeDefined();
  });

  it("purge delta — revalidation récupère une nouvelle tombstone et purge", async () => {
    const first = makeTombstone({
      targetCollection: "products",
      targetId: "product00000001",
      updated: pbStamp(0),
    });
    currentFakePb().seed("deletions", [first]);
    await channel.syncInitial();

    await putRow("products", { id: "product00000002" });
    const second = makeTombstone({
      targetCollection: "products",
      targetId: "product00000002",
      updated: pbStamp(60_000),
    });
    currentFakePb().putRecord("deletions", second);

    await channel.syncRevalidate();

    expect(await rowExists("products", "product00000002")).toBe(false);
    expect(await db.deletions.get(second.id)).toBeDefined();
  });

  it("purge SSE — une tombstone reçue en direct purge la cible", async () => {
    await putRow("products", { id: "product00000003" });
    await channel.setupRealtime();
    expect(channel.realtimeActive).toBe(true);

    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000003",
    });
    currentFakePb().emit("deletions", "create", stone);
    await waitForTick(5);

    expect(await rowExists("products", "product00000003")).toBe(false);
    // Pas de miroir local pour une tombstone consommée en direct.
    expect(await db.deletions.get(stone.id)).toBeUndefined();
  });

  it("tolérance — notifications et collection inconnue sont des no-op sans throw", async () => {
    const notifStone = makeTombstone({
      targetCollection: "notifications",
      targetId: "notif0000000001",
    });
    const unknownStone = makeTombstone({
      targetCollection: "collection_inconnue",
      targetId: "whatever0000001",
    });
    await db.deletions.put(notifStone);
    await db.deletions.put(unknownStone);

    // Aucune table client pour ces cibles : drain no-op, jamais de throw.
    await expect(channel.drain()).resolves.toBeUndefined();
    // Les tombstones restent en miroir (pas de table cible à purger).
    expect(await db.deletions.get(notifStone.id)).toBeDefined();
    expect(await db.deletions.get(unknownStone.id)).toBeDefined();
  });

  it("mapping complet — chaque targetCollection purge la bonne table Dexie", async () => {
    const mapping: Array<[string, string]> = [
      ["events", "events"],
      ["materiel", "materiels"],
      ["materiel_loan", "materielLoans"],
      ["products", "products"],
      ["purchases", "purchases"],
      ["recipes", "recipes"],
      ["teamdocs", "teamdocs"],
      ["event_materiel", "eventMateriels"],
      ["event_todos", "eventTodos"],
      ["ingredients", "ingredients"],
      ["categories", "categories"],
      ["share_links", "shareLinks"],
    ];

    for (const [targetCollection, tableName] of mapping) {
      const id = `map-${targetCollection}`;
      await putRow(tableName, { id });
      await db.deletions.put(makeTombstone({ targetCollection, targetId: id }));
    }

    await channel.drain();

    for (const [targetCollection, tableName] of mapping) {
      expect(
        await rowExists(tableName, `map-${targetCollection}`),
        `${targetCollection} → ${tableName}`,
      ).toBe(false);
    }
  });

  it("purge d'identité — vide la table deletions, désabonne le SSE", async () => {
    await db.deletions.put(makeTombstone());
    await db.deletions.put(makeTombstone());
    await channel.setupRealtime();
    expect(channel.realtimeActive).toBe(true);

    await channel.purgeLocal();

    expect(await db.deletions.count()).toBe(0);
    expect(channel.realtimeActive).toBe(false);
  });

  it("SSE delete (cron serveur) — retire le miroir local sans toucher la cible", async () => {
    await putRow("products", { id: "product00000004" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000004",
    });
    await db.deletions.put(stone);
    await channel.setupRealtime();

    currentFakePb().emit("deletions", "delete", stone);
    await waitForTick(5);

    expect(await db.deletions.get(stone.id)).toBeUndefined();
    // La cible n'est pas purgée par une suppression de tombstone.
    expect(await rowExists("products", "product00000004")).toBe(true);
  });

  it("loadCache — rejoue les tombstones locales au boot", async () => {
    await putRow("events", { id: "event0000000001" });
    await db.deletions.put(
      makeTombstone({
        targetCollection: "events",
        targetId: "event0000000001",
      }),
    );

    await channel.loadCache();

    expect(await rowExists("events", "event0000000001")).toBe(false);
  });
});
