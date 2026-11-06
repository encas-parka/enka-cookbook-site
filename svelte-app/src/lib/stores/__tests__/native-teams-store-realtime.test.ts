/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — le SSE `teams` est une déclaration de session.
 *
 * Contrats épinglés :
 *  - un changement d'équipe reçu en direct déclenche le rafraîchissement
 *    complet, par la déclaration au superviseur (pas un handle écrit à la
 *    main dans le store) ;
 *  - la déclaration survit aux redéclarations (remplacée, jamais empilée) ;
 *  - un reset de session la retire ; une livraison déjà en file n'écrit plus
 *    dans l'état de l'identité close ;
 *  - le store ne détient plus de handle app-side : son `resetRealtime` est un
 *    no-op et l'état `realtimeActive`/`realtimeLive` se lit au superviseur.
 *
 * Le chargement manuel (`#loadTeams`, table enrichie, file de revalidation)
 * reste la dette fichée — il est exercé ici tel quel, jamais réécrit.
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
import { waitForTick } from "./harness/wait-for-tick";
import { T0, T1 } from "./harness/fixtures";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
import { syncRegistry } from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";

const USER_ID = "userteams00001";
const TEAM_ID = "teamrealtime0001";
const TEAM_KEY = "teams";

function serverTeam(id = TEAM_ID, name = "Live team") {
  return {
    id,
    name,
    members: [USER_ID],
    created: pbDate(T0),
    updated: pbDate(T1),
  };
}

function teamsDeclarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) => declaration.key === TEAM_KEY) ?? []
  );
}

describe("NativeTeamsStore — déclaration SSE de session", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    // Le foyer de session vit au module : entre deux cas, ses déclarations
    // (y compris celles d'autres suites) sont retirées du transport.
    await resetSessionRealtime("logout");
    await nativeTeamsStore.destroy();
  });

  it("un changement reçu en direct rafraîchit les équipes par le superviseur", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);
    const participant = syncRegistry.get("teams")!;

    // Sans déclaration, la livraison n'a aucun chemin app-side.
    fake.emit("teams", "update", serverTeam(TEAM_ID, "Ignored"));
    await waitForTick(3);
    expect(fake.fetchCalls("teams")).toHaveLength(0);
    expect(nativeTeamsStore.teams).toEqual([]);

    await nativeTeamsStore.setupRealtime();
    expect(teamsDeclarations().map((declaration) => declaration.topic)).toEqual(
      ["teams/*"],
    );
    expect(participant.realtimeActive).toBe(true);
    await waitForTick(3);

    // La livraison passe par l'écouteur réellement branché par le superviseur.
    fake.emit("teams", "update", serverTeam());
    await waitForTick(5);

    expect(fake.fetchCalls("teams")).toHaveLength(1);
    expect(nativeTeamsStore.teams.map((team) => team.id)).toEqual([TEAM_ID]);
    expect(participant.realtimeLive).toBe(true);
  });

  it("redéclarer remplace la déclaration sans l'empiler", async () => {
    currentFakePb().seed("teams", [serverTeam()]);

    await nativeTeamsStore.setupRealtime();
    await nativeTeamsStore.setupRealtime();
    await waitForTick(3);

    expect(teamsDeclarations()).toHaveLength(1);
    // Le no-op app-side ne retire rien : la déclaration appartient à la session.
    syncRegistry.get("teams")!.resetRealtime!();
    expect(teamsDeclarations()).toHaveLength(1);
  });

  it("le reset de session retire la déclaration ; aucune livraison tardive n'écrit", async () => {
    const fake = currentFakePb();
    fake.seed("teams", [serverTeam()]);
    const participant = syncRegistry.get("teams")!;

    // Capture l'écouteur réellement branché : c'est la livraison « déjà en
    // file » au moment du reset, que le SDK peut encore remettre au handler.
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
      await nativeTeamsStore.setupRealtime();
      await waitForTick(3);
      expect(lateListener).not.toBeNull();
      const fetchesBeforeReset = fake.fetchCalls("teams").length;

      const inFlight = lateListener!;
      await resetSessionRealtime("logout");
      await waitForTick(3);

      expect(teamsDeclarations()).toEqual([]);
      expect(participant.realtimeActive).toBe(false);
      expect(participant.realtimeLive).toBe(false);

      inFlight({ action: "update", record: serverTeam() });
      await waitForTick(5);

      expect(fake.fetchCalls("teams")).toHaveLength(fetchesBeforeReset);
      expect(nativeTeamsStore.teams).toEqual([]);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("l'état du registre se lit au superviseur, sans nouvelle déclaration", async () => {
    await nativeTeamsStore.setupRealtime();
    await waitForTick(3);
    const participant = syncRegistry.get("teams")!;
    expect(participant.realtimeActive).toBe(true);

    await resetSessionRealtime("logout");
    // Lecture d'état (chemin de l'introspection du registre) : elle ne doit
    // rien recréer — la déclaration retirée reste retirée.
    expect(participant.realtimeActive).toBe(false);
    expect(participant.realtimeLive).toBe(false);
    expect(teamsDeclarations()).toEqual([]);
  });
});
