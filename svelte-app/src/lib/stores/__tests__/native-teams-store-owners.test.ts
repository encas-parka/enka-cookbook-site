/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — `owners` est la source d'autorité des équipes.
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
 *  - `leaveTeam` passe par `POST /api/enka/leave-team` (jamais par un update
 *    de la row, interdit aux non-owners) puis purge l'équipe et resynchronise ;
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
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { T0, T1 } from "./harness/fixtures";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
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

function userRecord(id: string, name: string) {
  return {
    id,
    name,
    email: `${name}@example.test`,
    created: pbDate(T0),
  };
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
    {
      id: TEAM_ID,
      name: "Équipe test",
      members,
      owners,
      created: pbDate(T0),
      updated: pbDate(T1),
      expand: {
        members: members.map((id, index) => userRecord(id, `user${index}`)),
      },
    },
  ]);
}

beforeEach(async () => {
  currentFakePb().reset();
  // softReset : purge table + curseur sans désabonner le bridge liveQuery
  // du singleton (destroy le rendrait définitivement aveugle).
  await nativeTeamsStore.softReset();
  await waitForTick(5);
  sendMock.mockReset();
  sendMock.mockResolvedValue({});
  installSendMock();
});

describe("NativeTeamsStore — payloads owners", () => {
  it("createTeam envoie members + owners, sans createdBy/roles/isPublic", async () => {
    await nativeTeamsStore.createTeam("Cuisiniers", {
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
    await nativeTeamsStore.updateTeam(TEAM_ID, "Nouveau nom", {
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

describe("NativeTeamsStore — dérivation des rôles depuis owners", () => {
  it("owner → [owner], membre → [member]", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [OTHER_ID] });
    await nativeTeamsStore.syncInitial();
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    const team = nativeTeamsStore.getTeamById(TEAM_ID);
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

describe("NativeTeamsStore — removeMember", () => {
  it("retire le membre et laisse owners inchangé", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await nativeTeamsStore.syncInitial();

    await nativeTeamsStore.removeMember(TEAM_ID, OTHER_ID);

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
    expect(record).not.toHaveProperty("roles");
  });

  it("retire aussi l'utilisateur de owners quand il était owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID, OTHER_ID] });
    await nativeTeamsStore.syncInitial();

    await nativeTeamsStore.removeMember(TEAM_ID, OTHER_ID);

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
  });

  it("refuse localement le retrait du dernier owner", async () => {
    seedTeam({ members: [USER_ID], owners: [USER_ID] });
    await nativeTeamsStore.syncInitial();

    await expect(
      nativeTeamsStore.removeMember(TEAM_ID, USER_ID),
    ).rejects.toThrow(/dernier administrateur/);

    const record = currentFakePb().records("teams")[0];
    expect(record.members).toEqual([USER_ID]);
    expect(record.owners).toEqual([USER_ID]);
  });
});

describe("NativeTeamsStore — updateMemberRole", () => {
  it("promeut un membre en owner", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID] });
    await nativeTeamsStore.syncInitial();
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await nativeTeamsStore.updateMemberRole(TEAM_ID, OTHER_ID, "owner");

    expect(currentFakePb().records("teams")[0].owners).toEqual([
      USER_ID,
      OTHER_ID,
    ]);
    await waitForCondition(
      () =>
        nativeTeamsStore
          .getTeamById(TEAM_ID)
          ?.members.find((member) => member.userId === OTHER_ID)
          ?.roles?.includes("owner") === true,
      "le rôle promu est visible dans la vue",
    );
  });

  it("rétrograde un owner en member", async () => {
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [USER_ID, OTHER_ID] });
    await nativeTeamsStore.syncInitial();
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID) !== undefined,
      "la vue reflète la table brute",
    );

    await nativeTeamsStore.updateMemberRole(TEAM_ID, OTHER_ID, "member");

    expect(currentFakePb().records("teams")[0].owners).toEqual([USER_ID]);
    await waitForCondition(
      () =>
        nativeTeamsStore
          .getTeamById(TEAM_ID)
          ?.members.find((member) => member.userId === OTHER_ID)
          ?.roles?.includes("member") === true,
      "le rôle rétrogradé est visible dans la vue",
    );
  });

  it("refuse localement de rétrograder le dernier owner", async () => {
    seedTeam({ members: [USER_ID], owners: [USER_ID] });
    await nativeTeamsStore.syncInitial();

    await expect(
      nativeTeamsStore.updateMemberRole(TEAM_ID, USER_ID, "member"),
    ).rejects.toThrow(/dernier administrateur/);

    expect(currentFakePb().records("teams")[0].owners).toEqual([USER_ID]);
  });
});

describe("NativeTeamsStore — leaveTeam", () => {
  it("appelle la route serveur puis purge l'équipe et revalide", async () => {
    const fake = currentFakePb();
    seedTeam({ members: [USER_ID, OTHER_ID], owners: [OTHER_ID] });
    await nativeTeamsStore.syncInitial();
    expect(await db.teams.get(TEAM_ID)).toBeTruthy();

    sendMock.mockImplementation(async (path) => {
      // Le serveur retire l'utilisateur : la revalidation ne doit pas le
      // réinscrire dans le cache.
      if (path === "/api/enka/leave-team") {
        const record = fake.records("teams").find((row) => row.id === TEAM_ID)!;
        fake.putRecord("teams", { ...record, members: [OTHER_ID] });
      }
      return {};
    });

    await nativeTeamsStore.leaveTeam(TEAM_ID);

    expect(sendMock).toHaveBeenCalledWith("/api/enka/leave-team", {
      method: "POST",
      body: { teamId: TEAM_ID },
    });
    await waitForCondition(
      () => nativeTeamsStore.getTeamById(TEAM_ID) === undefined,
      "l'équipe quittée disparaît de la vue",
    );
    expect(await db.teams.get(TEAM_ID)).toBeUndefined();
  });
});

describe("NativeTeamsStore — invitations", () => {
  it("transmet le rôle owner demandé", async () => {
    seedTeam();

    await nativeTeamsStore.inviteTeamMember(TEAM_ID, {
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

    await nativeTeamsStore.inviteTeamMember(TEAM_ID, {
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
