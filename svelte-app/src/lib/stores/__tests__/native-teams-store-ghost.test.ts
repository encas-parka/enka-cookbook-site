/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — équipe fantôme : une équipe absente de la réponse
 * serveur ne doit pas survivre dans `db.nativeTeams`. La purge mémoire seule
 * laissait la row Dexie réapparaître au boot suivant : `loadCache` la relit
 * avant le fetch.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userghost000001",
    userName: "ghost-user",
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { makeTeam, T0, T1 } from "./harness/fixtures";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const USER_ID = "userghost000001";
const LIVE_TEAM_ID = "teamghostlive01";
const GHOST_TEAM_ID = "teamghostdead01";

describe("NativeTeamsStore — équipe fantôme purgée du cache", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await nativeTeamsStore.destroy();
  });

  it("une équipe absente de la réponse serveur disparaît de db.nativeTeams", async () => {
    currentFakePb().seed("teams", [
      {
        id: LIVE_TEAM_ID,
        name: "Live",
        members: [USER_ID],
        created: pbDate(T0),
        updated: pbDate(T1),
      },
    ]);
    // Cache d'un boot précédent : l'équipe encore vivante et une équipe dont
    // l'utilisateur a été retiré pendant son absence.
    await db.nativeTeams.bulkPut([
      makeTeam({ id: LIVE_TEAM_ID, name: "Live" }),
      makeTeam({ id: GHOST_TEAM_ID, name: "Ghost" }),
    ]);

    // Boot : le cache est relu AVANT la phase réseau — c'est ce qui faisait
    // réapparaître le fantôme.
    await nativeTeamsStore.loadCache();
    expect(nativeTeamsStore.teams.map((t) => t.id).sort()).toEqual(
      [GHOST_TEAM_ID, LIVE_TEAM_ID].sort(),
    );

    await nativeTeamsStore.syncInitial();

    expect(await db.nativeTeams.get(GHOST_TEAM_ID)).toBeUndefined();
    expect(await db.nativeTeams.get(LIVE_TEAM_ID)).toBeTruthy();
    expect(nativeTeamsStore.teams.map((t) => t.id)).toEqual([LIVE_TEAM_ID]);
  });
});
