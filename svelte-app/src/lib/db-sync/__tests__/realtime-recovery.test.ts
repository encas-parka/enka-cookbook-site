/**
 * @vitest-environment jsdom
 */

/**
 * Récupération 403 realtime — intégration lib avec un faux SDK FIDÈLE.
 *
 * Le point qui a laissé passer le finding critique : `pb.realtime.unsubscribe()`
 * sans topic vide la map du SDK (`subscriptions = {}`), `PB_CONNECT` compris,
 * et ferme l'EventSource. Les mocks à deux méthodes des tests d'orchestrateur
 * ne peuvent pas le voir. Ici :
 *  - le faux `RealtimeService` tient une vraie map topic → listeners et un
 *    `unsubscribe()` global qui l'efface ;
 *  - `pb-realtime` et `pb-collection` sont RÉELS ;
 *  - le participant est une vraie collection Dexie (events) avec ses getters
 *    `realtimeActive` / `realtimeLive`.
 *
 * Contrat : la récupération réinstalle `PB_CONNECT` ET la souscription de la
 * collection sur une connexion neuve, puis le resync de constatation écrit
 * `connected`. Un second 403 ne refait pas de wipe.
 */

const { fakeRealtime } = vi.hoisted(() => {
  class FakeRealtime {
    isConnected = false;
    clientId = "";
    onDisconnect: ((activeSubscriptions: string[]) => void) | undefined;
    /** Wipe global (`unsubscribe()` sans topic). */
    globalUnsubscribes = 0;
    /** Handles de souscription appelés (late-close inclus). */
    handleCalls = 0;
    subscriptions = new Map<string, Set<(data: unknown) => void>>();
    #connectSeq = 0;

    async subscribe(
      topic: string,
      callback: (data: unknown) => void,
    ): Promise<() => Promise<void>> {
      const listeners = this.subscriptions.get(topic) ?? new Set();
      listeners.add(callback);
      this.subscriptions.set(topic, listeners);
      if (!this.isConnected) this.#connect();
      return async () => {
        this.handleCalls++;
        const current = this.subscriptions.get(topic);
        current?.delete(callback);
        if (current && current.size === 0) this.subscriptions.delete(topic);
      };
    }

    async unsubscribeByPrefix(keyPrefix: string): Promise<void> {
      for (const topic of [...this.subscriptions.keys()]) {
        if (topic.startsWith(keyPrefix)) this.subscriptions.delete(topic);
      }
    }

    async unsubscribe(topic?: string): Promise<void> {
      if (topic) {
        this.subscriptions.delete(topic);
        return;
      }
      this.globalUnsubscribes++;
      this.subscriptions.clear();
      this.isConnected = false;
      this.clientId = "";
      // Le SDK appelle onDisconnect APRÈS avoir vidé la map : la liste reçue
      // est vide (débranchement propre, ignoré par pb-realtime).
      this.onDisconnect?.([]);
    }

    #connect(): void {
      this.isConnected = true;
      this.clientId = `client-${++this.#connectSeq}`;
      for (const cb of [...(this.subscriptions.get("PB_CONNECT") ?? [])]) {
        cb({});
      }
    }
  }

  return { fakeRealtime: new FakeRealtime() };
});

vi.mock("$lib/db-sync/pb", () => ({
  pb: {
    authStore: { token: "", record: { id: "recovery-user-0001" } },
    realtime: fakeRealtime,
    filter: (template: string, vars: Record<string, unknown>) =>
      template.replace(/\{:\w+\}/g, (token) => {
        const key = token.slice(2, -1);
        return `'${String(vars[key])}'`;
      }),
    collection: (name: string) => ({
      subscribe: (
        topic: string,
        callback: (event: unknown) => void | Promise<void>,
      ) => fakeRealtime.subscribe(`${name}/${topic}`, callback),
    }),
  },
}));

import type PocketBase from "pocketbase";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db } from "$lib/db-sync/aw-db";
import { createSyncCollection } from "$lib/db-sync/pb-collection";
import {
  initRealtimeSignals,
  teardownRealtimeSignals,
} from "$lib/db-sync/pb-realtime";
import {
  RealtimeAuthMismatchError,
  reportRealtimeAuthMismatch,
} from "$lib/db-sync/realtime-auth-mismatch";
import { SyncRegistry } from "$lib/db-sync/registry";
import type { SyncParticipant } from "$lib/db-sync/registry";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import { reconcileSessionRealtime } from "$lib/db-sync/session-realtime";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import type { Main } from "$lib/types/pb";

