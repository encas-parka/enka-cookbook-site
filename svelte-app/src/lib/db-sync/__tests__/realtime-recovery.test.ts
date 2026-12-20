/**
 * @vitest-environment happy-dom
 */

/**
 * Récupération 403 realtime — intégration lib avec un faux SDK FIDÈLE.
 *
 * Le scénario fidèle : le SDK a perdu l'entrée de données (wipe/reconnexion)
 * et la re-soumission est refusée en `403` `isSameAuth`. Le superviseur voit
 * ce refus comme l'issue du lot — l'orchestrateur le lit là, plus par un
 * canal par participant. Ici :
 *  - le faux `RealtimeService` tient une vraie map topic → listeners, sait
 *    perdre une entrée et refuser une re-soumission ;
 *  - le superviseur de session, `pb-collection` et l'adaptateur sont RÉELS ;
 *  - le participant est une vraie collection Dexie (events).
 *
 * Contrat : un `403` observé déclenche un reset d'identité puis une
 * réconciliation — la socket est recyclée (nouveau `clientId`, le signal
 * `PB_CONNECT` ré-armé), puis le resync de constatation écrit
 * `connected`. Un second 403 ne récupère plus.
 */

const { fakeRealtime } = vi.hoisted(() => {
  class FakeRealtime {
    isConnected = true;
    clientId = "client-1";
    clientSeq = 0;
    onDisconnect: ((activeSubscriptions: string[]) => void) | undefined;
    /** Wipe global (`unsubscribe()` sans topic). */
    globalUnsubscribes = 0;
    /** Handles de souscription appelés (late-close inclus). */
    handleCalls = 0;
    /** Souscriptions de données tentées (hors `PB_CONNECT`). */
    dataSubscribes = 0;
    /** La prochaine souscription de données est refusée en `403`. */
    rejectNextDataSubmitWith403 = false;
    subscriptions = new Map<string, Set<(data: unknown) => void>>();

    async subscribe(
      topic: string,
      callback: (data: unknown) => void,
    ): Promise<() => Promise<void>> {
      // Comme le vrai SDK : souscrire sur une socket basse ouvre la
      // connexion (ici une nouvelle identité de socket).
      if (!this.isConnected) {
        this.isConnected = true;
        this.clientId = `client-recycled-${++this.clientSeq}`;
      }
      const listeners = this.subscriptions.get(topic) ?? new Set();
      listeners.add(callback);
      this.subscriptions.set(topic, listeners);
      if (topic !== "PB_CONNECT") {
        this.dataSubscribes++;
        if (this.rejectNextDataSubmitWith403) {
          this.rejectNextDataSubmitWith403 = false;
          throw Object.assign(new Error("isSameAuth"), { status: 403 });
        }
      }
      return async () => {
        this.handleCalls++;
        const current = this.subscriptions.get(topic);
        current?.delete(callback);
        if (current && current.size === 0) this.subscriptions.delete(topic);
      };
    }

    /** Le SDK a perdu une entrée de sa map (wipe partiel / reconnexion). */
    dropTopic(topic: string): void {
      this.subscriptions.delete(topic);
    }

    async unsubscribeByTopicAndListener(
      topic: string,
      listener: (...args: unknown[]) => unknown,
    ): Promise<void> {
      const current = this.subscriptions.get(topic);
      current?.delete(listener as (data: unknown) => void);
      if (current && current.size === 0) this.subscriptions.delete(topic);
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
      // est vide (débranchement propre, ignoré par l'adaptateur).
      this.onDisconnect?.([]);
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
import { SyncRegistry } from "$lib/db-sync/registry";
import type { SyncParticipant } from "$lib/db-sync/registry";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import {
  closeSessionRealtime,
  openSessionRealtime,
  reconcileSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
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
  _collection: ReturnType<typeof makeCollection>,
): SyncParticipant {
  return {
    id: "events",
    scope: "auth-scoped",
    syncRevalidate: async () => {},
  };
}

function makeOrchestrator(registry: SyncRegistry, statuses: string[]) {
  return new SessionOrchestrator(
    {
      onStatus: (status) => statuses.push(status),
      isAuthenticated: () => true,
      isAuthExpired: () => false,
      refreshAuthToken: async () => {},
      onAuthError: () => {},
      ensureRealtimeSignals: () => openSessionRealtime(),
    },
    registry,
  );
}

describe("récupération 403 realtime — issue de lot du superviseur", () => {
  beforeEach(async () => {
    await clearDexie();
    closeSessionRealtime();
    await resetSessionRealtime("logout");
    fakeRealtime.subscriptions.clear();
    fakeRealtime.isConnected = true;
    fakeRealtime.clientId = "client-1";
    fakeRealtime.onDisconnect = undefined;
    fakeRealtime.globalUnsubscribes = 0;
    fakeRealtime.handleCalls = 0;
    fakeRealtime.dataSubscribes = 0;
    fakeRealtime.rejectNextDataSubmitWith403 = false;
  });

  afterEach(async () => {
    closeSessionRealtime();
    await resetSessionRealtime("logout");
    fakeRealtime.subscriptions.clear();
  });

  it("un 403 de re-soumission resette l'identité puis rejoue la déclaration sur la même socket", async () => {
    const registry = new SyncRegistry();
    const collection = makeCollection();
    registry.register(makeParticipant(collection));
    const statuses: string[] = [];
    const orchestrator = makeOrchestrator(registry, statuses);

    // Session nominale : signal + collection déclarés sur la même socket.
    await openSessionRealtime();
    await vi.waitFor(() =>
      expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true),
    );
    const ref = collection.ensureSubscribed();
    await reconcileSessionRealtime();
    await ref?.established;
    expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);
    expect(fakeRealtime.subscriptions.has("events/*")).toBe(true);
    expect(collection.isLive()).toBe(true);
    expect(fakeRealtime.dataSubscribes).toBe(1);

    // Le SDK a perdu l'entrée de données et refuse la re-soumission : l'issue
    // du lot porte le 403, que le superviseur expose à l'orchestrateur.
    fakeRealtime.dropTopic("events/*");
    fakeRealtime.rejectNextDataSubmitWith403 = true;
    await reconcileSessionRealtime();

    await vi.waitFor(
      () => {
        expect(fakeRealtime.subscriptions.has("events/*")).toBe(true);
        expect(collection.isLive()).toBe(true);
      },
      { timeout: 2_000 },
    );

    // La socket est recyclée (wipe global + nouvelle connexion) : c'est le
    // `clientId` neuf qui permet au serveur d'accepter l'auth courante. Le
    // signal PB_CONNECT est ré-armé sur la nouvelle socket.
    expect(fakeRealtime.globalUnsubscribes).toBe(1);
    expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);
    expect(fakeRealtime.dataSubscribes).toBe(3);
    expect(collection.isRegistered()).toBe(true);

    // Le resync de constatation (500 ms de debounce) écrit le verdict.
    await vi.waitFor(() => expect(statuses).toContain("connected"), {
      timeout: 2_000,
    });
    expect(statuses[0]).toBe("connected");

    // Un second 403 ne récupère plus : une seule re-soumission refusée, aucun
    // rejeu de récupération.
    fakeRealtime.dropTopic("events/*");
    fakeRealtime.rejectNextDataSubmitWith403 = true;
    await reconcileSessionRealtime();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fakeRealtime.dataSubscribes).toBe(4);
    expect(collection.isLive()).toBe(false);

    // Le resync manuel reste honnête : si le refus persiste, la
    // réconciliation rejoue et le verdict dit le direct dégradé.
    fakeRealtime.rejectNextDataSubmitWith403 = true;
    statuses.length = 0;
    await orchestrator.performResync(false, "visibility");
    expect(statuses).toEqual(["realtime-unavailable"]);
  });
});
