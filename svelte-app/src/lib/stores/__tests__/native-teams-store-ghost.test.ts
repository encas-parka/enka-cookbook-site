/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — purge par réconciliation du moteur.
 *
 * Une équipe absente de la réponse serveur ne survit pas dans `db.teams` :
 * le full de session (`reconcile` de `createSyncCollection`) purge les rows
 * du périmètre absentes de la réponse. Le store ne porte plus de purge de
 * fantômes manuelle.
 *
 * Second contrat : la barrière d'identité du moteur — une passe partie avant
 * `purgeLocal` n'écrit ni la table ni le curseur après la purge, même si sa
 * réponse arrive plus tard.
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
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeTeamMemberRecord, makeTeamRow, T0, T1 } from "./harness/fixtures";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const USER_ID = "userghost000001";
const LIVE_TEAM_ID = "teamghostlive01";
const GHOST_TEAM_ID = "teamghostdead01";

function serverTeam(id: string, name: string) {
  return {
    id,
    name,
    members: [USER_ID],
    owners: [USER_ID],
    created: pbDate(T0),
    updated: pbDate(T1),
    expand: {
      members: [makeTeamMemberRecord({ id: USER_ID, name: "Ghost user" })],
    },
  };
}

async function freshStore(): Promise<void> {
  currentFakePb().reset();
  await nativeTeamsStore.softReset();
  await waitForTick(5);
}

describe("NativeTeamsStore — purge par réconciliation", () => {
  beforeEach(freshStore);

  it("une équipe absente de la réponse serveur est purgée par le full de session", async () => {
    currentFakePb().seed("teams", [serverTeam(LIVE_TEAM_ID, "Live")]);
    // Cache d'un boot précédent : l'équipe encore vivante et une équipe dont
    // l'utilisateur a été retiré pendant son absence.
    await db.teams.bulkPut([
      makeTeamRow({ id: LIVE_TEAM_ID, name: "Live" }),
      makeTeamRow({ id: GHOST_TEAM_ID, name: "Ghost" }),
    ]);
    await waitForTick(5);
    await waitForCondition(
      () => nativeTeamsStore.teams.length === 2,
      "le bridge expose le cache local d'un boot précédent",
    );

    // Full de session : fetch exhaustif → réconciliation du périmètre.
    await nativeTeamsStore.syncInitial();
    await waitForCondition(
      () => nativeTeamsStore.teams.length === 1,
      "la réconciliation purge le fantôme de la vue",
    );

    expect(await db.teams.get(GHOST_TEAM_ID)).toBeUndefined();
    expect(await db.teams.get(LIVE_TEAM_ID)).toBeTruthy();
    expect(nativeTeamsStore.teams.map((team) => team.id)).toEqual([
      LIVE_TEAM_ID,
    ]);
  });
});

describe("NativeTeamsStore — barrière d'identité du moteur", () => {
  beforeEach(freshStore);

  it("une purge pendant un full en vol n'écrit ni la table ni le curseur", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam(LIVE_TEAM_ID, "Live")]);
    const gate = fake.deferFetch("teams");

    const pass = nativeTeamsStore.syncRevalidate();
    // Attendre que la passe soit réellement partie dans `getFullList`.
    for (let i = 0; i < 50 && fake.fetchCalls("teams").length === 0; i++) {
      await waitForTick(1);
    }
    expect(fake.fetchCalls("teams")).toHaveLength(1);

    // Logout : la purge d'identité vide la table pendant que la réponse est
    // en vol (génération incrémentée avant sa première opération Dexie).
    await nativeTeamsStore.purgeLocal();

    gate.release();
    await pass;
    await waitForCondition(
      () => nativeTeamsStore.teams.length === 0,
      "la réponse tardive ne repeuple pas la vue",
    );

    // La réponse tardive est abandonnée : ni ligne Dexie, ni carte mémoire,
    // ni curseur — le prochain fetch repart d'un full.
    expect(await db.teams.count()).toBe(0);
    expect(nativeTeamsStore.teams).toEqual([]);
    expect(await db.syncMeta.get("teams")).toBeUndefined();
  });
});
