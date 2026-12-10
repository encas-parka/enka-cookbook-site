/**
 * @vitest-environment happy-dom
 */

/**
 * `createEditLock` — P1–P10, jeton d'écriture et observation.
 *
 * Faux `locksService` module-mocké : chaque acquire renvoie une promesse
 * différée que le test résout au moment voulu (courses acquisition/refresh en
 * vol, souscription tardive), et un journal d'appels réseau prouve l'ordre de
 * la file sérialisée. Fake timers pour l'intervalle de heartbeat.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  type Deferred<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
  };

  function defer<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const calls: string[] = [];
  const acquireArgs: Array<{
    resourceId: string;
    userId: string;
    userName: string;
  }> = [];
  const releaseArgs: Array<{ resourceId: string; userId: string }> = [];
  let acquireQueue: Array<Deferred<any>> = [];
  let getLockImpl: (() => Promise<any>) | null = null;
  let releaseImpl: (() => Promise<any>) | null = null;
  let subscribeDeferred: Deferred<() => void> | null = null;
  let sseCallback: ((lock: any) => void) | null = null;
  let unsubCalls = 0;

  function reset(): void {
    calls.length = 0;
    acquireArgs.length = 0;
    releaseArgs.length = 0;
    acquireQueue = [];
    getLockImpl = null;
    releaseImpl = null;
    subscribeDeferred = null;
    sseCallback = null;
    unsubCalls = 0;
  }

  const locksService = {
    getLock: vi.fn((_resourceId: string) => {
      calls.push("getLock");
      return getLockImpl ? getLockImpl() : Promise.resolve(null);
    }),
    acquireLock: vi.fn(
      (resourceId: string, userId: string, userName: string) => {
        acquireArgs.push({ resourceId, userId, userName });
        calls.push("acquire");
        const pending = defer<any>();
        acquireQueue.push(pending);
        return pending.promise;
      },
    ),
    releaseLock: vi.fn((resourceId: string, userId: string) => {
      releaseArgs.push({ resourceId, userId });
      calls.push("release");
      return releaseImpl
        ? releaseImpl()
        : Promise.resolve({ ok: true, freed: true });
    }),
    subscribeToLock: vi.fn(
      (_resourceId: string, callback: (lock: any) => void) => {
        calls.push("subscribe");
        sseCallback = callback;
        subscribeDeferred = defer();
        return subscribeDeferred.promise;
      },
    ),
  };

  return {
    locksService,
    calls,
    acquireArgs,
    releaseArgs,
    reset,
    futureExpiry: () => new Date(Date.now() + 7 * 60 * 1000).toISOString(),
    shiftAcquire: () => acquireQueue.shift()!,
    pendingAcquires: () => acquireQueue.length,
    setGetLock: (fn: (() => Promise<any>) | null) => {
      getLockImpl = fn;
    },
    setRelease: (fn: (() => Promise<any>) | null) => {
      releaseImpl = fn;
    },
    pendingSubscribe: () => subscribeDeferred !== null,
    resolveSubscribe: () => {
      const pending = subscribeDeferred;
      subscribeDeferred = null;
      pending!.resolve(() => {
        unsubCalls += 1;
      });
    },
    emit: (lock: any) => sseCallback?.(lock),
    unsubCalls: () => unsubCalls,
  };
});

vi.mock("$lib/services/pb-locks", () => ({ locksService: h.locksService }));

import { createEditLock, LOCK_HEARTBEAT_MS } from "../edit-lock.svelte";
import type { EditLock } from "../edit-lock.svelte";

const ME = { userId: "user_me", userName: "alice" };
const OTHER = { userId: "user_other", userName: "bob" };

function lockOf(
  holder: { userId: string; userName: string },
  resourceId = "recipe_r1",
) {
  return {
    id: resourceId,
    userId: holder.userId,
    userName: holder.userName,
    expiresAt: h.futureExpiry(),
    updated: new Date().toISOString(),
  };
}

function makeLock(resourceId = "recipe_r1"): EditLock {
  return createEditLock({
    resourceId,
    userId: () => ME.userId,
    userName: () => ME.userName,
  });
}

/** Journal des seules mutations réseau (la file ne porte que celles-là). */
function network(): string[] {
  return h.calls.filter((call) => call === "acquire" || call === "release");
}

