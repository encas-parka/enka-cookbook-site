/**
 * @vitest-environment jsdom
 */

/**
 * TeamsStore — le SSE `teams` est une déclaration de session.
 *
 * Contrats épinglés :
 *  - la déclaration (`key: teams`, `topic: teams/*`) survit aux
 *    redéclarations (remplacée, jamais empilée) et un reset la retire ;
 *  - create/update sont des signaux de REFETCH : le handler appelle
 *    `revalidate` (avec expand), il n'applique jamais le record brut ;
 *  - un `delete` est autoritaire : la ligne locale disparaît immédiatement ;
 *  - une livraison déjà en file après un reset n'écrit plus rien ;
 *  - le store ne détient ni handle ni compteur app-side.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userteams00001",
    userName: "team-user",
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
import { makeTeamServerRecord, T1 } from "./harness/fixtures";
import { teamsStore } from "$lib/stores/TeamsStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { db } from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import {
  armIdentityBarrier,
  resetIdentityBarrier,
} from "$lib/db-sync/identity-barrier";

const USER_ID = "userteams00001";
const TEAM_ID = "teamrealtime0001";
const TEAM_KEY = "teams";

const T2 = new Date(T1.getTime() + 60_000);

function serverTeam(id = TEAM_ID, name = "Live team", updated = pbDate(T1)) {
  return makeTeamServerRecord({
    id,
    name,
    updated,
    members: [USER_ID],
    owners: [USER_ID],
    memberName: () => "Team user",
  });
}

function teamsDeclarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) => declaration.key === TEAM_KEY) ?? []
  );
}

function teamsDeclared(): boolean {
  return peekSessionRealtime()?.has(TEAM_KEY) ?? false;
}

function teamsLive(): boolean {
  return peekSessionRealtime()?.supervisor.liveFor([TEAM_KEY]) ?? false;
}

describe("TeamsStore — déclaration SSE de session", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    resetIdentityBarrier();
    // Le foyer de session vit au module : entre deux cas, ses déclarations
    // (y compris celles d'autres suites) sont retirées du transport.
    await resetSessionRealtime("logout");
    await teamsStore.softReset();
    await teamsStore.loadCache();
    await waitForTick(5);
  });

  it("un update reçu en direct déclenche un refetch (pas d'écriture brute)", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    await teamsStore.syncInitial();
    await waitForTick(3);
    expect(fake.fetchCalls("teams")).toHaveLength(1);

    await teamsStore.setupRealtime();
    expect(teamsDeclarations().map((declaration) => declaration.topic)).toEqual(
      ["teams/*"],
    );
    expect(teamsDeclared()).toBe(true);
    await waitForTick(3);

    fake.putRecord("teams", serverTeam(TEAM_ID, "Live team v2", pbDate(T2)));
    fake.emit(
      "teams",
      "update",
      serverTeam(TEAM_ID, "Live team v2", pbDate(T2)),
    );
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID)?.name === "Live team v2",
      "le refetch SSE met la vue à jour",
    );

    // Le handler revalide : le record SSE (sans expand) n'est jamais appliqué.
    expect(fake.fetchCalls("teams")).toHaveLength(2);
    expect(teamsLive()).toBe(true);
  });

  it("un delete reçu en direct supprime la ligne locale", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    await teamsStore.syncInitial();
    await teamsStore.setupRealtime();
    await waitForTick(5);
    expect(await db.teams.get(TEAM_ID)).toBeTruthy();

    // Le serveur a supprimé l'équipe : le delta ne la ramènera pas.
    fake.seed("teams", []);
    fake.emit("teams", "delete", { id: TEAM_ID });
    await waitForCondition(
      () => teamsStore.getTeamById(TEAM_ID) === undefined,
      "le delete SSE retire la ligne de la vue",
    );

    expect(await db.teams.get(TEAM_ID)).toBeUndefined();
    expect(teamsStore.getTeamById(TEAM_ID)).toBeUndefined();
    expect(teamsStore.teams).toEqual([]);
  });

  it("redéclarer remplace la déclaration sans l'empiler", async () => {
    currentFakePb().seed("teams", [serverTeam()]);

    await teamsStore.setupRealtime();
    await teamsStore.setupRealtime();
    await waitForTick(3);

    expect(teamsDeclarations()).toHaveLength(1);
    // La déclaration appartient à la session : une redéclaration la remplace.
    await teamsStore.setupRealtime();
    expect(teamsDeclarations()).toHaveLength(1);
  });

  it("le reset de session retire la déclaration ; aucune livraison tardive n'écrit", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    // Capture l'écouteur réellement branché : c'est la livraison « déjà en
    // file » au moment du reset, que le SDK peut encore remettre au handler.
    // Le `loadCache` du beforeEach a déjà déclaré : retirer la déclaration
    // pour capturer la souscription que `setupRealtime` rebranche.
    await resetSessionRealtime("logout");
    const originalCollection = fake.collection;
    let lateListener: ((event: unknown) => void) | null = null;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "teams") return collection;
      const originalSubscribe = collection.subscribe;
      collection.subscribe = (topic, cb, options) => {
        lateListener = cb as (event: unknown) => void;
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      await teamsStore.setupRealtime();
      await waitForTick(3);
      expect(lateListener).not.toBeNull();
      const fetchesBeforeReset = fake.fetchCalls("teams").length;

      const inFlight = lateListener!;
      await resetSessionRealtime("logout");
      await waitForTick(3);

      expect(teamsDeclarations()).toEqual([]);
      expect(teamsDeclared()).toBe(false);
      expect(teamsLive()).toBe(false);

      inFlight({ action: "update", record: serverTeam() });
      await waitForTick(5);

      expect(fake.fetchCalls("teams")).toHaveLength(fetchesBeforeReset);
      expect(teamsStore.teams).toEqual([]);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("une livraison dont l'identité a changé n'écrit pas", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);

    // Capturer l'écouteur réellement branché par la déclaration.
    await resetSessionRealtime("logout");
    const originalCollection = fake.collection;
    let listener: ((event: unknown) => void) | null = null;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "teams") return collection;
      const originalSubscribe = collection.subscribe;
      collection.subscribe = (topic, cb, options) => {
        listener = cb as (event: unknown) => void;
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      await teamsStore.setupRealtime();
      await waitForTick(3);
      expect(listener).not.toBeNull();
      const fetchesBefore = fake.fetchCalls("teams").length;

      // La déclaration existe encore (fenêtre entre le login suivant et le
      // reset du superviseur) : la barrière, armée avant la publication de la
      // nouvelle identité, rend la livraison périmée et le handler refuse.
      const session = globalState as unknown as { userId: string };
      const previousUserId = session.userId;
      session.userId = "userteams00099";
      armIdentityBarrier();
      try {
        listener!({ action: "update", record: serverTeam() });
        await waitForTick(5);
      } finally {
        session.userId = previousUserId;
      }

      expect(fake.fetchCalls("teams")).toHaveLength(fetchesBefore);
      expect(teamsStore.teams).toEqual([]);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("l'état de session se lit au superviseur, sans nouvelle déclaration", async () => {
    await teamsStore.setupRealtime();
    await waitForTick(3);
    expect(teamsDeclared()).toBe(true);

    await resetSessionRealtime("logout");
    // Lecture d'état (chemin d'introspection) : elle ne doit rien recréer —
    // la déclaration retirée reste retirée.
    expect(teamsDeclared()).toBe(false);
    expect(teamsLive()).toBe(false);
    expect(teamsDeclarations()).toEqual([]);
  });
});
