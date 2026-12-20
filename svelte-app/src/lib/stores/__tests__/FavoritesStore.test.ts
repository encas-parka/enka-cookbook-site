/**
 * @vitest-environment happy-dom
 */

/**
 * FavoritesStore — contrat d'écriture personnelle hors db-sync (docs/svelte-app-testing.md).
 *
 * Transport PB factice : le mock pilote `pb.authStore` (getter `record`,
 * `save`, `onChange`) et journalise les `users.update`, pour épingler
 * l'optimisme, la file id-scopée, le drain avant refresh et les transitions
 * d'identité. Aucune Dexie, aucun registre, aucune souscription (gates).
 */

const favHarness = vi.hoisted(() => {
  type Listener = (
    token: string,
    record: Record<string, unknown> | null,
  ) => void;
  let currentRecord: Record<string, unknown> | null = {
    id: "user1",
    favorites: [],
  };
  const listeners: Listener[] = [];
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  let failNextUpdate: Error | null = null;
  let failNextRefresh: Error | null = null;
  let refreshCalls = 0;
  let refreshOrder: string[] = [];

  const emit = (value: Record<string, unknown> | null) => {
    for (const cb of [...listeners]) cb("token", value);
  };

  const pbMock = {
    authStore: {
      get token() {
        return "token";
      },
      get record() {
        return currentRecord;
      },
      save(_token: string, record: Record<string, unknown>) {
        currentRecord = record;
        emit(record);
      },
      onChange(cb: Listener) {
        listeners.push(cb);
        return () => {
          const idx = listeners.indexOf(cb);
          if (idx !== -1) listeners.splice(idx, 1);
        };
      },
    },
    collection(_name: string) {
      return {
        update: async (id: string, data: Record<string, unknown>) => {
          updates.push({ id, data });
          refreshOrder.push("update");
          if (failNextUpdate) {
            const err = failNextUpdate;
            failNextUpdate = null;
            throw err;
          }
          if (currentRecord?.id === id) {
            pbMock.authStore.save("token", { ...currentRecord, ...data });
          }
          return { ...currentRecord, ...data };
        },
      };
    },
  };

  return {
    pbMock,
    USER: "user1",
    updates,
    refreshOrder,
    get refreshCalls() {
      return refreshCalls;
    },
    setRecord(record: Record<string, unknown> | null) {
      currentRecord = record;
      emit(record);
    },
    getRecord() {
      return currentRecord;
    },
    failUpdateOnce(err: Error) {
      failNextUpdate = err;
    },
    failRefreshOnce(err: Error) {
      failNextRefresh = err;
    },
    async refresh() {
      refreshCalls++;
      refreshOrder.push("refresh");
      if (failNextRefresh) {
        const err = failNextRefresh;
        failNextRefresh = null;
        throw err;
      }
      // Le refresh serveur remplace le record local par sa valeur distante.
      pbMock.authStore.save("token", {
        id: currentRecord?.id ?? "user1",
        favorites: ["from-server"],
      });
    },
    reset() {
      // Deux transitions d'identité (visiteur puis user1) pour purger la file
      // ET remettre à zéro le TTL de fraîcheur du singleton.
      currentRecord = null;
      emit(null);
      currentRecord = { id: "user1", favorites: [] };
      failNextUpdate = null;
      failNextRefresh = null;
      refreshCalls = 0;
      refreshOrder.length = 0;
      updates.length = 0;
      localStorage.clear();
      emit(currentRecord);
    },
  };
});

