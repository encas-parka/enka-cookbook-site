/**
 * @vitest-environment happy-dom
 */

/**
 * Barrière d'identité et issue de passe de `createSyncCollection`.
 *
 * Contrats épinglés :
 *  - une passe complétée rend `complete` et une seule observation `ok` ;
 *  - une purge intercalée pendant le réseau ne laisse ni ligne ni curseur,
 *    rend `abandoned`, n'émet aucun `ok` et ne ment pas dans son log ;
 *  - une confirmation abandonnée ne fait ni `put` ni rollback, rend son
 *    record et observe l'abandon (create/update/remove/batch/upsert/bulk*) ;
 *  - un scope qui exige une identité sans jeton armé est refusé, et une passe
 *    dont le jeton a été désarmé est `skipped`, sans réseau ni écriture.
 *
 * Seam : vraie fabrique + vrai Dexie (fake-indexeddb) + transport factice dont
 * les réponses sont retenues par un gate. La barrière est actionnée par son API
 * publique (`armIdentityBarrier`, `clearLocal`), jamais par un espion interne.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeProductRecord } from "../../stores/__tests__/harness/fixtures";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import {
  armIdentityBarrier,
  createSyncBatch,
  createSyncCollection,
  db,
  pb,
  resetIdentityBarrier,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";
import {
  onReadObservation,
  type ReadObservation,
} from "$lib/db-sync/read-observations";

const E1 = "t01event00000e1";
const T_OLD = pbDate(new Date("2026-01-10T09:00:00.000Z"));

function record(id: string) {
  return makeProductRecord({ id, eventId: E1, updated: T_OLD });
}

/** Collection observée : une issue par passe, collectée dans l'ordre. */
function observed(options: { requiresIdentity?: boolean } = {}) {
  const outcomes: PassOutcome[] = [];
  const col = createSyncCollection(pb, db.products, "products", {
    ...options,
    onPassOutcome: (outcome) => outcomes.push(outcome),
  });
  return { col, outcomes };
}

/** Retient une méthode d'écriture du service PB jusqu'à `release()`. */
function gateWrite(method: "create" | "update" | "delete") {
  const fakePb = currentFakePb();
  const realCollection = fakePb.collection.bind(fakePb);
  let called = false;
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  const spy = vi
    .spyOn(fakePb, "collection")
    .mockImplementation((name: string) => {
      const service = realCollection(name) as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >;
      return {
        ...service,
        [method]: async (...args: unknown[]) => {
          called = true;
          await promise;
          return service[method](...args);
        },
      };
    });
  return { promise, release, called: () => called, spy };
}

/** Retient `createBatch().send()` — commune aux lots, upsert et bulk*. */
function gateBatchSend() {
  const fakePb = currentFakePb();
  const realCreateBatch = fakePb.createBatch.bind(fakePb);
  let called = false;
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  const spy = vi.spyOn(fakePb, "createBatch").mockImplementation(() => {
    const batch = realCreateBatch() as unknown as { send(): Promise<unknown> };
    const realSend = batch.send.bind(batch);
    batch.send = async () => {
      called = true;
      await promise;
      return realSend();
    };
    return batch as ReturnType<typeof fakePb.createBatch>;
  });
  return { promise, release, called: () => called, spy };
}

let stops: Array<() => void> = [];

function observeReads(): ReadObservation[] {
  const seen: ReadObservation[] = [];
  stops.push(onReadObservation((observation) => seen.push(observation)));
  return seen;
}

