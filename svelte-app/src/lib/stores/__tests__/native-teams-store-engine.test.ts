/**
 * @vitest-environment jsdom
 */

/**
 * TeamsStore — `teams` comme participant ordinaire du moteur.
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
import {
  makeTeamMemberRecord,
  makeTeamServerRecord,
  T1,
} from "./harness/fixtures";
import { teamsStore } from "$lib/stores/TeamsStore.svelte";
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
  const { members, owners, ...rest } = overrides;
  return makeTeamServerRecord({
    id: TEAM_ID,
    name: "Équipe moteur",
    description: "La brigade",
    city: "Lyon",
    ...rest,
    members: members ?? [USER_ID, OTHER_ID],
    owners: owners ?? [OTHER_ID],
    memberName: (_id, index) => `user${index}`,
  });
}

describe("TeamsStore — moteur de sync", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await teamsStore.softReset();
    await teamsStore.loadCache();
    await waitForTick(5);
  });

  it("syncInitial écrit la row brute ; la vue est dérivée de expand et owners", async () => {
    currentFakePb().seed("teams", [serverTeam()]);

    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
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

    const team = teamsStore.getTeamById(TEAM_ID);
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
    await teamsStore.syncInitial();
    const names = db.tables.map((table) => table.name);

    expect(names).toContain("teams");
    expect(names).not.toContain("nativeTeams");
  });

  it("la vue suit expand.members arrivé après le create (même updated)", async () => {
    // Une réponse de create ne porte pas `expand` ; le serveur ne renvoie les
    // membres qu'au fetch suivant, sans bumper `updated` (aucune écriture).
    const fake = currentFakePb();
    const created = await teamsStore.createTeam("Brigade");
    expect(teamsStore.getTeamById(created.id)?.members).toEqual([]);

    const stored = fake.records("teams")[0];
    fake.putRecord("teams", {
      ...stored,
      expand: {
        members: [makeTeamMemberRecord({ id: USER_ID, name: "owner-user" })],
      },
    });

    await teamsStore.fetchTeam(created.id);
    expect((await db.teams.get(created.id))?.expand?.members).toHaveLength(1);
    await waitForCondition(
      () => teamsStore.getTeamById(created.id)?.members.length === 1,
      "expand arrivé après le create rafraîchit la vue",
    );

    // Le pont se fie à (updated, _rev) : sans la version étendue aux noms
    // expandus, l'entrée resterait la row brute du create.
    expect(teamsStore.getTeamById(created.id)?.members).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        name: "owner-user",
        roles: ["owner"],
      }),
    ]);
  });

  it("fetchTeam passe par le seam de fetch, sans getOne", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);
    await teamsStore.syncInitial();

    const fetches = fake.fetchCalls("teams").length;
    const team = await teamsStore.fetchTeam(TEAM_ID);

    expect(team?.id).toBe(TEAM_ID);
    expect(fake.fetchCalls("teams")).toHaveLength(fetches + 1);
    expect(fake.getOneCalls("teams")).toBe(0);
  });

  it("une mutation après le curseur entre par delta, sans full", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    await teamsStore.syncInitial();
    await waitForTick(3);
    expect(fake.fetchCalls("teams")).toHaveLength(1);

    fake.putRecord(
      "teams",
      serverTeam({ name: "Renommée", updated: pbDate(T2) }),
    );
    await teamsStore.syncRevalidate();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID)?.name === "Renommée",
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

    await teamsStore.syncInitial();
    await waitForTick(3);
    expect(await db.teams.get(SECOND_TEAM_ID)).toBeTruthy();

    fake.seed("teams", [serverTeam()]);
    await teamsStore.reload();
    await waitForCondition(
      () => teamsStore.teams.length === 1,
      "le reload purge l'équipe supprimée de la vue",
    );

    expect(await db.teams.get(SECOND_TEAM_ID)).toBeUndefined();
    expect(teamsStore.teams.map((team) => team.id)).toEqual([TEAM_ID]);
  });
});

describe("TeamsStore — observations de lecture", () => {
  let seen: ReadObservation[];
  let stop: () => void;

  beforeEach(async () => {
    currentFakePb().reset();
    await teamsStore.softReset();
    await teamsStore.loadCache();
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

    await expect(teamsStore.syncRevalidate()).rejects.toBe(failure);
    expect(seen).toEqual([{ outcome: "transport-failure" }]);

    await teamsStore.syncInitial();
    expect(seen).toEqual([{ outcome: "transport-failure" }, { outcome: "ok" }]);
  });
});
