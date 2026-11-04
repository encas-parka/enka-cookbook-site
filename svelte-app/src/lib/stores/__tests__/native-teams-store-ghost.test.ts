/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — équipe fantôme : une équipe absente de la réponse
 * serveur ne doit pas survivre dans `db.nativeTeams`. La purge mémoire seule
 * laissait la row Dexie réapparaître au boot suivant : `loadCache` la relit
 * avant le fetch.
 *
 * Second contrat : la barrière d'identité — une passe de chargement partie
 * avec une identité ne doit rien livrer après la purge (table Dexie comme
 * carte mémoire), même si sa réponse arrive après `destroy()`.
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
import { waitForTick } from "./harness/wait-for-tick";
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

describe("NativeTeamsStore — barrière d'identité du chargement", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await nativeTeamsStore.destroy();
  });

  it("un logout pendant un full en vol ne repeuple ni la table ni la carte", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [
      {
        id: LIVE_TEAM_ID,
        name: "Live",
        members: [USER_ID],
        created: pbDate(T0),
        updated: pbDate(T1),
      },
    ]);
    const gate = fake.deferFetch("teams");

    const pass = nativeTeamsStore.syncRevalidate();
    // Attendre que la passe soit réellement partie dans `getFullList`.
    for (let i = 0; i < 50 && fake.fetchCalls("teams").length === 0; i++) {
      await waitForTick(1);
    }
    expect(fake.fetchCalls("teams")).toHaveLength(1);

    // Logout : la purge d'identité vide la table pendant que la réponse est
    // en vol.
    await nativeTeamsStore.destroy();

    gate.release();
    await pass;

    // La réponse tardive est abandonnée : ni ligne Dexie, ni carte mémoire.
    expect(await db.nativeTeams.count()).toBe(0);
    expect(nativeTeamsStore.teams).toEqual([]);
  });
});