describe("pb-collection — issue de passe et barrière", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    resetIdentityBarrier();
  });

  afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
    vi.restoreAllMocks();
  });

  it("une collection dont le scope exige une identité sans jeton armé est refusée", () => {
    expect(() =>
      createSyncCollection(pb, db.products, "products", {
        requiresIdentity: true,
      }),
    ).toThrow(/no identity token armed/);
  });

  it("une passe complétée rend complete et une seule observation ok", async () => {
    currentFakePb().seed("products", [record("t01prod00000001")]);
    armIdentityBarrier();
    const { col, outcomes } = observed({ requiresIdentity: true });
    const reads = observeReads();

    await col.initialFetch();

    expect(outcomes).toEqual(["complete"]);
    expect(reads).toEqual([{ outcome: "ok" }]);
    expect(await db.products.get("t01prod00000001")).toBeDefined();
  });

  it("une passe skipped sans jeton armé ne fait ni réseau ni écriture", async () => {
    armIdentityBarrier();
    const { col, outcomes } = observed({ requiresIdentity: true });
    resetIdentityBarrier();
    const reads = observeReads();

    await col.initialFetch();

    expect(outcomes).toEqual(["skipped"]);
    expect(currentFakePb().fetchCalls("products")).toHaveLength(0);
    expect(await db.products.count()).toBe(0);
    expect(reads).toEqual([]);
  });

  it("un échec réseau rend failed et n'émet pas de ok", async () => {
    const error = Object.assign(new Error("down"), { status: 0 });
    currentFakePb().failNextFetch("products", error);
    const { col, outcomes } = observed();
    const reads = observeReads();

    await expect(col.initialFetch()).rejects.toBe(error);

    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([{ outcome: "transport-failure" }]);
  });

  it("purge pendant un fetch : ni ligne ni curseur, abandoned, aucun ok, log honnête", async () => {
    currentFakePb().seed("products", [record("t01prod00000002")]);
    const { col, outcomes } = observed();
    const reads = observeReads();
    const gate = currentFakePb().deferFetch("products");
    const logs: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      });

    try {
      const inFlight = col.initialFetch();
      await waitForCondition(
        () => currentFakePb().fetchCalls("products").length === 1,
        "le fetch est parti",
      );

      await col.clearLocal();
      gate.release();
      await inFlight;
    } finally {
      logSpy.mockRestore();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(reads).toEqual([]);
    expect(await db.products.count()).toBe(0);
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(logs.some((line) => line.includes("records synced"))).toBe(false);
  });

  it("create/update/remove/lot confirmés remontent complete", async () => {
    const id = "t01prod00000020";
    await db.products.put(record(id));
    currentFakePb().seed("products", [record(id)]);
    const { col, outcomes } = observed();

    await col.create(record("t01prod00000021"));
    await col.update(id, { name: "confirmé" });
    await col.remove(id);
    await col.createBatch().create(record("t01prod00000022")).send();

    expect(outcomes).toEqual(["complete", "complete", "complete", "complete"]);
  });

  it("create abandonné : record rendu, ni put ni rollback", async () => {
    const { col, outcomes } = observed();
    const gate = gateWrite("create");

    try {
      const pending = col.create({ id: "t01prod00000003", eventId: E1 });
      await waitForCondition(() => gate.called(), "le create est parti");

      await col.clearLocal();
      const put = vi.spyOn(db.products, "put");
      gate.release();
      const confirmed = await pending;

      expect(confirmed.id).toBe("t01prod00000003");
      expect(put).not.toHaveBeenCalled();
    } finally {
      gate.spy.mockRestore();
      vi.restoreAllMocks();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(await db.products.count()).toBe(0);
  });

  it("update abandonné : record rendu, ni put ni rollback", async () => {
    const id = "t01prod00000004";
    await db.products.put(record(id));
    currentFakePb().seed("products", [record(id)]);
    const { col, outcomes } = observed();
    const gate = gateWrite("update");

    try {
      const pending = col.update(id, { name: "modifié" });
      await waitForCondition(() => gate.called(), "le update est parti");

      await col.clearLocal();
      const put = vi.spyOn(db.products, "put");
      gate.release();
      const confirmed = await pending;

      expect(confirmed.id).toBe(id);
      expect(put).not.toHaveBeenCalled();
    } finally {
      gate.spy.mockRestore();
      vi.restoreAllMocks();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(await db.products.get(id)).toBeUndefined();
  });

  it("remove abandonné : aucun rollback ne réinsère la ligne", async () => {
    const id = "t01prod00000005";
    await db.products.put(record(id));
    currentFakePb().seed("products", [record(id)]);
    const { col, outcomes } = observed();
    const gate = gateWrite("delete");

    try {
      const pending = col.remove(id);
      await waitForCondition(() => gate.called(), "le delete est parti");

      await col.clearLocal();
      const put = vi.spyOn(db.products, "put");
      gate.release();
      await pending;

      expect(put).not.toHaveBeenCalled();
    } finally {
      gate.spy.mockRestore();
      vi.restoreAllMocks();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(await db.products.get(id)).toBeUndefined();
  });

  it("lot abandonné : records rendus, ni confirmation ni rollback", async () => {
    const { col, outcomes } = observed();
    const gate = gateBatchSend();

    try {
      const pending = col
        .createBatch()
        .create(record("t01prod00000006"))
        .send();
      await waitForCondition(() => gate.called(), "le lot est parti");

      await col.clearLocal();
      const bulkPut = vi.spyOn(db.products, "bulkPut");
      gate.release();
      const { records } = await pending;

      expect(records.map((row) => row.id)).toEqual(["t01prod00000006"]);
      expect(bulkPut).not.toHaveBeenCalled();
    } finally {
      gate.spy.mockRestore();
      vi.restoreAllMocks();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(await db.products.count()).toBe(0);
  });

  it("upsert et bulk* passent par la même confirmation barrée", async () => {
    const { col, outcomes } = observed();

    const run = async (
      send: () => Promise<unknown>,
      expectedIds: string[],
    ): Promise<void> => {
      const gate = gateBatchSend();
      try {
        const pending = send();
        await waitForCondition(
          () => gate.called(),
          "la confirmation est partie",
        );

        await col.clearLocal();
        const bulkPut = vi.spyOn(db.products, "bulkPut");
        gate.release();
        const results: unknown = await pending;
        const rows = Array.isArray(results)
          ? results
          : "records" in (results as object)
            ? (results as { records: { id: string }[] }).records
            : [results as { id: string }];

        expect(rows.map((row) => row.id)).toEqual(expectedIds);
        expect(bulkPut).not.toHaveBeenCalled();
      } finally {
        gate.spy.mockRestore();
        vi.restoreAllMocks();
      }
    };

    await run(() => col.upsert(record("t01prod00000007")), ["t01prod00000007"]);
    await run(
      () =>
        col.bulkCreate([record("t01prod00000008"), record("t01prod00000009")]),
      ["t01prod00000008", "t01prod00000009"],
    );

    expect(outcomes).toEqual(["abandoned", "abandoned"]);
    expect(await db.products.count()).toBe(0);
  });

  it("createSyncBatch abandonné : issue portée par l'option du lot", async () => {
    const { col } = observed();
    const outcomes: PassOutcome[] = [];
    const batch = createSyncBatch(pb, {
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });
    const gate = gateBatchSend();

    try {
      batch.collection("products").create(record("t01prod00000010"));
      const pending = batch.send();
      await waitForCondition(() => gate.called(), "le lot est parti");

      await col.clearLocal();
      const bulkPut = vi.spyOn(db.products, "bulkPut");
      gate.release();
      const { records } = await pending;

      expect(records.map((row) => row.id)).toEqual(["t01prod00000010"]);
      expect(bulkPut).not.toHaveBeenCalled();
    } finally {
      gate.spy.mockRestore();
      vi.restoreAllMocks();
    }

    expect(outcomes).toEqual(["abandoned"]);
    expect(await db.products.count()).toBe(0);
  });
});
