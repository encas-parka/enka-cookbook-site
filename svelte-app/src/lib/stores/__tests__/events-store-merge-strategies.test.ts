/**
 * @vitest-environment happy-dom
 */

/**
 * EventsStore — merge write-side du registre `contributors` (C6).
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice + fake-indexeddb.
 * Le cache Dexie et le serveur sont seedés séparément : c'est la divergence
 * (écriture tierce pas encore livrée par SSE) que la relecture serveur du
 * merge annule au moment du push.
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

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { makeEvent, T0, TEST_EVENT_ID } from "./harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db, pb } from "$lib/db-sync/pb-sync";
import type { EventContributor } from "$lib/types/events.d";

const OTHER_USER = "userother000001";

function contributor(
  id: string,
  status: "invited" | "accepted" | "declined",
): EventContributor {
  return {
    id,
    email: `${id}@enka-dev.local`,
    name: id,
    status,
    invitedAt: "2026-10-12T10:00:00.000Z",
  };
}

let seedSeq = 0;

/** Seed dissocié : serveur et cache local portent des versions différentes. */
async function seedDiverged(
  serverContributors: EventContributor[],
  localContributors: EventContributor[],
) {
  const updated = pbDate(new Date(T0.getTime() + ++seedSeq * 60_000));
  currentFakePb().seed("events", [
    makeEvent({ updated, contributors: serverContributors }),
  ]);
  await db.events.clear();
  await db.events.put({
    ...makeEvent({ updated, contributors: localContributors }),
  });
  await waitForTick(3); // liveQuery → SvelteMap → #enrichedMap
}

async function serverContributors(): Promise<EventContributor[]> {
  const server = await pb.collection("events").getOne(TEST_EVENT_ID);
  return server.contributors as EventContributor[];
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
});

describe("eventsStore — merge write-side contributors", () => {
  it("deux écritures concurrentes : l'entrée du premier participant survit", async () => {
    // Le serveur porte déjà la réponse d'un autre participant ; le cache local
    // ne l'a pas encore reçue (SSE en retard ou perdu).
    await seedDiverged([contributor(OTHER_USER, "accepted")], []);

    await eventsStore.respondToInvitation(TEST_EVENT_ID, true);

    const server = await serverContributors();
    expect(server.map((c) => c.id).sort()).toEqual(
      [OTHER_USER, session.userId].sort(),
    );
    expect(server.find((c) => c.id === OTHER_USER)?.status).toBe("accepted");
    expect(server.find((c) => c.id === session.userId)?.status).toBe(
      "accepted",
    );
  });

  it("conflit même-clé : la version locale fait foi", async () => {
    await seedDiverged(
      [contributor(session.userId, "declined")],
      [contributor(session.userId, "accepted")],
    );

    await eventsStore.updateContributorStatus(
      TEST_EVENT_ID,
      session.userId,
      "accepted",
    );

    const server = await serverContributors();
    expect(server).toHaveLength(1);
    expect(server[0].status).toBe("accepted");
  });

  it("écrasement entrant : un cache clobberé ne perd pas l'entrée tierce", async () => {
    // Le cache local a perdu l'entrée de l'utilisateur (écrasement entrant) et
    // le serveur porte en plus une entrée tierce : la réponse reconstruit la
    // sienne et la relecture serveur préserve celle du tiers.
    await seedDiverged(
      [
        contributor(OTHER_USER, "accepted"),
        contributor(session.userId, "invited"),
      ],
      [contributor(OTHER_USER, "accepted")],
    );

    await eventsStore.respondToInvitation(TEST_EVENT_ID, true);

    const server = await serverContributors();
    expect(server.map((c) => c.id).sort()).toEqual(
      [OTHER_USER, session.userId].sort(),
    );
    expect(server.find((c) => c.id === session.userId)?.status).toBe(
      "accepted",
    );
  });

  it("removeContributor retire réellement l'entrée (merge désactivé)", async () => {
    await seedDiverged(
      [
        contributor(OTHER_USER, "accepted"),
        contributor(session.userId, "accepted"),
      ],
      [
        contributor(OTHER_USER, "accepted"),
        contributor(session.userId, "accepted"),
      ],
    );

    await eventsStore.removeContributor(TEST_EVENT_ID, OTHER_USER);

    const server = await serverContributors();
    expect(server.map((c) => c.id)).toEqual([session.userId]);
  });
});