/** La file enfile l'opération dans un microtask : attendre avant de la piloter. */
async function takeAcquire() {
  await vi.waitFor(() => expect(h.pendingAcquires()).toBeGreaterThan(0));
  return h.shiftAcquire();
}

async function resolveAcquire(lock: unknown): Promise<void> {
  (await takeAcquire()).resolve(lock);
}

async function rejectAcquire(error: unknown): Promise<void> {
  (await takeAcquire()).reject(error);
}

beforeEach(() => {
  h.reset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createEditLock — bail et file sérialisée (P1–P10)", () => {
  it("P1 — acquisition différée + destroy : verrou rendu, aucun heartbeat", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    expect(lock.lease.state).toBe("acquiring");

    lock.destroy(); // synchrone, terminal : generation++, heartbeat arrêté
    await resolveAcquire(lockOf(ME)); // acquisition devenue obsolète
    await expect(begun).resolves.toBe(false);

    // Release best-effort de l'acquisition périmée + release enfilé par destroy.
    await vi.waitFor(() => {
      expect(
        network().filter((call) => call === "release").length,
      ).toBeGreaterThanOrEqual(1);
    });
    expect(network().filter((call) => call === "acquire")).toHaveLength(1);
    expect(lock.lease.state).toBe("idle");
    expect(lock.token()).toBeNull();

    await vi.advanceTimersByTimeAsync(10 * LOCK_HEARTBEAT_MS);
    expect(network().filter((call) => call === "acquire")).toHaveLength(1);
  });

  it("P2 — acquisition différée + end : release si acquis, idle, begin suivant OK", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await expect(begun).resolves.toBe(true);
    expect(lock.lease.held).toBe(true);
    expect(h.acquireArgs[0]).toEqual({
      resourceId: "recipe_r1",
      userId: ME.userId,
      userName: ME.userName,
    });

    await expect(lock.end()).resolves.toEqual({ ok: true, freed: true });
    expect(lock.lease.state).toBe("idle");
    expect(lock.token()).toBeNull();

    const again = lock.begin(); // nouvelle session, nouveau verrou
    await resolveAcquire(lockOf(ME));
    await expect(again).resolves.toBe(true);
    expect(network()).toEqual(["acquire", "release", "acquire"]);
  });

  it("P2b — end pendant acquisition + begin immédiat : release avant la nouvelle acquisition, sans libérer son verrou", async () => {
    const lock = makeLock();
    const first = lock.begin(); // acquisition n°1 en vol
    const ended = lock.end(); // ferme localement et enfile le release
    expect(lock.lease.state).toBe("idle");

    const second = lock.begin(); // enfilé APRÈS le release de la session close
    expect(second).not.toBe(first);

    await resolveAcquire(lockOf(ME)); // l'acquisition périmée obtient le verrou
    await expect(first).resolves.toBe(false);
    await ended; // release de la session close, exécuté après l'acquisition périmée

    await resolveAcquire(lockOf(ME)); // la nouvelle acquisition obtient le verrou
    await expect(second).resolves.toBe(true);
    expect(lock.lease.held).toBe(true);
    expect(lock.token()).not.toBeNull();

    // Deux releases de l'ancienne session avant la nouvelle acquisition ;
    // aucun release ne suit, donc la nouvelle session reste tenue.
    expect(network()).toEqual(["acquire", "release", "release", "acquire"]);
    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS);
    expect(network()).toEqual([
      "acquire",
      "release",
      "release",
      "acquire",
      "acquire",
    ]);
  });

  it("P2c — end pendant acquisition sans begin : l'acquisition périmée rend son verrou, aucun heartbeat", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    const ended = lock.end();
    expect(lock.lease.state).toBe("idle");

    await resolveAcquire(lockOf(ME)); // l'acquisition aboutit APRÈS la fermeture
    await expect(begun).resolves.toBe(false);
    await ended;

    // Le premier release est celui de l'acquisition périmée, le second celui
    // d'end() ; l'état local ne redevient jamais held.
    expect(network()).toEqual(["acquire", "release", "release"]);
    expect(lock.lease.state).toBe("idle");
    expect(lock.token()).toBeNull();

    await vi.advanceTimersByTimeAsync(3 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire", "release", "release"]);
  });

  it("P3 — souscription différée + destroy : unsubscribe une fois", async () => {
    const lock = makeLock();
    await vi.waitFor(() => expect(h.pendingSubscribe()).toBe(true));

    lock.destroy(); // aucune fonction de désinscription disponible encore
    expect(h.unsubCalls()).toBe(0);

    h.resolveSubscribe(); // souscription obtenue après destroy()
    await vi.waitFor(() => expect(h.unsubCalls()).toBe(1));
    expect(h.unsubCalls()).toBe(1);
  });

  it("P4 — SSE libre après end : observation free, aucune ré-acquisition", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    await lock.end();
    expect(lock.observation.state).toBe("mine"); // posé par le résultat d'acquire
    h.emit(null);
    expect(lock.observation.state).toBe("free");
    expect(lock.lease.state).toBe("idle"); // le bail reste fermé
    expect(network()).toEqual(["acquire", "release"]);
  });

  it("P5 — SSE d'autrui pendant held : lease other, jeton mort, pas de vol", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;
    const token = lock.token()!;

    h.emit(lockOf(OTHER));
    expect(lock.observation.state).toBe("other");
    expect(lock.observation.holderName).toBe(OTHER.userName);
    expect(lock.lease.state).toBe("other");
    expect(lock.token()).toBeNull();
    expect(lock.holds(token)).toBe(false);

    await vi.advanceTimersByTimeAsync(3 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire"]); // heartbeat arrêté, aucun vol
  });

  it("P6 — échec d'acquisition : error, pas de reprise auto, begin explicite OK", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await rejectAcquire(new Error("réseau indisponible"));
    await expect(begun).resolves.toBe(false);

    expect(lock.lease.state).toBe("error");
    expect(lock.lease.error).toBeInstanceOf(Error);
    expect(lock.token()).toBeNull();
    // Une seule réconciliation : lecture initiale + getLock de réconciliation.
    expect(h.calls.filter((call) => call === "getLock")).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(10 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire"]); // aucune reprise automatique

    const retry = lock.begin(); // reprise explicitement demandée par la page
    await resolveAcquire(lockOf(ME));
    await expect(retry).resolves.toBe(true);
    expect(lock.lease.held).toBe(true);
    // Un seul acquire automatique, puis un acquire sur reprise explicite.
    expect(network()).toEqual(["acquire", "acquire"]);
  });

  it("P6b — échec d'acquisition + réconciliation d'autrui : lease other", async () => {
    h.setGetLock(() => Promise.resolve(lockOf(OTHER)));
    const lock = makeLock();
    const begun = lock.begin();
    await rejectAcquire(new Error("boom"));
    await expect(begun).resolves.toBe(false);

    expect(lock.lease.state).toBe("other");
    expect(lock.observation.state).toBe("other");
    expect(lock.token()).toBeNull();
  });

  it("P6c — échec d'acquisition + réconciliation à nous : held, heartbeat armé", async () => {
    h.setGetLock(() => Promise.resolve(lockOf(ME)));
    const lock = makeLock();
    const begun = lock.begin();
    await rejectAcquire(new Error("réponse perdue"));
    await expect(begun).resolves.toBe(true);

    expect(lock.lease.held).toBe(true);
    expect(lock.token()).not.toBeNull();
    // Lecture initiale + unique réconciliation, puis pas d'autre reprise.
    expect(h.calls.filter((call) => call === "getLock")).toHaveLength(2);
    expect(network()).toEqual(["acquire"]);
  });

  it("P7 — release en échec : session idle localement, aucune reprise", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    h.setRelease(() => Promise.resolve({ ok: false, reason: "network" }));
    const ended = lock.end();
    // Fermeture locale avant le réseau : pas d'attente du release.
    expect(lock.lease.state).toBe("idle");
    expect(lock.token()).toBeNull();
    await expect(ended).resolves.toEqual({ ok: false, reason: "network" });

    await vi.advanceTimersByTimeAsync(10 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire", "release"]);
  });

  it("P8 — deux begin concurrents : un seul acquire réseau", async () => {
    const lock = makeLock();
    const first = lock.begin();
    const second = lock.begin();
    expect(second).toBe(first); // même promesse
    await vi.waitFor(() => expect(h.pendingAcquires()).toBe(1));

    await resolveAcquire(lockOf(ME));
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(network()).toEqual(["acquire"]);
  });

  it("P9 — heartbeat à +4 min : un refresh ; end : plus aucun", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;
    expect(network()).toEqual(["acquire"]);

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS);
    expect(h.pendingAcquires()).toBe(1); // refresh = ré-acquisition en vol
    await resolveAcquire(lockOf(ME));
    await vi.waitFor(() => expect(network()).toEqual(["acquire", "acquire"]));

    await lock.end();
    expect(network()).toEqual(["acquire", "acquire", "release"]);
    await vi.advanceTimersByTimeAsync(3 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire", "acquire", "release"]);
  });

  it("P9b — refresh en vol + end : release après le refresh, état libre, pas de ré-acquisition", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS); // refresh en vol
    expect(h.pendingAcquires()).toBe(1);
    const ended = lock.end(); // idle + release enfilé derrière le refresh
    expect(lock.lease.state).toBe("idle");
    await resolveAcquire(lockOf(ME)); // le refresh aboutit APRÈS la fermeture

    await ended;
    // Le refresh périmé ne libère pas : le release d'end() s'exécute après
    // lui et rend le verrou ré-acquis. Aucun doublon réseau.
    expect(network()).toEqual(["acquire", "acquire", "release"]);
    h.emit(null);
    expect(lock.observation.state).toBe("free");
    expect(lock.lease.state).toBe("idle");

    await vi.advanceTimersByTimeAsync(3 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire", "acquire", "release"]);
  });

  it("P9c — erreur de heartbeat : bail maintenu, cycle d'horloge conservé", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS);
    await rejectAcquire(new Error("heartbeat perdu"));
    expect(lock.lease.held).toBe(true);
    expect(lock.token()).not.toBeNull();

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS);
    await vi.waitFor(() =>
      expect(network().filter((call) => call === "acquire")).toHaveLength(3),
    );
    expect(lock.lease.held).toBe(true);
  });

  it("P9d — refresh orphelin : le verrou ré-acquis après la mort du bail est rendu", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS); // refresh en vol
    expect(h.pendingAcquires()).toBe(1);

    // Takeover SSE pendant le refresh : le bail meurt, le heartbeat s'arrête.
    h.emit(lockOf(OTHER));
    expect(lock.lease.state).toBe("other");
    expect(lock.token()).toBeNull();

    await resolveAcquire(lockOf(ME)); // le refresh aboutit avec NOTRE verrou
    await vi.waitFor(() =>
      expect(network()).toEqual(["acquire", "acquire", "release"]),
    );
    expect(lock.lease.state).toBe("other");
  });

  it("P9e — refresh manuel immédiat : idempotent, aucun acquire ; stale : acquire", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;

    await lock.refresh();
    expect(network()).toEqual(["acquire"]);

    await vi.advanceTimersByTimeAsync(LOCK_HEARTBEAT_MS);
    await vi.waitFor(() => expect(network()).toEqual(["acquire", "acquire"]));
  });

  it("P10 — enabled=false : aucun réseau, held, end no-op", async () => {
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => ME.userId,
      userName: () => ME.userName,
      enabled: () => false,
    });
    expect(lock.observation.state).toBe("unknown");
    expect(h.calls).toEqual([]);

    await expect(lock.begin()).resolves.toBe(true);
    expect(lock.lease.held).toBe(true);
    expect(lock.token()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2 * LOCK_HEARTBEAT_MS);
    expect(h.calls).toEqual([]); // ni observation, ni acquire, ni heartbeat

    await expect(lock.end()).resolves.toEqual({ ok: true, freed: true });
    expect(lock.lease.state).toBe("idle");
    expect(h.calls).toEqual([]); // end no-op réseau
  });

  it("P10b — userId null : begin false sans réseau de bail", async () => {
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => null,
      userName: () => ME.userName,
    });
    await expect(lock.begin()).resolves.toBe(false);
    await lock.refresh();
    await expect(lock.end()).resolves.toEqual({ ok: true, freed: false });
    expect(network()).toEqual([]);
  });

  it("P10c — smart lock sans userId : begin false, aucun jeton", async () => {
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => null,
      userName: () => ME.userName,
      enabled: () => false,
    });
    await expect(lock.begin()).resolves.toBe(false);
    expect(lock.lease.held).toBe(false);
    expect(lock.token()).toBeNull();
    expect(h.calls).toEqual([]);
  });

  it("P11 — réseau → smart : end() rend le verrou réseau, pas de bail fantôme", async () => {
    let enabled = true;
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => ME.userId,
      userName: () => ME.userName,
      enabled: () => enabled,
    });
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await expect(begun).resolves.toBe(true);

    enabled = false; // retrait du dernier event lié pendant la session
    // begin() idempotent pendant une session tenue : il ne doit pas convertir
    // la session en smart et faire perdre le verrou réseau à end().
    await expect(lock.begin()).resolves.toBe(true);
    await expect(lock.end()).resolves.toEqual({ ok: true, freed: true });
    expect(network()).toEqual(["acquire", "release"]);
  });

  it("P11b — smart → réseau : end() smart est un no-op, begin() suivant acquiert", async () => {
    let enabled = false;
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => ME.userId,
      userName: () => ME.userName,
      enabled: () => enabled,
    });
    await expect(lock.begin()).resolves.toBe(true);

    enabled = true; // lien d'event pendant la session
    await expect(lock.end()).resolves.toEqual({ ok: true, freed: true });
    expect(network()).toEqual([]);

    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await expect(begun).resolves.toBe(true);
    expect(network()).toEqual(["acquire"]);
  });
});

