/**
 * @vitest-environment jsdom
 */

/**
 * TeamsStore — `owners` est la source d'autorité des équipes.
 *
 * Contrats épinglés (écritures via la collection du moteur) :
 *  - `createTeam` écrit `members` + `owners`, jamais `createdBy`/`roles`/
 *    `isPublic` ;
 *  - `roles` de l'UI est dérivé de `owners` (owner → ["owner"], sinon
 *    ["member"]) ;
 *  - `removeMember` met à jour `members` et, si nécessaire, `owners` depuis la
 *    row brute locale, puis revalide en full ;
 *  - `updateMemberRole` ajoute/retire de `owners` ;
 *  - le dernier owner ne peut être ni retiré ni rétrogradé côté client ;
 *  - `getSuccessorCandidates` écarte le compte sortant et lit la row brute
 *    quand la vue n'est pas encore alimentée (suppression de compte) ;
 *  - `transferOwnership` n'écrit que si le compte est le dernier owner, via la
 *    collection du moteur (no-op silencieux sinon, l'audit fait foi) ;
 *  - `leaveTeam` passe par `POST /api/enka/leave-team` (jamais par un update
 *    de la row, interdit aux non-owners) puis purge l'équipe et resynchronise,
 *    le périmètre de lignes venant de la règle serveur ;
 *  - `inviteTeamMember` transmet le rôle d'invitation (`"member"` par défaut).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userowner000001",
    userName: "owner-user",
  },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeTeamServerRecord } from "./harness/fixtures";
import { teamsStore } from "$lib/stores/TeamsStore.svelte";
import { pb } from "$lib/db-sync/pb";
import { db } from "$lib/db-sync/pb-sync";

const USER_ID = "userowner000001";
const OTHER_ID = "userowner000002";
const TEAM_ID = "teamowners00001";

type SendOptions = { method?: string; body?: Record<string, unknown> };

const sendMock = vi.fn(
  async (_path: string, _options?: SendOptions): Promise<unknown> => ({}),
);

/**
 * Le stub PocketBase ne porte pas `send` (routes custom) : on l'attache à
 * l'instance réelle du singleton, que le store utilise.
 */
function installSendMock(): void {
  (pb as unknown as { send: typeof sendMock }).send = sendMock;
}

/**
 * Sème une équipe côté « serveur » avec les membres déjà expandus — le stub
 * ignore l'option `expand` des lectures, comme une réponse PB complète.
 */
function seedTeam(
  overrides: { members?: string[]; owners?: string[] } = {},
): void {
  const members = overrides.members ?? [USER_ID, OTHER_ID];
  const owners = overrides.owners ?? [USER_ID];
  currentFakePb().seed("teams", [
    makeTeamServerRecord({
      id: TEAM_ID,
      name: "Équipe test",
      members,
      owners,
      memberName: (_id, index) => `user${index}`,
    }),
  ]);
}

beforeEach(async () => {
  currentFakePb().reset();
  // softReset : purge table + curseur sans désabonner le bridge liveQuery
  // du singleton (destroy le rendrait de nouveau armable).
  await teamsStore.softReset();
  await teamsStore.loadCache();
  await waitForTick(5);
  sendMock.mockReset();
  sendMock.mockResolvedValue({});
  installSendMock();
});

describe("TeamsStore — payloads owners", () => {
  it("createTeam envoie members + owners, sans createdBy/roles/isPublic", async () => {
    await teamsStore.createTeam("Cuisiniers", {
      description: "La brigade",
      city: "Lyon",
    });

    const records = currentFakePb().records("teams");
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record).toMatchObject({
      name: "Cuisiniers",
      members: [USER_ID],
      owners: [USER_ID],
      description: "La brigade",
      city: "Lyon",
    });
    expect(record).not.toHaveProperty("createdBy");
    expect(record).not.toHaveProperty("roles");
    expect(record).not.toHaveProperty("isPublic");
  });

  it("updateTeam n'écrit plus isPublic", async () => {
    seedTeam();
    await teamsStore.updateTeam(TEAM_ID, "Nouveau nom", {
      description: "maj",
      city: "Nantes",
    });

    const record = currentFakePb().records("teams")[0];
    expect(record).toMatchObject({
      name: "Nouveau nom",
      description: "maj",
      city: "Nantes",
    });
    expect(record).not.toHaveProperty("isPublic");
  });
});

describe("TeamsStore — dérivation des rôles depuis owners", () => {
  it("owner → [owner], membre → [member]", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [OTHER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    const team = teamsStore.getTeamById(TEAM_ID);
    expect(
      team?.members.find((member) => member.userId === USER_ID)?.roles,
    ).toEqual(["member"]);
    expect(
      team?.members.find((member) => member.userId === OTHER_ID)?.roles,
    ).toEqual(["owner"]);
    expect(team?.city).toBe("");
    expect(team).not.toHaveProperty("prefs");
    expect(team).not.toHaveProperty("total");
    expect(team?.members[0]).not.toHaveProperty("confirmed");
  });
});

