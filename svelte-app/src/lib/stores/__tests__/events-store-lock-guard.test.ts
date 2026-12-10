/**
 * @vitest-environment happy-dom
 */

/**
 * EventsStore — garde lock du putaside (`addRecipeToEvent`).
 *
 * La surface repas est protégée par le verrou d'édition : un putaside hors
 * formulaire qui ignorerait le lock serait écrasé au save (draft gelé pendant
 * toute la session d'édition). Les écritures sont online-only ; une lecture de
 * lock impossible (réseau) n'ajoute pas un refus que le push démentirait.
 */

const session = vi.hoisted(() => ({
  userId: "userghald00001",
  userName: "ghald",
  userEmail: "ghald@enka-dev.local",
  userTeams: ["t12team00000001"],
  isAuthenticated: true,
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUsersByEmails: vi.fn(),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { makeEvent, T0, TEST_EVENT_ID } from "./harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db, pb } from "$lib/db-sync/pb-sync";
import { locksService, ResourceLockedError } from "$lib/services/pb-locks";

const OTHER_USER = "userother000001";
const LOCK_RESOURCE_ID = `event_${TEST_EVENT_ID}`;

let seedSeq = 0;

async function seedEvent() {
  const record = makeEvent({
    updated: pbDate(new Date(T0.getTime() + ++seedSeq * 60_000)),
  });
  currentFakePb().seed("events", [record]);
  await db.events.clear();
  await db.events.put(record);
  await waitForTick(3); // liveQuery → SvelteMap → #enrichedMap
}

function seedLock(userId: string, userName: string) {
  currentFakePb().seed("locks", [
    {
      id: LOCK_RESOURCE_ID,
      userId,
      userName,
      expiresAt: new Date(Date.now() + 7 * 60_000).toISOString(),
    },
  ]);
}

async function serverMeals(): Promise<unknown[]> {
  const server = await pb.collection("events").getOne(TEST_EVENT_ID);
  return server.meals as unknown[];
}

beforeEach(async () => {
  currentFakePb().reset();
  await resetSessionRealtime("logout");
  eventsStore.setIdentity({
    userId: session.userId,
    getUserTeams: () => session.userTeams,
    userEmail: session.userEmail,
    userName: session.userName,
  });
  await eventsStore.loadCache();
  await seedEvent();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("eventsStore — garde lock du putaside", () => {
  it("lock détenu par un autre utilisateur → refus typé, aucune écriture", async () => {
    seedLock(OTHER_USER, "Marion");

    await expect(
      eventsStore.addRecipeToEvent(TEST_EVENT_ID, "recipe-uuid-1", "plat"),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    expect(await serverMeals()).toEqual([]);
    const local = await db.events.get(TEST_EVENT_ID);
    expect(local?.meals).toEqual([]);
  });

  it("lock détenu par l'utilisateur de session → écriture autorisée", async () => {
    seedLock(session.userId, session.userName);

    await eventsStore.addRecipeToEvent(TEST_EVENT_ID, "recipe-uuid-1", "plat");

    expect(await serverMeals()).toHaveLength(1);
  });

  it("pas de lock → écriture autorisée", async () => {
    await eventsStore.addRecipeToEvent(TEST_EVENT_ID, "recipe-uuid-1", "plat");

    expect(await serverMeals()).toHaveLength(1);
  });

  it("lecture du lock en échec réseau → écriture autorisée (mode dégradé)", async () => {
    const getLock = vi
      .spyOn(locksService, "getLock")
      .mockRejectedValueOnce(new Error("network down"));

    await eventsStore.addRecipeToEvent(TEST_EVENT_ID, "recipe-uuid-1", "plat");

    expect(getLock).toHaveBeenCalledWith(LOCK_RESOURCE_ID);
    expect(await serverMeals()).toHaveLength(1);
  });
});
