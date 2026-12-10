/**
 * @vitest-environment happy-dom
 */

/**
 * Clé d'intention — génération, réutilisation (mémoire / sessionStorage),
 * réconciliation par relecture. Seam : cibles factices, aucun réseau.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  IntentKey,
  clearPersistedIntentKeys,
  createWithIntent,
  intentSlot,
  intentSlots,
  reconcileIntent,
  reconcileIntents,
  type IntentCreateTarget,
} from "$lib/db-sync/intent-key";
import {
  armIdentityBarrier,
  resetIdentityBarrier,
} from "$lib/db-sync/identity-barrier";
import type { PassOutcome } from "$lib/db-sync/pass-outcomes";

const PB_ID = /^[a-z0-9]{15}$/;

interface Row {
  id: string;
  name: string;
  owner?: string;
}

type Payload = Omit<Row, "id">;

function makeTarget(seed: Row[] = []) {
  const records = new Map(seed.map((row) => [row.id, row]));

  const create = vi.fn(async (data: Payload & { id: string }) => {
    if (records.has(data.id)) {
      throw Object.assign(new Error("duplicate id"), { status: 400 });
    }
    const record = { ...data };
    records.set(data.id, record);
    return { ...record };
  });

  const view = vi.fn(async (id: string) => {
    const record = records.get(id);
    if (!record) {
      throw Object.assign(new Error("not found"), { status: 404 });
    }
    return { ...record };
  });

  const put = vi.fn(async () => undefined);
  const outcomes: PassOutcome[] = [];

  const target: IntentCreateTarget<Row, Payload> = {
    create,
    view,
    getTable: () => ({ put }),
    reportPassOutcome: (outcome) => outcomes.push(outcome),
  };

  return { target, records, create, view, put, outcomes };
}

describe("IntentKey — cycle de vie de la clé", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("génère un id PocketBase, réutilisé par slot et distinct entre slots", () => {
    const intent = new IntentKey("test-scope");

    const first = intent.key();
    const again = intent.key();
    const other = intent.key("line:1");

    expect(first).toMatch(PB_ID);
    expect(again).toBe(first);
    expect(other).toMatch(PB_ID);
    expect(other).not.toBe(first);
  });

  it("en mémoire, deux instances du même scope ne partagent rien", () => {
    const a = new IntentKey("memory-scope");
    const b = new IntentKey("memory-scope");

    expect(b.key()).not.toBe(a.key());
  });

  it("persistée, la clé survit à une nouvelle instance (rechargement)", () => {
    const before = new IntentKey("persisted-scope", { persist: true });
    const key = before.key();

    // Nouveau composant après reload : mémoire vide, sessionStorage intact.
    const after = new IntentKey("persisted-scope", { persist: true });
    expect(after.key()).toBe(key);
    expect(after.key("line:1")).not.toBe(key);
  });

  it("clear() efface les clés du scope (succès) et laisse les autres scopes", () => {
    const intent = new IntentKey("cleared-scope", { persist: true });
    const other = new IntentKey("other-scope", { persist: true });
    const key = intent.key();
    const otherKey = other.key();

    intent.clear();

    expect(new IntentKey("cleared-scope", { persist: true }).key()).not.toBe(
      key,
    );
    expect(new IntentKey("other-scope", { persist: true }).key()).toBe(
      otherKey,
    );
  });

  it("setItem en échec : la clé reste en mémoire puis est réécrite au retour du stockage", () => {
    const storageKey = `enka:intent:${encodeURIComponent("quota-scope")}:default`;
    const originalSetItem = Storage.prototype.setItem;
    const spy = vi
      .spyOn(window.sessionStorage, "setItem")
      .mockImplementation(function (this: Storage, key: string, value: string) {
        // Le probe de disponibilité passe ; seule l'écriture de la vraie clé
        // échoue (quota, mode privé).
        if (key === storageKey) throw new DOMException("QuotaExceededError");
        originalSetItem.call(this, key, value);
      });

    const intent = new IntentKey("quota-scope", { persist: true });
    const first = intent.key();
    expect(intent.key()).toBe(first);
    expect(sessionStorage.getItem(storageKey)).toBeNull();

    // Le stockage recouvre sa capacité : la valeur mémorisée est réécrite et
    // une nouvelle instance (rechargement) la relit.
    spy.mockRestore();
    expect(intent.key()).toBe(first);
    expect(sessionStorage.getItem(storageKey)).toBe(first);
    expect(new IntentKey("quota-scope", { persist: true }).key()).toBe(first);
  });

  it("clearPersistedIntentKeys purge tout le namespace d'intention seulement", () => {
    new IntentKey("logout-scope", { persist: true }).key();
    sessionStorage.setItem("unrelated", "keep");

    clearPersistedIntentKeys();

    expect(
      sessionStorage.getItem(
        `enka:intent:${encodeURIComponent("logout-scope")}:default`,
      ),
    ).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
  });
});

describe("intentSlot — identité de ligne, jamais position", () => {
  it("un slot suit la cible et l'identité, pas l'ordre de la sélection", () => {
    const before = intentSlots("event-a", ["p1:kg:1", "p2:kg:2"]);
    const reordered = intentSlots("event-a", ["p2:kg:2", "p1:kg:1"]);

    expect(reordered[0]).toBe(before[1]);
    expect(reordered[1]).toBe(before[0]);
    expect(intentSlots("event-b", ["p1:kg:1", "p2:kg:2"])[0]).not.toBe(
      before[0],
    );
  });

  it("retirer une ligne ne décale pas les suivantes ; une identité répétée a un rang", () => {
    const full = intentSlots("event-a", ["a", "b", "c"]);
    const withoutB = intentSlots("event-a", ["a", "c"]);
    expect(withoutB[1]).toBe(full[2]);

    const duplicates = intentSlots("event-a", ["a", "a"]);
    expect(duplicates[0]).toBe(intentSlot("event-a", "a", 0));
    expect(duplicates[1]).toBe(intentSlot("event-a", "a", 1));
    expect(duplicates[0]).not.toBe(duplicates[1]);
  });
});

describe("createWithIntent — création idempotente", () => {
  beforeEach(() => {
    sessionStorage.clear();
    resetIdentityBarrier();
  });

  it("transmet la clé comme id de création", async () => {
    const { target, create } = makeTarget();

    const created = await createWithIntent(
      target,
      { name: "Riz" },
      "intentkey000001",
    );

    expect(created.id).toBe("intentkey000001");
    expect(create).toHaveBeenCalledWith({
      name: "Riz",
      id: "intentkey000001",
    });
  });

  it("réponse perdue : relit sous la clé, retourne et miroite le record existant", async () => {
    const { target, put } = makeTarget([
      { id: "intentkey000002", name: "Riz" },
    ]);

    const created = await createWithIntent(
      target,
      { name: "Riz" },
      "intentkey000002",
    );

    expect(created.id).toBe("intentkey000002");
    expect(created.name).toBe("Riz");
    expect(put).toHaveBeenCalledWith({ id: "intentkey000002", name: "Riz" });
  });

  it("clé inconnue du serveur : l'erreur d'origine est relancée, rien n'est miroité", async () => {
    const { target, view, put } = makeTarget();
    const original = Object.assign(new Error("network unreachable"), {
      status: 0,
    });
    target.create = vi.fn(async () => {
      throw original;
    });

    await expect(
      createWithIntent(target, { name: "Riz" }, "intentkey000003"),
    ).rejects.toBe(original);

    expect(view).toHaveBeenCalledWith("intentkey000003");
    expect(put).not.toHaveBeenCalled();
  });

  it("accept refuse un record étranger : l'erreur d'origine est relancée", async () => {
    const { target, put } = makeTarget([
      { id: "intentkey000004", name: "Riz", owner: "someone-else" },
    ]);

    await expect(
      createWithIntent(
        target,
        { name: "Riz", owner: "me" },
        "intentkey000004",
        { accept: (record) => record.owner === "me" },
      ),
    ).rejects.toThrow("duplicate id");

    expect(put).not.toHaveBeenCalled();
  });

  it("un échec non ambigu sans enregistrement serveur relaie l'erreur réelle", async () => {
    const { target } = makeTarget();
    const validation = Object.assign(new Error("Invalid value"), {
      status: 400,
    });
    target.create = vi.fn(async () => {
      throw validation;
    });

    await expect(
      createWithIntent(target, { name: "" }, "intentkey000005"),
    ).rejects.toBe(validation);
  });

  it("miroir barré : purge pendant la relecture rend le record sans l'écrire", async () => {
    const id = "intentkey000010";
    const { target, put, outcomes } = makeTarget([{ id, name: "Riz" }]);
    const originalView = target.view;
    let armed = false;
    target.view = vi.fn(async (key: string) => {
      const found = await originalView(key);
      if (!armed) {
        armed = true;
        armIdentityBarrier();
      }
      return found;
    });
    const reconciled = await reconcileIntent(target, id);

    expect(reconciled).toMatchObject({ id, name: "Riz" });
    expect(put).not.toHaveBeenCalled();
    expect(outcomes).toEqual(["abandoned"]);
  });
});

describe("reconcileIntents — lot tout ou rien", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("retourne toutes les lignes quand toutes les clés existent", async () => {
    const { target } = makeTarget([
      { id: "intentkey000006", name: "A" },
      { id: "intentkey000007", name: "B" },
    ]);

    const records = await reconcileIntents(target, [
      "intentkey000006",
      "intentkey000007",
    ]);

    expect(records?.map((record) => record.name)).toEqual(["A", "B"]);
  });

  it("retourne null dès qu'une clé manque (lot non committé)", async () => {
    const { target } = makeTarget([{ id: "intentkey000008", name: "A" }]);

    const records = await reconcileIntents(target, [
      "intentkey000008",
      "intentkey000009",
    ]);

    expect(records).toBeNull();
  });
});
