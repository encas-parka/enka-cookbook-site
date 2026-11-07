/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — `teams` comme participant ordinaire du moteur.
 *
 * Contrats épinglés :
 *  - `syncInitial` écrit la row BRUTE (`members`/`owners` ids,
 *    `expand.members`) dans `db.teams`, et la vue se dérive de cette table ;
 *  - la table `nativeTeams` n'existe plus au schéma Dexie v12 ;
 *  - une mutation après le curseur entre par un delta, sans full ;
 *  - une équipe supprimée côté serveur est purgée par le full/reconcile d'un
 *    reload ;
 *  - les passes `teams` entrent dans le seam d'observation des lectures
 *    (`transport-failure` / `ok`).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userengine00001",
    userName: "engine-user",
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeTeamMemberRecord, T0, T1 } from "./harness/fixtures";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";
import {
  onReadObservation,
  type ReadObservation,
} from "$lib/db-sync/read-observations";

const USER_ID = "userengine00001";
const OTHER_ID = "userengine00002";
const TEAM_ID = "teamengine00001";
const SECOND_TEAM_ID = "teamengine00002";
const T2 = new Date(T1.getTime() + 60_000);

function serverTeam(
  overrides: {
    id?: string;
    name?: string;
    members?: string[];
    owners?: string[];
    updated?: string;
    description?: string;
    city?: string;
  } = {},
) {
  const members = overrides.members ?? [USER_ID, OTHER_ID];
  const owners = overrides.owners ?? [OTHER_ID];
  return {
    id: overrides.id ?? TEAM_ID,
    name: overrides.name ?? "Équipe moteur",
    description: overrides.description ?? "La brigade",
    city: overrides.city ?? "Lyon",
    members,
    owners,
    created: pbDate(T0),
    updated: overrides.updated ?? pbDate(T1),
    expand: {
      members: members.map((id, index) =>
        makeTeamMemberRecord({ id, name: `user${index}` }),
      ),
    },
  };
}

describe("NativeTeamsStore — moteur de sync", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await nativeTeamsStore.softReset();
    await waitForTick(5);
  });

  it("syncInitial écrit la row brute ; la vue est dérivée de expand et owners", async () => {
    currentFakePb().seed("teams", [serverTeam()]);

    await nativeTeamsStore.syncInitial();
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue dérivée reflète la table brute",
    );

    const row = await db.teams.get(TEAM_ID);
    expect(row).toMatchObject({
      id: TEAM_ID,
      name: "Équipe moteur",
      members: [USER_ID, OTHER_ID],
      owners: [OTHER_ID],
      description: "La brigade",
      city: "Lyon",
    });
    // La table porte la forme serveur, pas la vue enrichie.
    expect(row?.expand?.members?.map((member) => member.id)).toEqual([
      USER_ID,
      OTHER_ID,
    ]);
    expect(row).not.toHaveProperty("prefs");
    expect(row).not.toHaveProperty("roles");

    const team = nativeTeamsStore.getTeamById(TEAM_ID);
    expect(team?.name).toBe("Équipe moteur");
    expect(team?.description).toBe("La brigade");
    expect(team?.city).toBe("Lyon");
    expect(team?.members).toHaveLength(2);
    expect(team).not.toHaveProperty("prefs");
    expect(team).not.toHaveProperty("total");
    expect(team?.members.map((member) => member.name)).toEqual([
      "user0",
      "user1",
    ]);
    expect(
      team?.members.find((member) => member.userId === USER_ID)?.roles,
    ).toEqual(["member"]);
    expect(
      team?.members.find((member) => member.userId === OTHER_ID)?.roles,
    ).toEqual(["owner"]);
    for (const member of team?.members ?? []) {
      expect(member).not.toHaveProperty("joinedAt");
      expect(member).not.toHaveProperty("confirmed");
    }
  });

  it("le schéma Dexie v12 expose teams et plus nativeTeams", async () => {
    await nativeTeamsStore.syncInitial();
    const names = db.tables.map((table) => table.name);

    expect(names).toContain("teams");
    expect(names).not.toContain("nativeTeams");
  });

  it("une mutation après le curseur entre par delta, sans full", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    await nativeTeamsStore.syncInitial();
    await waitForTick(3);
    expect(fake.fetchCalls("teams")).toHaveLength(1);

    fake.putRecord(
      "teams",
      serverTeam({ name: "Renommée", updated: pbDate(T2) }),
    );
    await nativeTeamsStore.syncRevalidate();
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID)?.name === "Renommée",
      "le delta met la vue à jour",
    );

    const calls = fake.fetchCalls("teams");
    expect(calls).toHaveLength(2);
    // Delta : le curseur (T1) borne la passe, pas l'époque.
    expect(calls[1]?.filter).toContain("updated >=");
    expect(calls[1]?.filter).toContain(pbDate(T1));
  });

  it("une équipe supprimée côté serveur est purgée après reload (reconcile)", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [
      serverTeam(),
      serverTeam({ id: SECOND_TEAM_ID, name: "Autre" }),
    ]);

    await nativeTeamsStore.syncInitial();
    await waitForTick(3);
    expect(await db.teams.get(SECOND_TEAM_ID)).toBeTruthy();

    fake.seed("teams", [serverTeam()]);
    await nativeTeamsStore.reload();
    await waitForCondition(
      () => nativeTeamsStore.teams.length === 1,
      "le reload purge l'équipe supprimée de la vue",
    );

    expect(await db.teams.get(SECOND_TEAM_ID)).toBeUndefined();
    expect(nativeTeamsStore.teams.map((team) => team.id)).toEqual([TEAM_ID]);
  });
});

describe("NativeTeamsStore — observations de lecture", () => {
  let seen: ReadObservation[];
  let stop: () => void;

  beforeEach(async () => {
    currentFakePb().reset();
    await nativeTeamsStore.softReset();
    await waitForTick(5);
    seen = [];
    stop = onReadObservation((observation) => seen.push(observation));
  });

  afterEach(() => stop());

  it("un échec de transport émet transport-failure, un succès émet ok", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);
    const failure = Object.assign(new Error("offline"), { status: 0 });
    fake.failNextFetch("teams", failure);

    await expect(nativeTeamsStore.syncRevalidate()).rejects.toBe(failure);
    expect(seen).toEqual([{ outcome: "transport-failure" }]);

    await nativeTeamsStore.syncInitial();
    expect(seen).toEqual([{ outcome: "transport-failure" }, { outcome: "ok" }]);
  });
});
