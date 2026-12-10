/**
 * @vitest-environment happy-dom
 */

/**
 * File de fetch par collection + périmètre, et barrière d'identité (ADR 0008).
 *
 * Contrats épinglés :
 *  - un full et un delta simultanés sont SÉRIALISÉS : le second part après le
 *    premier et lit le curseur que celui-ci vient d'écrire — il n'est ni joint
 *    ni annulé ;
 *  - deux périmètres distincts (`scopeKey`) ne se sérialisent pas entre eux ;
 *  - `resetCursor` passe par la même file : le curseur écrit par une passe en
 *    vol ne peut plus annuler le reset ;
 *  - une purge d'identité pendant un fetch lent laisse la table ET le curseur
 *    vides (l'écriture renonce dans la transaction) ;
 *  - un échec de passe libère la file : l'opération suivante part quand même.
 *
 * Seam : vraie `createSyncCollection` + vrai Dexie (fake-indexeddb) + transport
 * factice dont les `getFullList` sont retenus par `deferFetch`.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeProductRecord } from "../../stores/__tests__/harness/fixtures";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import {
  createSyncCollection,
  db,
  pb,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";

const E1 = "t13event00000e1";
const E2 = "t13event00000e2";

const T_OLD = pbDate(new Date("2026-01-10T09:00:00.000Z"));
const T_MID = pbDate(new Date("2026-02-10T09:00:00.000Z"));

const eventFilter = (eventId: string) => ({
  filter: ["eventId = {:eventId}", { eventId }] as [
    string,
    Record<string, unknown>,
  ],
  scopeKey: eventId,
});

const products = createSyncCollection(pb, db.products, "products", {
  scopeField: "eventId",
});

describe("pb-collection — file de fetch", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("un delta arrivé pendant un full part après lui, avec le curseur du full", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [
      makeProductRecord({ id: "t13prod00000001", eventId: E1, updated: T_OLD }),
      makeProductRecord({ id: "t13prod00000003", eventId: E1, updated: T_MID }),
    ]);

    const gate = fakePb.deferFetch("products");
    const full = products.initialFetch(eventFilter(E1));
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === 1,
      "le full est parti",
    );

    const delta = products.revalidate(eventFilter(E1));
    // Sérialisation : le delta n'est PAS parti pendant le full (l'ancien gate
    // de store l'aurait joint, l'ancien moteur l'aurait laissé filer).
    await waitForTick(3);
    expect(fakePb.fetchCalls("products")).toHaveLength(1);

    gate.release();
    await Promise.all([full, delta]);

    const calls = fakePb.fetchCalls("products");
    expect(calls).toHaveLength(2);
    // Le delta a lu le curseur écrit par le full (ordre effectif, pas seulement
    // un compteur d'appels).
    expect(calls[1].filter).toContain(T_MID);
    expect(await db.products.count()).toBe(2);
  });

  it("deux périmètres distincts ne se sérialisent pas", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [
      makeProductRecord({ id: "t13prod00000001", eventId: E1, updated: T_OLD }),
      makeProductRecord({ id: "t13prod00000002", eventId: E2, updated: T_MID }),
    ]);

    const gate = fakePb.deferFetch("products");
    const e1 = products.initialFetch(eventFilter(E1));
    const e2 = products.initialFetch(eventFilter(E2));

    await waitForCondition(
      () => fakePb.fetchCalls("products").length === 2,
      "les deux périmètres sont partis en parallèle",
    );

    gate.release();
    await Promise.all([e1, e2]);
    expect(await db.products.count()).toBe(2);
  });

  it("resetCursor en file : le curseur d'un fetch en vol ne l'annule pas", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [
      makeProductRecord({ id: "t13prod00000001", eventId: E1, updated: T_OLD }),
    ]);
    await products.initialFetch(eventFilter(E1));
    expect((await db.syncMeta.get(`products:${E1}`))!.lastSync).toBe(T_OLD);

    // Mutation servie par la passe suivante : elle écrira T_MID.
    fakePb.putRecord(
      "products",
      makeProductRecord({
        id: "t13prod00000003",
        eventId: E1,
        updated: T_MID,
      }),
    );

    const gate = fakePb.deferFetch("products");
    const inFlight = products.initialFetch(eventFilter(E1));
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === 2,
      "la passe est partie",
    );

    let resetSettled = false;
    const reset = products.resetCursor(E1).then(() => {
      resetSettled = true;
    });
    await waitForTick(3);
    // Le reset attend la passe en vol : sans la file, il supprimait le curseur
    // pendant le réseau et la passe le réécrivait juste après.
    expect(resetSettled).toBe(false);

    gate.release();
    await Promise.all([inFlight, reset]);

    expect(await db.syncMeta.get(`products:${E1}`)).toBeUndefined();
    // La passe a bien fait son travail avant le reset — rien n'est annulé.
    expect(await db.products.get("t13prod00000003")).toBeDefined();
  });

  it("un échec de passe libère la file", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [
      makeProductRecord({ id: "t13prod00000001", eventId: E1, updated: T_OLD }),
    ]);

    const spy = vi.spyOn(db.products, "put").mockImplementationOnce(() => {
      throw new Error("simulated upsert failure");
    });
    try {
      await expect(products.initialFetch(eventFilter(E1))).rejects.toThrow(
        "simulated upsert failure",
      );
    } finally {
      spy.mockRestore();
    }

    // La file n'est pas restée bloquée sur le rejet.
    await products.initialFetch(eventFilter(E1));
    expect(await db.products.count()).toBe(1);
  });

  it("purge d'identité pendant un fetch lent : ni ligne, ni curseur", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("products", [
      makeProductRecord({ id: "t13prod00000001", eventId: E1, updated: T_OLD }),
      makeProductRecord({ id: "t13prod00000003", eventId: E1, updated: T_MID }),
    ]);

    const outcomes: PassOutcome[] = [];
    const guarded = createSyncCollection(pb, db.products, "products", {
      scopeField: "eventId",
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });
    const gate = fakePb.deferFetch("products");
    const inFlight = guarded.initialFetch(eventFilter(E1));
    await waitForCondition(
      () => fakePb.fetchCalls("products").length === 1,
      "le fetch est parti",
    );

    // Logout : purge d'identité pendant que la réponse est encore en vol.
    await guarded.clearLocal();
    gate.release();
    await inFlight;

    expect(await db.products.count()).toBe(0);
    expect(await db.syncMeta.get(`products:${E1}`)).toBeUndefined();
    expect(outcomes).toEqual(["abandoned"]);
  });
});