vi.mock("$lib/db-sync/pb-sync", () => ({ pb: favHarness.pbMock }));
vi.mock("$lib/services/pb-auth", () => ({
  refreshAuthToken: () => favHarness.refresh(),
  PB_AUTH_STORAGE_KEY: "pocketbase_auth",
}));
vi.mock("$lib/utils/report-action-error", () => ({
  reportActionError: vi.fn(() => "Favori non synchronisé"),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";

import { reportActionError } from "$lib/utils/report-action-error";

import { favoritesStore } from "../FavoritesStore.svelte";

const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

describe("FavoritesStore — écriture, file, drain, identité", () => {
  beforeEach(() => {
    favHarness.reset();
    vi.mocked(reportActionError).mockClear();
  });

  it("bascule de façon optimiste et écrit le tableau complet dans users.favorites", async () => {
    await favoritesStore.toggle("recipe-a");
    expect(favoritesStore.has("recipe-a")).toBe(true);
    expect(favHarness.updates).toEqual([
      { id: "user1", data: { favorites: ["recipe-a"] } },
    ]);

    await favoritesStore.toggle("recipe-a");
    expect(favoritesStore.has("recipe-a")).toBe(false);
    expect(favHarness.updates.at(-1)).toEqual({
      id: "user1",
      data: { favorites: [] },
    });
  });

  it("garde l'état optimiste et file l'op si l'écriture échoue", async () => {
    favHarness.failUpdateOnce(new Error("réseau indisponible"));

    await favoritesStore.toggle("recipe-b");

    expect(favoritesStore.has("recipe-b")).toBe(true);
    const queued = JSON.parse(
      localStorage.getItem("enka-favorites-pending:user1") ?? "{}",
    );
    expect(queued.userId).toBe("user1");
    expect(queued.ops).toEqual([{ op: "add", recipeId: "recipe-b" }]);
  });

  it("rejoue la file au retour réseau ('online') puis vide la file", async () => {
    favHarness.failUpdateOnce(new Error("réseau indisponible"));
    await favoritesStore.toggle("recipe-c");

    window.dispatchEvent(new Event("online"));
    await settle();

    expect(localStorage.getItem("enka-favorites-pending:user1")).toBeNull();
    expect(favHarness.updates.at(-1)?.data).toEqual({
      favorites: ["recipe-c"],
    });
  });

  it("draine AVANT authRefresh — le refresh ne peut écraser une op locale", async () => {
    favHarness.failUpdateOnce(new Error("réseau indisponible"));
    await favoritesStore.toggle("recipe-d");
    favHarness.refreshOrder.length = 0;

    await favoritesStore.refreshAfterDrain();

    expect(favHarness.refreshOrder.indexOf("update")).toBeLessThan(
      favHarness.refreshOrder.indexOf("refresh"),
    );
  });

  it("ensureFresh ne rafraîchit qu'une fois par fenêtre de TTL", async () => {
    await favoritesStore.ensureFresh();
    expect(favHarness.refreshCalls).toBe(1);
    await favoritesStore.ensureFresh();
    expect(favHarness.refreshCalls).toBe(1);
  });

  it("refreshAfterDrain rejette quand le refresh serveur échoue (contrat orchestrateur)", async () => {
    const err = new Error("refresh refusé");
    favHarness.failRefreshOnce(err);

    await expect(favoritesStore.refreshAfterDrain()).rejects.toBe(err);
  });

  it("ensureFresh rejette au refus puis retente au prochain appel", async () => {
    const err = new Error("refresh refusé");
    favHarness.failRefreshOnce(err);

    await expect(favoritesStore.ensureFresh()).rejects.toBe(err);
    expect(favHarness.refreshCalls).toBe(1);

    await favoritesStore.ensureFresh();
    expect(favHarness.refreshCalls).toBe(2);
  });

  it("change d'identité : purge la file et ré-hydrate depuis le nouveau record", async () => {
    favHarness.failUpdateOnce(new Error("réseau indisponible"));
    await favoritesStore.toggle("recipe-e");
    expect(favoritesStore.has("recipe-e")).toBe(true);

    favHarness.setRecord({ id: "user2", favorites: ["recipe-f"] });
    await settle();

    expect(favoritesStore.has("recipe-e")).toBe(false);
    expect(favoritesStore.has("recipe-f")).toBe(true);
    expect(localStorage.getItem("enka-favorites-pending:user1")).toBeNull();
  });

  it("rejette une appartenant à un autre userId", async () => {
    localStorage.setItem(
      "enka-favorites-pending:user2",
      JSON.stringify({
        userId: "user2",
        ops: [{ op: "add", recipeId: "foreign" }],
      }),
    );
    favHarness.setRecord({ id: "user1", favorites: [] });

    window.dispatchEvent(new Event("online"));
    await settle();
    expect(favHarness.updates).toHaveLength(0);
  });

  it("add→remove→add hors ligne ne garde que l'ajout final", async () => {
    for (let i = 0; i < 3; i++) {
      favHarness.failUpdateOnce(new Error("hors ligne"));
      await favoritesStore.toggle("recipe-dedup");
    }

    const queued = JSON.parse(
      localStorage.getItem("enka-favorites-pending:user1") ?? "{}",
    );
    expect(queued.ops).toEqual([{ op: "add", recipeId: "recipe-dedup" }]);

    window.dispatchEvent(new Event("online"));
    await settle();
    expect(favoritesStore.has("recipe-dedup")).toBe(true);
  });

  it("garde la file après plusieurs échecs de drain — pas d'abandon", async () => {
    favHarness.failUpdateOnce(new Error("hors ligne"));
    await favoritesStore.toggle("recipe-retry");

    for (let i = 0; i < 4; i++) {
      favHarness.failUpdateOnce(new Error("hors ligne"));
      window.dispatchEvent(new Event("online"));
      await settle();
      const queued = JSON.parse(
        localStorage.getItem("enka-favorites-pending:user1") ?? "{}",
      );
      expect(queued.ops).toEqual([{ op: "add", recipeId: "recipe-retry" }]);
    }
  });

  it("signale l'échec d'écriture par le canal d'action", async () => {
    const err = new Error("hors ligne");
    favHarness.failUpdateOnce(err);

    await favoritesStore.toggle("recipe-toast");

    expect(vi.mocked(reportActionError)).toHaveBeenCalledWith(err, {
      context: "FavoritesStore.toggle",
    });
  });

  it("conflit d'identité inter-onglets : la file du compte sortant survit", async () => {
    favHarness.failUpdateOnce(new Error("hors ligne"));
    await favoritesStore.toggle("recipe-other-tab");
    expect(localStorage.getItem("enka-favorites-pending:user1")).not.toBeNull();

    // Le SDK réécrit authStore, puis l'événement `storage` marque la transition
    // externe (ordre réel : listener du SDK avant ceux de l'app).
    favHarness.setRecord({ id: "user2", favorites: ["recipe-etranger"] });
    window.dispatchEvent(
      new StorageEvent("storage", { key: "pocketbase_auth" }),
    );
    await settle();

    expect(localStorage.getItem("enka-favorites-pending:user1")).not.toBeNull();
    expect(favoritesStore.has("recipe-other-tab")).toBe(true);
    expect(favoritesStore.has("recipe-etranger")).toBe(false);
  });
});