describe("TeamsStore — removeMember", () => {
  it("retire le membre et laisse owners inchangé", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();

    await teamsStore.removeMember(TEAM_ID, OTHER_ID);

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
    expect(record).not.toHaveProperty("roles");
  });

  it("retire aussi l'utilisateur de owners quand il était owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID, OTHER_ID] });
    await teamsStore.syncInitial();

    await teamsStore.removeMember(TEAM_ID, OTHER_ID);

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
  });

  it("refuse localement le retrait du dernier owner", async () => {
    seedTeam({ members: [USER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();

    await expect(teamsStore.removeMember(TEAM_ID, USER_ID)).rejects.toThrow(
      /dernier administrateur/,
    );

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
  });
});

describe("TeamsStore — updateMemberRole", () => {
  it("promeut un membre en owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await teamsStore.updateMemberRole(TEAM_ID, OTHER_ID, "owner");

    expect(currentFakePb().records("teams")[0].owners).toEqual([
      USER_ID,
      OTHER_ID,
    ]);
    await waitForCondition(
      () =>
        teamsStore
          .getTeamById(TEAM_ID)
          ?.members.find((member) => member.userId === OTHER_ID)
          ?.roles?.includes("owner") === true,
      "le rôle promu est visible dans la vue",
    );
  });

  it("rétrograde un owner en member", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID, OTHER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await teamsStore.updateMemberRole(TEAM_ID, OTHER_ID, "member");

    expect(currentFakePb().records("teams")[0].owners).toEqual([USER_ID]);
    await waitForCondition(
      () =>
        teamsStore
          .getTeamById(TEAM_ID)
          ?.members.find((member) => member.userId === OTHER_ID)
          ?.roles?.includes("member") === true,
      "le rôle rétrogradé est visible dans la vue",
    );
  });

  it("refuse localement de rétrograder le dernier owner", async () => {
    seedTeam({ members: [USER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();

    await expect(
      teamsStore.updateMemberRole(TEAM_ID, USER_ID, "member"),
    ).rejects.toThrow(/dernier administrateur/);

    expect(currentFakePb().records("teams")[0].owners).toEqual([USER_ID]);
  });
});

describe("TeamsStore — leaveTeam", () => {
  it("appelle la route serveur puis purge l'équipe et revalide", async () => {
    const fake = currentFakePb();
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [OTHER_ID] });
    await teamsStore.syncInitial();
    expect(await db.teams.get(TEAM_ID)).toBeTruthy();

    sendMock.mockImplementation(async (path) => {
      // La règle serveur `teams` ne livre plus l'équipe au membre sortant :
      // la revalidation ne doit pas la réinscrire dans le cache. Le stub ne
      // porte pas de règle, on retire donc la ligne du « serveur » pour
      // reproduire le périmètre qu'elle applique.
      if (path === "/api/enka/leave-team") {
        const rows = fake.records("teams");
        const index = rows.findIndex((row) => row.id === TEAM_ID);
        if (index >= 0) rows.splice(index, 1);
      }
      return {};
    });

    await teamsStore.leaveTeam(TEAM_ID);

    expect(sendMock).toHaveBeenCalledWith("/api/enka/leave-team", {
      method: "POST",
      body: { teamId: TEAM_ID },
    });
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) === undefined,
      "l'équipe quittée disparaît de la vue",
    );
    expect(await db.teams.get(TEAM_ID)).toBeUndefined();
  });
});

describe("TeamsStore — succession (suppression de compte)", () => {
  it("getSuccessorCandidates écarte le compte sortant et garde le nom", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    const candidates = await teamsStore.getSuccessorCandidates(
      TEAM_ID,
      USER_ID,
    );

    expect(candidates).toEqual([{ userId: OTHER_ID, name: "user1" }]);
  });

  it("getSuccessorCandidates revalide puis lit la row brute hors vue", async () => {
    // Aucun syncInitial : la vue est vide, le repli fetchTeam + row Dexie doit
    // répondre malgré l'alimentation asynchrone du bridge liveQuery.
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });

    const candidates = await teamsStore.getSuccessorCandidates(
      TEAM_ID,
      USER_ID,
    );

    expect(candidates).toEqual([{ userId: OTHER_ID, name: "user1" }]);
  });

  it("transferOwnership écrit le successeur quand le compte est le dernier owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await teamsStore.transferOwnership(TEAM_ID, OTHER_ID);

    expect(currentFakePb().records("teams")[0].owners).toEqual([OTHER_ID]);
    await waitForCondition(
      () =>
        teamsStore
          .getTeamById(TEAM_ID)
          ?.members.find((member) => member.userId === OTHER_ID)
          ?.roles?.includes("owner") === true,
      "le successeur est owner dans la vue",
    );
  });

  it("transferOwnership ne touche à rien quand un autre owner subsiste", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID, OTHER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await teamsStore.transferOwnership(TEAM_ID, OTHER_ID);

    expect(currentFakePb().records("teams")[0].owners).toEqual([
      USER_ID,
      OTHER_ID,
    ]);
  });

  it("transferOwnership ne touche à rien quand le compte n'est pas owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [OTHER_ID] });
    await teamsStore.syncInitial();
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await teamsStore.transferOwnership(TEAM_ID, USER_ID);

    expect(currentFakePb().records("teams")[0].owners).toEqual([OTHER_ID]);
  });
});

describe("TeamsStore — invitations", () => {
  it("transmet le rôle owner demandé", async () => {
    seedTeam();

    await teamsStore.inviteTeamMember(TEAM_ID, {
      userIds: [OTHER_ID],
      role: "owner",
    });

    expect(sendMock).toHaveBeenCalledWith("/api/enka/invite-to-team", {
      method: "POST",
      body: { teamId: TEAM_ID, userIds: [OTHER_ID], role: "owner" },
    });
  });

  it("transmet member par défaut", async () => {
    seedTeam();

    await teamsStore.inviteTeamMember(TEAM_ID, {
      emails: ["nouveau@example.test"],
    });

    expect(sendMock).toHaveBeenCalledWith("/api/enka/invite-to-team", {
      method: "POST",
      body: {
        teamId: TEAM_ID,
        emails: ["nouveau@example.test"],
        role: "member",
      },
    });
  });
});
