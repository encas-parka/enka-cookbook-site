/**
 * @vitest-environment happy-dom
 */

/**
 * EventsStore — contrat `ensureEvent` : matérialisation ciblée d'un event
 * absent du cache local, le point d'attente que `eventGuard` consomme.
 *
 * Cause racine : une page qui monte sur `getEventById(id) === null` sort
 * silencieusement — le store confond « pas encore chargé » et « absent »
 * (bug meals/produits après login, cache froid). `ensureEvent` donne aux
 * guards un point d'attente borné, sans attendre la sync complète, et
 * discrimine son issue : `denied` (403/404, le serveur a tranché) contre
 * `unavailable` (transport, 5xx, timeout, abandon).
 *
 * Contrats épinglés :
 *  - cache froid : `view` ciblé + écriture Dexie (le bridge propage) → `ready` ;
 *  - cache chaud : aucun appel réseau → `ready` ;
 *  - 403 / 404 : `denied`, jamais un throw (un guard décide du retour) ;
 *  - transport / 5xx : `unavailable` ;
 *  - deux appels concurrents pour le même id : un seul fetch ;
 *  - attente bornée par timeout : `unavailable`, la navigation rend la main.
 */

vi.mock("$lib/services/pb-users", () => ({
  lookupUsersByEmails: vi.fn(),
}));

vi.mock("$lib/services/pb-invitations", () => ({
  getOrCreateShareLink: vi.fn(async () => ({ id: "sharelinkmock0001" })),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import { makeEvent } from "./harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";

describe("EventsStore — ensureEvent", () => {
  /** Fait échouer la lecture ciblée d'un event ; restaure `collection` via le retour. */
  function failEventRead(error: unknown): () => void {
    const fake = currentFakePb();
    const original = fake.collection;
    fake.collection = function (name: string) {
      const collection = original.call(fake, name);
      if (name === "events") {
        collection.getOne = () => Promise.reject(error);
      }
      return collection;
    } as typeof fake.collection;
    return () => {
      fake.collection = original;
    };
  }
  beforeEach(async () => {
    currentFakePb().reset();
    await resetSessionRealtime("logout");
    eventsStore.setIdentity({
      userId: "testuser12345678",
      getUserTeams: () => [],
      userEmail: null,
      userName: "test-user",
    });
    await clearDexie();
    await eventsStore.loadCache();
    await waitForTick(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("cache froid : matérialise l'event dans Dexie et rend une issue ready", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: "ensure0000000001",
        createdBy: "testuser12345678",
        meals: [],
      }),
    ]);

    const outcome = await eventsStore.ensureEvent("ensure0000000001");

    expect(outcome).toMatchObject({ status: "ready" });
    if (outcome.status !== "ready") throw new Error("issue attendue ready");
    expect(outcome.event.id).toBe("ensure0000000001");
    expect(outcome.event.meals).toEqual([]);
    expect(eventsStore.getEnsureOutcome("ensure0000000001")).toEqual(outcome);
    // La source de vérité UI reste le bridge : l'écriture Dexie est posée.
    expect(await db.events.get("ensure0000000001")).toBeTruthy();
  });

  it("cache chaud : aucun appel réseau", async () => {
    const fake = currentFakePb();
    fake.seed("events", [
      makeEvent({ id: "ensure0000000002", createdBy: "testuser12345678" }),
    ]);
    await eventsStore.syncInitial();
    // Précondition du scénario : l'event est monté dans le cache bridge
    // (liveQuery → SvelteMap → $derived) — chaîne async non bornée par un
    // nombre de ticks, d'où l'attente par condition plutôt que figée.
    await waitForCondition(
      () => eventsStore.getEventById("ensure0000000002") !== null,
      "l'event seedé monte dans le cache bridge après syncInitial",
    );

    const collectionSpy = vi.spyOn(fake, "collection");
    const outcome = await eventsStore.ensureEvent("ensure0000000002");

    expect(outcome).toMatchObject({ status: "ready" });
    if (outcome.status !== "ready") throw new Error("issue attendue ready");
    expect(outcome.event.id).toBe("ensure0000000002");
    expect(collectionSpy).not.toHaveBeenCalled();
  });

  it("event absent (404) : issue denied, sans jeter ni écrire", async () => {
    await expect(eventsStore.ensureEvent("missing000000001")).resolves.toEqual({
      status: "denied",
    });
    expect(eventsStore.getEnsureOutcome("missing000000001")?.status).toBe(
      "denied",
    );
    expect(await db.events.get("missing000000001")).toBeUndefined();
  });

  it("accès refusé (403) : issue denied", async () => {
    const restore = failEventRead(
      Object.assign(new Error("forbidden"), { status: 403 }),
    );
    try {
      await expect(
        eventsStore.ensureEvent("forbidden0000001"),
      ).resolves.toEqual({ status: "denied" });
    } finally {
      restore();
    }
  });

  it("échec transport ou 5xx : issue unavailable", async () => {
    let restore = failEventRead(new TypeError("réseau indisponible"));
    try {
      await expect(
        eventsStore.ensureEvent("transport0000001"),
      ).resolves.toEqual({ status: "unavailable" });
    } finally {
      restore();
    }

    restore = failEventRead(
      Object.assign(new Error("server error"), { status: 500 }),
    );
    try {
      await expect(
        eventsStore.ensureEvent("servererr0000001"),
      ).resolves.toEqual({ status: "unavailable" });
    } finally {
      restore();
    }
  });

  it("deux appels concurrents pour le même id : un seul fetch", async () => {
    const fake = currentFakePb();
    fake.seed("events", [
      makeEvent({ id: "ensure0000000003", createdBy: "testuser12345678" }),
    ]);

    let getOneCalls = 0;
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
      const collection = original(name);
      const getOne = collection.getOne.bind(collection);
      collection.getOne = ((...args: unknown[]) => {
        getOneCalls++;
        return getOne(...(args as [string]));
      }) as typeof collection.getOne;
      return collection;
    }) as typeof fake.collection);

    const [a, b] = await Promise.all([
      eventsStore.ensureEvent("ensure0000000003"),
      eventsStore.ensureEvent("ensure0000000003"),
    ]);

    expect(a).toMatchObject({ status: "ready" });
    expect(b).toMatchObject({ status: "ready" });
    expect(getOneCalls).toBe(1);
  });

  it("attente bornée : un serveur muet rend la main en unavailable", async () => {
    const fake = currentFakePb();
    vi.spyOn(fake, "collection").mockImplementation((() => ({
      getOne: () => new Promise(() => {}),
    })) as typeof fake.collection);

    const outcome = await eventsStore.ensureEvent("slow000000000001", 20);

    expect(outcome).toEqual({ status: "unavailable" });
    expect(eventsStore.getEnsureOutcome("slow000000000001")?.status).toBe(
      "unavailable",
    );
  });

  it("lecture qui aboutit après le timeout : l'issue réelle est publiée", async () => {
    const fake = currentFakePb();
    fake.seed("events", [
      makeEvent({ id: "late000000000001", createdBy: "testuser12345678" }),
    ]);
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
      const collection = original(name);
      const getOne = collection.getOne.bind(collection);
      collection.getOne = (async (id: string) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return getOne(id);
      }) as typeof collection.getOne;
      return collection;
    }) as typeof fake.collection);

    const outcome = await eventsStore.ensureEvent("late000000000001", 10);
    expect(outcome).toEqual({ status: "unavailable" });

    await waitForCondition(
      () =>
        eventsStore.getEnsureOutcome("late000000000001")?.status === "ready",
      "issue réelle publiée après le timeout",
    );
  });
});
