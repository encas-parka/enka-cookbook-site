/**
 * @vitest-environment jsdom
 */

/**
 * Établissement d'une déclaration — « en attente n'est pas morte ».
 *
 * Le défaut produit : un verdict de resync tombait pendant la soumission
 * initiale et lisait `isLive() === false`, posant « temps réel indisponible »
 * alors que le transport venait d'être armé. Avec le superviseur, une
 * déclaration `submitted` est vivante ; un refus de protocole la laisse
 * `unacked` et dégrade le verdict du participant.
 *
 * Seam : vraie collection Dexie (events) + vrai superviseur + faux transport
 * dont `subscribe` est différé puis rejeté, vrai orchestrateur et vrai
 * registre.
 */

const { state, transport } = vi.hoisted(() => {
  const state = {
    isConnected: true,
    mode: "pending" as "pending" | "reject400",
    rejectSubscribe: null as null | ((error: unknown) => void),
    dataSubscribes: 0,
  };
  const transport = {
    get isConnected() {
      return state.isConnected;
    },
    subscribe(topic: string, _cb: (event: unknown) => void) {
      // Le signal de connexion de l'adaptateur : établi, sans données.
      if (topic === "PB_CONNECT") return Promise.resolve(async () => {});
      state.dataSubscribes++;
      if (state.mode === "reject400") {
        return Promise.reject(
          Object.assign(new Error("realtime refused"), { status: 400 }),
        );
      }
      return new Promise<() => Promise<void>>((_resolve, reject) => {
        state.rejectSubscribe = reject;
      });
    },
    async unsubscribeByPrefix() {},
    async unsubscribe() {},
  };
  return { state, transport };
});

vi.mock("$lib/db-sync/pb", () => ({
  pb: { realtime: transport, authStore: { token: "" } },
}));

vi.mock("$lib/db-sync/pb-realtime", () => ({
  teardownRealtimeSignals: vi.fn(async () => {}),
  resetRealtimeSignals: vi.fn(() => {}),
}));

import type PocketBase from "pocketbase";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db } from "$lib/db-sync/aw-db";
import { createSyncCollection } from "$lib/db-sync/pb-collection";
import { SyncRegistry } from "$lib/db-sync/registry";
import type { SyncParticipant } from "$lib/db-sync/registry";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import {
  getSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import type { Main } from "$lib/types/pb";

/** Faux client minimal : seule la surface consommée par la collection. */
const fakePb = {
  realtime: transport,
  filter: (template: string, vars: Record<string, unknown>) =>
    template.replace(/\{:\w+\}/g, (token) => {
      const key = token.slice(2, -1);
      return `'${String(vars[key])}'`;
    }),
} as unknown as PocketBase;

function makeParticipant(): {
  participant: SyncParticipant;
  collection: ReturnType<typeof createSyncCollection<Main>>;
} {
  const collection = createSyncCollection<Main>(fakePb, db.events, "events");
  return {
    collection,
    participant: {
      id: "events",
      scope: "auth-scoped",
      syncRevalidate: async () => {},
      setupRealtime: async () => {
        collection.ensureSubscribed();
      },
      resetRealtime: () => collection.forgetSubscriptions(),
      get realtimeActive() {
        return collection.isRegistered();
      },
      get realtimeLive() {
        return collection.isLive();
      },
    },
  };
}

function makeOrchestrator(
  registry: SyncRegistry,
  statuses: string[],
): SessionOrchestrator {
  return new SessionOrchestrator(
    {
      onStatus: (status) => statuses.push(status),
      isAuthenticated: () => true,
      refreshAuthToken: async () => {},
      onAuthError: () => {},
      ensureRealtimeSignals: async () => {},
    },
    registry,
  );
}

describe("soumission en attente — le verdict de resync ne dégrade pas", () => {
  beforeEach(async () => {
    await clearDexie();
    await resetSessionRealtime("logout");
    state.isConnected = true;
    state.mode = "pending";
    state.rejectSubscribe = null;
    state.dataSubscribes = 0;
  });

  afterEach(async () => {
    await clearDexie();
  });

  it("pending : « connected » ; un refus de protocole rend le participant non vivant", async () => {
    const registry = new SyncRegistry();
    const { collection, participant } = makeParticipant();
    registry.register(participant);
    const statuses: string[] = [];
    const orchestrator = makeOrchestrator(registry, statuses);

    // La déclaration appartient au participant : l'armement de session la
    // pose, puis la réconciliation du superviseur est le seul point d'entrée.
    await participant.setupRealtime!();
    await orchestrator.performResync(false, "visibility");

    // Soumission non réglée : la déclaration est `submitted`, vivante.
    expect(getSessionRealtime().diagnostics()[0]!.state).toBe("submitted");
    expect(collection.isRegistered()).toBe(true);
    expect(collection.isLive()).toBe(true);
    expect(statuses).toEqual(["connected"]);

    // Refus de protocole : la déclaration reste enregistrée app-side mais
    // n'est plus vivante ; l'erreur est exposée pour le diagnostic.
    const reject = state.rejectSubscribe;
    expect(reject).not.toBeNull();
    reject!(Object.assign(new Error("realtime refused"), { status: 400 }));
    await waitForTick(2);

    expect(getSessionRealtime().diagnostics()[0]!.state).toBe("unacked");
    expect(collection.isRegistered()).toBe(true);
    expect(collection.isLive()).toBe(false);
    expect(collection.lastError()).toBeInstanceOf(Error);
    // Le rejet n'écrit aucun statut à lui seul : le verdict reste celui de la
    // dernière passe (la détection appartient au superviseur / ticket 09).
    expect(statuses).toEqual(["connected"]);
  });

  it("login : une déclaration en vol pendant l'armement n'écrit pas de dégradé", async () => {
    const registry = new SyncRegistry();
    for (const key of ["un", "deux"]) {
      registry.register({
        id: key,
        scope: "auth-scoped",
        realtimeActive: false,
        resetRealtime: () => {},
        setupRealtime: async () => {
          getSessionRealtime().declare({ key, topic: key });
        },
      });
    }
    const statuses: string[] = [];
    const orchestrator = makeOrchestrator(registry, statuses);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(true);
    // Le premier `declare` a lancé le lot, le second est posé pendant le
    // vol : l'un est soumis, l'autre en file du second lot. Les deux sont
    // « en attente », aucun n'est mort.
    const states = getSessionRealtime()
      .diagnostics()
      .map((diagnostic) => diagnostic.state)
      .sort();
    expect(states).toEqual(["declared", "submitted"]);
    // Pas de faux « temps réel indisponible » au login.
    expect(statuses).toEqual([]);
  });
});
