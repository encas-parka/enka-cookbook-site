/**
 * @vitest-environment jsdom
 */

/**
 * Établissement d'une souscription — « en attente n'est pas morte ».
 *
 * Le défaut produit : un verdict de resync tombait pendant la soumission
 * initiale (`subscribe()` non résolue), lisait `isLive() === false` et posait
 * « temps réel indisponible » alors que le transport venait d'être établi.
 *
 * Seam : vraie collection Dexie (events) pilotée par un faux transport dont
 * `subscribe` est différé puis rejeté, vrai orchestrateur et vrai registre.
 */

const { transport } = vi.hoisted(() => ({
  transport: {
    isConnected: true,
    unsubscribe: vi.fn(async () => {}),
  },
}));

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
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import type { Main } from "$lib/types/pb";

type SubscribeMode = "pending" | "throw";

let subscribeMode: SubscribeMode = "pending";
let rejectSubscribe: ((err: unknown) => void) | null = null;

/** Faux client minimal : seule la surface consommée par la collection. */
const client = {
  realtime: transport,
  filter: (template: string, vars: Record<string, unknown>) =>
    template.replace(/\{:\w+\}/g, (token) => {
      const key = token.slice(2, -1);
      return `'${String(vars[key])}'`;
    }),
  collection: () => ({
    subscribe: () => {
      if (subscribeMode === "throw") {
        throw new Error("realtime refused");
      }
      return new Promise<() => Promise<void>>((_resolve, reject) => {
        rejectSubscribe = reject;
      });
    },
  }),
};

function makeParticipant(): {
  participant: SyncParticipant;
  collection: ReturnType<typeof createSyncCollection<Main>>;
} {
  const collection = createSyncCollection<Main>(
    client as unknown as PocketBase,
    db.events,
    "events",
  );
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
    transport.isConnected = true;
    subscribeMode = "pending";
    rejectSubscribe = null;
  });

  afterEach(async () => {
    await clearDexie();
  });

  it("pending : « connected » ; rejet : « temps réel indisponible »", async () => {
    const registry = new SyncRegistry();
    const { collection, participant } = makeParticipant();
    registry.register(participant);
    const statuses: string[] = [];
    const orchestrator = makeOrchestrator(registry, statuses);

    await orchestrator.performResync(false, "visibility");

    // Soumission non réglée : la déclaration est vivante, aucun dégradé.
    expect(collection.isRegistered()).toBe(true);
    expect(collection.isLive()).toBe(true);
    expect(statuses).toEqual(["connected"]);

    // Rejet d'établissement : l'entrée quitte la map.
    rejectSubscribe?.(new Error("realtime refused"));
    await waitForTick(2);
    expect(collection.isRegistered()).toBe(false);
    expect(collection.lastError()).toBeInstanceOf(Error);

    // La passe suivante ré-arme (et le rejet la dégrade) — plus de silence
    // mensonger sur un direct mort.
    subscribeMode = "throw";
    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["connected", "realtime-unavailable"]);
  });
});
