/**
 * Aide barrée d'écriture locale — surface publique actionnée par ses jetons.
 *
 * Une purge ou un changement d'identité intercalé entre la lecture réseau et
 * l'écriture locale n'insère ni ne supprime de ligne : l'issue `abandoned`
 * seule est remontée, aucun verdict n'est posé par l'appelant.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Table } from "dexie";
import {
  armIdentityBarrier,
  captureIdentityMandate,
  resetIdentityBarrier,
} from "$lib/db-sync/identity-barrier";
import {
  deleteGuarded,
  mirrorGuarded,
  reconcileLocalGuarded,
} from "$lib/db-sync/local-write-barrier";
import type { PassOutcomeObserver } from "$lib/db-sync/pass-outcomes";

interface Doc {
  id: string;
  value: number;
}

function fakeTable() {
  const rows = new Map<string, Doc>();
  const put = vi.fn(async (row: Doc) => {
    rows.set(row.id, row);
    return row.id;
  });
  const del = vi.fn(async (id: string) => {
    rows.delete(id);
  });
  const bulkDel = vi.fn(async (ids: string[]) => {
    for (const id of ids) rows.delete(id);
  });
  const bulkP = vi.fn(async (docs: Doc[]) => {
    for (const doc of docs) rows.set(doc.id, doc);
  });
  return {
    rows,
    put,
    del,
    bulkDel,
    bulkP,
    table: {
      put,
      delete: del,
      bulkDelete: bulkDel,
      bulkPut: bulkP,
    } as unknown as Table<Doc>,
  };
}

describe("aide barrée — miroir d'une lecture", () => {
  beforeEach(() => resetIdentityBarrier());

  it("une purge intercalée n'écrit ni ligne ni données rendues", async () => {
    const { rows, put, table } = fakeTable();
    const outcomes: string[] = [];
    const onPassOutcome: PassOutcomeObserver = (outcome) =>
      outcomes.push(outcome);
    const record: Doc = { id: "r1", value: 1 };

    const result = await mirrorGuarded(
      {
        view: async () => {
          armIdentityBarrier();
          return record;
        },
        table,
      },
      "r1",
      { onPassOutcome },
    );

    expect(result).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
    expect(outcomes).toEqual(["abandoned"]);
  });

  it("sans transition, la ligne est écrite et le record rendu", async () => {
    const { rows, put, table } = fakeTable();
    const record: Doc = { id: "r1", value: 1 };

    const result = await mirrorGuarded(
      { view: async () => record, table },
      "r1",
    );

    expect(result).toEqual(record);
    expect(put).toHaveBeenCalledWith(record);
    expect(rows.get("r1")).toEqual(record);
  });

  it("un record refusé n'est pas écrit", async () => {
    const { rows, put, table } = fakeTable();
    const result = await mirrorGuarded(
      { view: async () => ({ id: "r1", value: 1 }), table },
      "r1",
      { accept: () => false },
    );

    expect(result).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("une lecture en échec notifie onReadError, sans écrire", async () => {
    const { rows, put, table } = fakeTable();
    const error = Object.assign(new Error("not found"), { status: 404 });
    const seen: unknown[] = [];

    const result = await mirrorGuarded(
      {
        view: async () => {
          throw error;
        },
        table,
      },
      "r1",
      { onReadError: (err) => seen.push(err) },
    );

    expect(result).toBeNull();
    expect(seen).toEqual([error]);
    expect(put).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });
});

describe("aide barrée — suppression locale", () => {
  beforeEach(() => resetIdentityBarrier());

  it("une transition pendant l'opération réseau n'efface pas la ligne", async () => {
    const { rows, del, table } = fakeTable();
    rows.set("r1", { id: "r1", value: 1 });
    const outcomes: string[] = [];

    const applied = await deleteGuarded(table, "r1", {
      before: async () => {
        armIdentityBarrier();
      },
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });

    expect(applied).toBe(false);
    expect(del).not.toHaveBeenCalled();
    expect(rows.has("r1")).toBe(true);
    expect(outcomes).toEqual(["abandoned"]);
  });

  it("sans transition, la ligne est supprimée", async () => {
    const { rows, del, table } = fakeTable();
    rows.set("r1", { id: "r1", value: 1 });

    const applied = await deleteGuarded(table, "r1");

    expect(applied).toBe(true);
    expect(del).toHaveBeenCalledWith("r1");
    expect(rows.has("r1")).toBe(false);
  });

  it("un mandat capturé à la livraison est revérifié à l'écriture", async () => {
    const { rows, del, table } = fakeTable();
    rows.set("r1", { id: "r1", value: 1 });
    const mandate = captureIdentityMandate();
    const outcomes: string[] = [];
    armIdentityBarrier();

    const applied = await deleteGuarded(table, "r1", {
      mandate,
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });

    expect(applied).toBe(false);
    expect(del).not.toHaveBeenCalled();
    expect(rows.has("r1")).toBe(true);
    expect(outcomes).toEqual(["abandoned"]);
  });
});

describe("aide barrée — réconciliation par diff", () => {
  beforeEach(() => resetIdentityBarrier());

  it("une purge entre bulkDelete et bulkPut n'insère rien et remonte abandoned", async () => {
    const { table, bulkDel, bulkP } = fakeTable();
    // La purge est déclenchée par la première écriture : le mandat change
    // APRÈS le bulkDelete, juste avant le bulkPut.
    bulkDel.mockImplementationOnce(async () => {
      armIdentityBarrier();
    });
    const outcomes: string[] = [];

    const applied = await reconcileLocalGuarded(
      table,
      { delete: ["gone"], put: [{ id: "stale", value: 1 }] },
      { onPassOutcome: (outcome) => outcomes.push(outcome) },
    );

    expect(applied).toBe(false);
    expect(bulkDel).toHaveBeenCalledWith(["gone"]);
    expect(bulkP).not.toHaveBeenCalled();
    expect(outcomes).toEqual(["abandoned"]);
  });

  it("sans transition, les deux lots sont écrits", async () => {
    const { rows, table, bulkDel, bulkP } = fakeTable();
    rows.set("gone", { id: "gone", value: 0 });

    const applied = await reconcileLocalGuarded(table, {
      delete: ["gone"],
      put: [{ id: "fresh", value: 1 }],
    });

    expect(applied).toBe(true);
    expect(bulkDel).toHaveBeenCalledWith(["gone"]);
    expect(bulkP).toHaveBeenCalledWith([{ id: "fresh", value: 1 }]);
    expect([...rows.keys()]).toEqual(["fresh"]);
  });
});