describe("createEditLock — jeton d'écriture", () => {
  it("holding : null hors bail, vrai en held, faux après end, nouveau token à chaque session", async () => {
    const lock = makeLock();
    expect(lock.token()).toBeNull();

    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;
    const first = lock.token();
    expect(first).not.toBeNull();
    expect(lock.holds(first!)).toBe(true);
    expect(lock.holds(Symbol("intrus"))).toBe(false);

    await lock.end();
    expect(lock.token()).toBeNull();
    expect(lock.holds(first!)).toBe(false);

    const again = lock.begin();
    await resolveAcquire(lockOf(ME));
    await again;
    expect(lock.token()).not.toBe(first);
  });

  it("holding : takeover SSE et destroy invalident le jeton", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;
    const first = lock.token()!;

    h.emit(lockOf(OTHER));
    expect(lock.holds(first)).toBe(false);

    const again = lock.begin(); // reprise explicite après takeover
    await resolveAcquire(lockOf(ME));
    await again;
    const second = lock.token()!;
    expect(lock.holds(second)).toBe(true);

    lock.destroy();
    expect(lock.token()).toBeNull();
    expect(lock.holds(second)).toBe(false);
    await expect(lock.begin()).resolves.toBe(false);
  });
});

describe("createEditLock — observation", () => {
  it("P13 — lecture initiale sérialisée : l'acquire attend la lecture, l'état tardif ne tue pas le bail", async () => {
    let resolveGet!: (lock: any) => void;
    h.setGetLock(
      () =>
        new Promise((resolve) => {
          resolveGet = resolve;
        }),
    );

    const lock = makeLock(); // arme l'observation : la lecture initiale part
    await vi.waitFor(() => expect(h.calls).toContain("getLock"));

    const begun = lock.begin();
    // La file est occupée par la lecture : l'acquire est enfilé mais ne part
    // pas avant elle. Sans sérialisation, il partirait et la lecture nulle,
    // revenue après, tuerait le bail naissant.
    await Promise.resolve();
    await Promise.resolve();
    expect(h.pendingAcquires()).toBe(0);
    expect(h.calls).not.toContain("acquire");

    resolveGet(null);
    await resolveAcquire(lockOf(ME));
    await expect(begun).resolves.toBe(true);
    expect(lock.lease.held).toBe(true);
    expect(lock.observation.state).toBe("mine");
    expect(network()).toEqual(["acquire"]);
  });

  it("unknown tant que la lecture initiale est en vol", async () => {
    let resolveGet!: (lock: any) => void;
    h.setGetLock(
      () =>
        new Promise((resolve) => {
          resolveGet = resolve;
        }),
    );
    const lock = makeLock();
    expect(lock.observation.state).toBe("unknown");
    expect(lock.observation.lock).toBeNull();

    // La lecture est sérialisée : elle part dans un microtask, après que le
    // test a pu observer l'état initial.
    await vi.waitFor(() => expect(h.calls).toContain("getLock"));
    expect(lock.observation.state).toBe("unknown");
    resolveGet(lockOf(OTHER));
    await vi.waitFor(() => expect(lock.observation.state).toBe("other"));
    expect(lock.observation.holderName).toBe(OTHER.userName);
  });

  it("free conserve le nom du dernier détenteur", async () => {
    const lock = makeLock();
    await vi.waitFor(() => expect(lock.observation.state).toBe("free"));
    expect(lock.observation.holderName).toBeNull();

    h.emit(lockOf(OTHER));
    expect(lock.observation.holderName).toBe("bob");
    h.emit(null);
    expect(lock.observation.state).toBe("free");
    expect(lock.observation.holderName).toBe("bob");
  });

  it("smart lock → vrai verrou : le basculement arme l'observation et un SSE d'autrui tue le bail", async () => {
    let enabled = false;
    const lock = createEditLock({
      resourceId: "recipe_r1",
      userId: () => ME.userId,
      userName: () => ME.userName,
      enabled: () => enabled,
    });

    // Smart lock : aucun réseau, y compris getLock/subscribeToLock (P10).
    await expect(lock.begin()).resolves.toBe(true);
    const smartToken = lock.token()!;
    expect(h.calls).toEqual([]);

    // La recette est liée à un event : end() puis begin() pour un vrai verrou.
    enabled = true;
    await expect(lock.end()).resolves.toEqual({ ok: true, freed: true });
    const begun = lock.begin();
    await vi.waitFor(() => expect(h.calls).toContain("getLock"));
    await vi.waitFor(() => expect(h.calls).toContain("subscribe"));
    await resolveAcquire(lockOf(ME));
    await expect(begun).resolves.toBe(true);

    expect(lock.observation.state).toBe("mine");
    expect(lock.lease.held).toBe(true);
    const token = lock.token()!;
    expect(token).not.toBe(smartToken);
    expect(lock.holds(token)).toBe(true);

    // L'observation SSE est vivante : un takeover distant ferme le bail.
    h.emit(lockOf(OTHER));
    expect(lock.observation.state).toBe("other");
    expect(lock.lease.state).toBe("other");
    expect(lock.token()).toBeNull();
    expect(lock.holds(token)).toBe(false);
  });

  it("libération surprise pendant held : bail error (fail-closed), aucune reprise", async () => {
    const lock = makeLock();
    const begun = lock.begin();
    await resolveAcquire(lockOf(ME));
    await begun;
    const token = lock.token()!;

    h.emit(null); // ni end(), ni release de notre fait
    expect(lock.observation.state).toBe("free");
    expect(lock.lease.state).toBe("error");
    expect(lock.token()).toBeNull();
    expect(lock.holds(token)).toBe(false);

    await vi.advanceTimersByTimeAsync(10 * LOCK_HEARTBEAT_MS);
    expect(network()).toEqual(["acquire"]);
  });
});
