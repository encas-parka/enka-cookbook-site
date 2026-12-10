/**
 * @vitest-environment happy-dom
 */

/**
 * locksService — contrat du socle de verrouillage (collection `locks`).
 *
 * La migration du lock recette (ex-champ `recipes.lockedBy`) repose sur ce
 * contrat : TTL via `expiresAt`, refus du lock actif d'autrui, takeover du
 * lock expiré, heartbeat = ré-acquisition, release typé (ReleaseOutcome :
 * 404 → freed:false, succès → freed:true, panne → ok:false). Le fake PB
 * transporte les mêmes sémantiques 404/CRUD que le serveur.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { locksService } from "$lib/services/pb-locks";

const T0 = new Date("2026-06-01T12:00:00.000Z");
const future = () => pbDate(new Date(Date.now() + 7 * 60 * 1000));
const past = () => pbDate(new Date(Date.now() - 60 * 1000));

function lockRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "recipe_r1",
    userId: "user_a",
    userName: "alice",
    expiresAt: future(),
    created: pbDate(T0),
    updated: pbDate(T0),
    ...overrides,
  };
}

describe("locksService — contrat du verrou", () => {
  beforeEach(() => {
    currentFakePb().reset();
    // L'instance fake est un singleton : restaurer les propriétés espionnées
    // par les tests précédents (sinon le bind capture le mock voisin).
    vi.restoreAllMocks();
  });

  it("getLock : 404 → null", async () => {
    expect(await locksService.getLock("recipe_absent")).toBeNull();
  });

  it("getLock : actif → Lock normalisé", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    const lock = await locksService.getLock("recipe_r1");
    expect(lock).toMatchObject({ id: "recipe_r1", userId: "user_a" });
  });

  it("getLock : expiré → null", async () => {
    currentFakePb().seed("locks", [lockRecord({ expiresAt: past() })]);
    expect(await locksService.getLock("recipe_r1")).toBeNull();
  });

  it("acquireLock : sans document → crée et renvoie le verrou créé", async () => {
    const lock = await locksService.acquireLock("recipe_r1", "user_b", "bob");
    expect(lock).toMatchObject({
      id: "recipe_r1",
      userId: "user_b",
      userName: "bob",
    });
    const stored = await locksService.getLock("recipe_r1");
    expect(stored).toMatchObject({ userId: "user_b", userName: "bob" });
  });

  it("acquireLock : actif d'autrui → renvoie le verrou détenu, sans écriture", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    const lock = await locksService.acquireLock("recipe_r1", "user_b", "bob");
    // Le refus transporte l'état : l'appelant verrouille la page immédiatement
    expect(lock.userId).toBe("user_a");
    expect(await locksService.getLock("recipe_r1")).toMatchObject({
      userId: "user_a",
    });
  });

  it("acquireLock : même utilisateur → heartbeat (refresh du TTL)", async () => {
    currentFakePb().seed("locks", [lockRecord({ expiresAt: future() })]);
    const lock = await locksService.acquireLock("recipe_r1", "user_a", "alice");
    expect(lock.userId).toBe("user_a");
    expect(new Date(lock.expiresAt).getTime()).toBeGreaterThan(
      Date.now() + 6 * 60 * 1000,
    );
  });

  it("acquireLock : expiré d'autrui → takeover", async () => {
    currentFakePb().seed("locks", [lockRecord({ expiresAt: past() })]);
    const lock = await locksService.acquireLock("recipe_r1", "user_b", "bob");
    expect(lock).toMatchObject({ userId: "user_b" });
    expect(await locksService.getLock("recipe_r1")).toMatchObject({
      userId: "user_b",
    });
  });

  it("acquireLock : erreur serveur au getOne (non 404) → lève (panne ≠ refus)", async () => {
    const fakePb = currentFakePb();
    const original = fakePb.collection.bind(fakePb);
    vi.spyOn(fakePb, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name === "locks") {
        return {
          ...api,
          getOne: async () => {
            throw { status: 500, message: "boom" };
          },
        };
      }
      return api;
    });

    await expect(
      locksService.acquireLock("recipe_r1", "user_b", "bob"),
    ).rejects.toMatchObject({ status: 500 });
  });

  it("acquireLock : course de création (400 not_unique) → lève", async () => {
    const fakePb = currentFakePb();
    const original = fakePb.collection.bind(fakePb);
    vi.spyOn(fakePb, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name === "locks") {
        return {
          ...api,
          create: async () => {
            throw { status: 400, message: "Failed to create record." };
          },
        };
      }
      return api;
    });

    await expect(
      locksService.acquireLock("recipe_r1", "user_b", "bob"),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("releaseLock : réinitialise le verrou → {ok:true, freed:true}", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: true, freed: true });
    expect(await locksService.getLock("recipe_r1")).toBeNull();
  });

  it("releaseLock : verrou absent (404) → {ok:true, freed:false}", async () => {
    await expect(
      locksService.releaseLock("recipe_absent", "user_a"),
    ).resolves.toEqual({ ok: true, freed: false });
  });

  it("releaseLock : verrou d'autrui → {ok:true, freed:false}, aucune écriture", async () => {
    currentFakePb().seed("locks", [lockRecord({ userId: "user_b" })]);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: true, freed: false });
    expect(await locksService.getLock("recipe_r1")).toMatchObject({
      userId: "user_b",
    });
  });

  it("releaseLock : updated différent (instance concurrente) → freed:false", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    const stale = pbDate(new Date(T0.getTime() - 1000));
    await expect(
      locksService.releaseLock("recipe_r1", "user_a", stale),
    ).resolves.toEqual({ ok: true, freed: false });
    expect(await locksService.getLock("recipe_r1")).toMatchObject({
      userId: "user_a",
    });
  });

  it("releaseLock : updated attendu → libère", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a", pbDate(T0)),
    ).resolves.toEqual({ ok: true, freed: true });
    expect(await locksService.getLock("recipe_r1")).toBeNull();
  });

  /** Fait échouer l'update PB de la collection `locks` avec le statut donné. */
  function failReleaseWith(status: number): void {
    const fakePb = currentFakePb();
    const original = fakePb.collection.bind(fakePb);
    vi.spyOn(fakePb, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name === "locks") {
        return {
          ...api,
          update: async () => {
            throw { status, message: "boom" };
          },
        };
      }
      return api;
    });
  }

  it("releaseLock : panne réseau (status 0) → {ok:false, reason:network}", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    failReleaseWith(0);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: false, reason: "network" });
  });

  it("releaseLock : 5xx → {ok:false, reason:network}", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    failReleaseWith(503);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: false, reason: "network" });
  });

  it("releaseLock : 401 et 403 → {ok:false, reason:denied}", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    failReleaseWith(401);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: false, reason: "denied" });
    vi.restoreAllMocks();
    currentFakePb().seed("locks", [lockRecord()]);
    failReleaseWith(403);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: false, reason: "denied" });
  });

  it("releaseLock : autre statut → {ok:false, reason:unknown}", async () => {
    currentFakePb().seed("locks", [lockRecord()]);
    failReleaseWith(400);
    await expect(
      locksService.releaseLock("recipe_r1", "user_a"),
    ).resolves.toEqual({ ok: false, reason: "unknown" });
  });
});
