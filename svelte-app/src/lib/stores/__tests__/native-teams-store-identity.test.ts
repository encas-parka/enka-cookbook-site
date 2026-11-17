/**
 * @vitest-environment jsdom
 */

/**
 * TeamsStore — l'observation Dexie est armée par `loadCache()`, jamais à
 * l'instanciation.
 *
 * Au boot, le store est instancié avant la purge d'identité ; un pont vivant
 * dès le constructeur exposerait les équipes de l'identité précédente
 * (docs/svelte-app.md § Pattern store, ADR 0009 — observation Dexie avant le réseau). L'observation est
 * idempotente et `destroy()` la rend de nouveau armable.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userboot0000001",
    userName: "boot-user",
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeTeamRow, makeTeamServerRecord } from "./harness/fixtures";
import { TeamsStore } from "$lib/stores/TeamsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const USER_ID = "userboot0000001";
const LEAKED_TEAM_ID = "teamboot0000001";

describe("TeamsStore — observation au boot", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await db.teams.clear();
  });

  it("un store neuf ne lit pas le cache Dexie avant loadCache", async () => {
    // Cache d'un boot précédent, avant la purge d'identité de l'orchestrateur.
    await db.teams.put(makeTeamRow({ id: LEAKED_TEAM_ID }));
    await waitForTick(5);

    const store = new TeamsStore();
    expect(store.teams).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.teams.length === 1,
      "loadCache arme l'observation du cache",
    );
    expect(store.getTeamById(LEAKED_TEAM_ID)).toBeDefined();

    await store.destroy();
  });

  it("boot complet : purge → loadCache → syncInitial peuple la vue", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [
      makeTeamServerRecord({
        id: "teamboot0000002",
        members: [USER_ID],
        owners: [USER_ID],
      }),
    ]);

    const store = new TeamsStore();
    await store.purgeLocal();
    await store.loadCache();
    await store.syncInitial();

    await waitForCondition(
      () => store.teams.length === 1,
      "la vue est peuplée par la phase réseau du boot",
    );
    expect(store.getTeamById("teamboot0000002")).toBeDefined();

    await store.destroy();
  });

  it("destroy rend l'observation de nouveau armable", async () => {
    await db.teams.put(makeTeamRow({ id: LEAKED_TEAM_ID }));

    const store = new TeamsStore();
    await store.loadCache();
    await waitForCondition(
      () => store.teams.length === 1,
      "première observation armée",
    );

    await store.destroy();
    expect(store.teams).toEqual([]);

    await db.teams.put(makeTeamRow({ id: LEAKED_TEAM_ID }));
    expect(store.teams).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.teams.length === 1,
      "une nouvelle observation est armée après destroy",
    );

    await store.destroy();
  });
});