/** Faux client minimal consommé par `createSyncCollection`. */
const fakePb = {
  realtime: fakeRealtime,
  filter: (template: string, vars: Record<string, unknown>) =>
    template.replace(/\{:\w+\}/g, (token) => {
      const key = token.slice(2, -1);
      return `'${String(vars[key])}'`;
    }),
  collection: (name: string) => ({
    subscribe: (
      topic: string,
      callback: (event: unknown) => void | Promise<void>,
    ) => fakeRealtime.subscribe(`${name}/${topic}`, callback),
  }),
};

function makeCollection() {
  return createSyncCollection<Main>(
    fakePb as unknown as PocketBase,
    db.events,
    "events",
  );
}

function makeParticipant(
  collection: ReturnType<typeof makeCollection>,
): SyncParticipant {
  return {
    id: "events",
    scope: "auth-scoped",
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
  };
}

function makeOrchestrator(registry: SyncRegistry, statuses: string[]) {
  return new SessionOrchestrator(
    {
      onStatus: (status) => statuses.push(status),
      isAuthenticated: () => true,
      refreshAuthToken: async () => {},
      onAuthError: () => {},
      ensureRealtimeSignals: () => initRealtimeSignals({ onStatus: () => {} }),
    },
    registry,
  );
}

describe("récupération 403 realtime — wipe SDK fidèle", () => {
  beforeEach(async () => {
    await clearDexie();
    await teardownRealtimeSignals();
    fakeRealtime.subscriptions.clear();
    fakeRealtime.isConnected = false;
    fakeRealtime.clientId = "";
    fakeRealtime.onDisconnect = undefined;
    fakeRealtime.globalUnsubscribes = 0;
    fakeRealtime.handleCalls = 0;
  });

  afterEach(async () => {
    await teardownRealtimeSignals();
    fakeRealtime.subscriptions.clear();
  });

  it("réinstalle PB_CONNECT et la collection, puis le resync de constatation écrit connected", async () => {
    const registry = new SyncRegistry();
    const collection = makeCollection();
    registry.register(makeParticipant(collection));
    const statuses: string[] = [];
    const orchestrator = makeOrchestrator(registry, statuses);

    // Session nominale : signaux + collection armés sur la même connexion.
    await initRealtimeSignals({ onStatus: () => {} });
    const ref = collection.ensureSubscribed();
    await reconcileSessionRealtime();
    await ref?.established;
    expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);
    expect(fakeRealtime.subscriptions.has("events/*")).toBe(true);
    expect(collection.isLive()).toBe(true);

    // 403 isSameAuth signalé par la collection (ou par un ré-armement).
    reportRealtimeAuthMismatch(new RealtimeAuthMismatchError(new Error("403")));

    await vi.waitFor(
      () => {
        expect(fakeRealtime.globalUnsubscribes).toBe(1);
        expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);
        expect(fakeRealtime.subscriptions.has("events/*")).toBe(true);
      },
      { timeout: 2_000 },
    );

    // La collection app-side a bien été invalidée puis ré-armée sur une
    // connexion neuve (clientId différent de celui d'avant le wipe).
    expect(collection.isRegistered()).toBe(true);
    expect(collection.isLive()).toBe(true);

    // Le resync de constatation (500 ms de debounce) écrit le verdict.
    await vi.waitFor(() => expect(statuses).toContain("connected"), {
      timeout: 2_000,
    });
    // Aucun statut n'a été écrit par la récupération elle-même : le premier
    // statut observé est celui du resync.
    expect(statuses[0]).toBe("connected");

    // Un second 403 ne refait pas de wipe.
    reportRealtimeAuthMismatch(new RealtimeAuthMismatchError(new Error("403")));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fakeRealtime.globalUnsubscribes).toBe(1);
    expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);
    expect(fakeRealtime.subscriptions.has("events/*")).toBe(true);

    // Le resync manuel reste vert (pas de faux négatif après récupération).
    statuses.length = 0;
    await orchestrator.performResync(false, "visibility");
    expect(statuses).toEqual(["connected"]);
  });
});
