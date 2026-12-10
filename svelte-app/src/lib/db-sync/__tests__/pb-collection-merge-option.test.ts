/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — option `merge` de `update()`.
 *
 * Contrat : les stratégies de merge s'appliquent par défaut ; `merge: false`
 * pousse le payload tel quel, pour les écritures destructrices qu'une union
 * par clé ne sait pas exprimer (retrait d'une entrée).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import {
  makeEvent,
  TEST_EVENT_ID,
} from "../../stores/__tests__/harness/fixtures";
import { createSyncCollection, db, mergeByKey, pb } from "$lib/db-sync/pb-sync";
import type { Main } from "$lib/types/pb";
import type { EventContributor } from "$lib/types/events.d";

const OTHER_USER = "userother000001";
const SESSION_USER = "userghald00001";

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

function eventsCollection() {
  return createSyncCollection<Main>(pb, db.events, "events", {
    mergeStrategies: { contributors: mergeByKey<EventContributor>("id") },
  });
}

async function serverContributors(): Promise<EventContributor[]> {
  const server = await pb.collection("events").getOne(TEST_EVENT_ID);
  return server.contributors as EventContributor[];
}

describe("pb-collection — option merge de update()", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("merge actif par défaut : le payload local est unionné avec le serveur", async () => {
    currentFakePb().seed("events", [
      makeEvent({ contributors: [contributor(OTHER_USER, "accepted")] }),
    ]);

    await eventsCollection().update(TEST_EVENT_ID, {
      contributors: [contributor(SESSION_USER, "accepted")],
    } as Partial<Main>);

    expect((await serverContributors()).map((c) => c.id).sort()).toEqual(
      [OTHER_USER, SESSION_USER].sort(),
    );
  });

  it("merge: false : le payload local fait foi, sans union", async () => {
    currentFakePb().seed("events", [
      makeEvent({ contributors: [contributor(OTHER_USER, "accepted")] }),
    ]);

    await eventsCollection().update(
      TEST_EVENT_ID,
      {
        contributors: [contributor(SESSION_USER, "accepted")],
      } as Partial<Main>,
      { merge: false },
    );

    expect((await serverContributors()).map((c) => c.id)).toEqual([
      SESSION_USER,
    ]);
  });
});
