/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — observations de lecture (seam `read-observations`).
 *
 * Contrats épinglés :
 *  - un échec de transport d'une lecture émet UNE observation et relance
 *    l'erreur (l'orchestrateur garde le verdict de passe) ;
 *  - le retry « delta 0 / local vide » ne double pas l'observation ;
 *  - une requête annulée ou une réponse 4xx n'émettent rien ;
 *  - une erreur Dexie après un réseau réussi n'est pas un échec de transport ;
 *  - un succès émet `ok` une seule fois, après la phase réseau et l'application
 *    locale lorsqu'elle a lieu.
 *
 * Seam : vraie `createSyncCollection` + vrai Dexie (fake-indexeddb) + fake PB.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type PocketBase from "pocketbase";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeProductRecord } from "../../stores/__tests__/harness/fixtures";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import { createSyncCollection, db, pb } from "$lib/db-sync/pb-sync";
import { INITIAL_PRESENCE, PresenceTracker } from "$lib/db-sync/presence";
import {
  onReadObservation,
  type ReadObservation,
} from "$lib/db-sync/read-observations";
import type { Products } from "$lib/types/pb";

const AT = 1_700_000_000_000;
const EVENT_A = "eventa000000001";
const PB_PRODUCT_ID = "t02product00001";
const GHOST_PB_ID = "ghost1234567890";

function clientError(status: number, isAbort = false): Error {
  return Object.assign(new Error(`status ${status}`), { status, isAbort });
}

function productsCollection() {
  return createSyncCollection<Products>(pb, db.products, "products", {
    sessionCursor: true,
  });
}

let stops: Array<() => void> = [];

/** Abonne un collecteur ; le désabonnement est posé en `afterEach`. */
function observe(): ReadObservation[] {
  const seen: ReadObservation[] = [];
  stops.push(onReadObservation((observation) => seen.push(observation)));
  return seen;
}

/** Câblage de `main.ts` : seul l'échec de transport atteint la présence. */
function wirePresence(tracker: PresenceTracker): void {
  stops.push(
    onReadObservation(({ outcome }) => {
      if (outcome === "transport-failure") tracker.recordTransportFailure();
    }),
  );
}

describe("pb-collection — observations de lecture", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
  });

  it("un échec de transport émet une observation et relance l'erreur", async () => {
    const error = clientError(0);
    currentFakePb().failNextFetch("products", error);
    const seen = observe();

    await expect(productsCollection().initialFetch()).rejects.toBe(error);

    expect(seen).toEqual([{ outcome: "transport-failure" }]);
  });

  it("le retry « delta 0 / local vide » n'émet qu'une observation", async () => {
    const error = clientError(0);
    let calls = 0;
    const client = {
      filter: (raw: string) => raw,
      collection: () => ({
        getFullList: async () => {
          calls++;
          if (calls === 2) throw error;
          return [];
        },
      }),
    } as unknown as PocketBase;
    const col = createSyncCollection<Products>(client, db.products, "products");
    const seen = observe();

    await expect(col.initialFetch()).rejects.toBe(error);

    expect(calls).toBe(2);
    expect(seen).toEqual([{ outcome: "transport-failure" }]);
  });

  it("une requête annulée n'émet aucune observation", async () => {
    const error = clientError(0, true);
    currentFakePb().failNextFetch("products", error);
    const seen = observe();

    await expect(productsCollection().initialFetch()).rejects.toBe(error);

    expect(seen).toEqual([]);
  });

  it("une réponse 4xx n'émet aucune observation", async () => {
    const error = clientError(403);
    currentFakePb().failNextFetch("products", error);
    const seen = observe();

    await expect(productsCollection().initialFetch()).rejects.toBe(error);

    expect(seen).toEqual([]);
  });

  it("une erreur Dexie après un réseau réussi n'est pas un échec de transport", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(new Date("2026-01-10T09:00:00.000Z")),
      }),
    ]);
    await db.products.put(
      makeProductRecord({
        id: GHOST_PB_ID,
        eventId: EVENT_A,
        updated: pbDate(new Date("2026-01-10T09:00:00.000Z")),
      }),
    );
    const seen = observe();

    const hook = (primKey: unknown, _obj: unknown, _tx: unknown): void => {
      if (primKey === GHOST_PB_ID) throw new Error("purge boom");
    };
    db.products.hook("deleting", hook);
    try {
      await expect(productsCollection().initialFetch()).rejects.toThrow(
        "purge boom",
      );
      expect(seen).toEqual([]);
    } finally {
      db.products.hook("deleting").unsubscribe(hook);
    }
  });

  it("un succès émet `ok` une seule fois", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(new Date("2026-01-10T09:00:00.000Z")),
      }),
    ]);
    const seen = observe();

    await productsCollection().initialFetch();

    expect(seen).toEqual([{ outcome: "ok" }]);
    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
  });

  it("une passe abandonnée par purge n'émet aucun `ok`", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(new Date("2026-01-10T09:00:00.000Z")),
      }),
    ]);
    const col = productsCollection();
    const gate = currentFakePb().deferFetch("products");
    const seen = observe();

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => currentFakePb().fetchCalls("products").length === 1,
      "le fetch est parti",
    );
    await col.clearLocal();
    gate.release();
    await inFlight;

    expect(seen).toEqual([]);
    expect(await db.products.count()).toBe(0);
  });
});

describe("présence — consommation des observations de lecture", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
  });

  it("une lecture de page échouée allume le badge sans passe d'orchestrateur", async () => {
    const tracker = new PresenceTracker(() => AT);
    wirePresence(tracker);
    currentFakePb().failNextFetch("products", clientError(0));

    await expect(productsCollection().initialFetch()).rejects.toThrow();

    expect(tracker.status).toBe("unreachable");
    expect(tracker.state.observedAt).toBe(AT);
    expect(tracker.needsProbe).toBe(true);
  });

  it("une requête annulée ne change pas l'état de présence", async () => {
    const tracker = new PresenceTracker(() => AT);
    const listener = vi.fn();
    tracker.subscribe(listener);
    wirePresence(tracker);
    currentFakePb().failNextFetch("products", clientError(0, true));

    await expect(productsCollection().initialFetch()).rejects.toThrow();

    expect(tracker.state).toBe(INITIAL_PRESENCE);
    expect(listener).not.toHaveBeenCalled();
  });

  it("un succès de lecture n'écrit rien dans presence", async () => {
    const tracker = new PresenceTracker(() => AT);
    const listener = vi.fn();
    tracker.subscribe(listener);
    wirePresence(tracker);
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(new Date("2026-01-10T09:00:00.000Z")),
      }),
    ]);

    await productsCollection().initialFetch();

    expect(tracker.state).toBe(INITIAL_PRESENCE);
    expect(listener).not.toHaveBeenCalled();
  });
});
