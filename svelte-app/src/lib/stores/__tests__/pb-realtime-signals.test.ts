/**
 * @vitest-environment jsdom
 */

/**
 * pb-realtime — signaux SSE (connect/disconnect) et cycle de vie auth.
 *
 * La lib signale, l'app décide : les statuts sortent par le callback
 * `onStatus` passé à l'init. Contrats épinglés :
 *  - la première connexion PB_CONNECT est consommée (hasConnectedOnce),
 *    les suivantes notifient les listeners de reconnexion (resync orchestrateur)
 *  - onDisconnect avec abonnés actifs → « realtime-unavailable » APRÈS le
 *    debounce de 3 s (le SDK tire onDisconnect à chaque cycle de backoff
 *    ~2 s — sans debounce, la StatusBar clignoterait)
 *  - une reconnexion dans la fenêtre de debounce annule l'affichage
 *    (micro-coupure jamais visible) tout en notifiant le resync
 *  - onDisconnect sans abonné actif (autoclose propre, ex. logout) → jamais
 *    « realtime-unavailable »
 *  - le retour du SSE (PB_CONNECT) n'écrit JAMAIS « connected » — il
 *    déclenche le resync qui tranche (contrat des écrivains du statut)
 *  - teardown : unsubscribe PB_CONNECT, hook retiré, callback null reçu,
 *    hasConnectedOnce réinitialisé (re-login = première connexion re-consommée)
 *  - échec d'abonnement au login (serveur injoignable) : résilient, sans crash
 *
 * Le module `pb` est mocké ici (surface `realtime` minimale) — le stub t12
 * n'expose pas les signaux SSE.
 */

const { fakeRealtime } = vi.hoisted(() => {
  /**
   * Faux `RealtimeService` minimal mais fidèle sur le point qui a laissé
   * passer le finding critique : `unsubscribe()` sans topic **vide la map**,
   * `PB_CONNECT` compris, et ferme la socket.
   */
  class FakeRealtime {
    isConnected = false;
    onDisconnect: ((activeSubscriptions: string[]) => void) | undefined;
    /** Handles de souscription réellement appelés. */
    unsubscribeCalls = 0;
    /** Topics retirés par `unsubscribe(topic)` (nettoyage ciblé). */
    topicUnsubscribes: string[] = [];
    subscribeCalls = 0;
    subscriptions = new Map<string, Set<(data: unknown) => void>>();

    async subscribe(
      topic: string,
      callback: (data: unknown) => void,
    ): Promise<() => Promise<void>> {
      this.subscribeCalls++;
      const listeners = this.subscriptions.get(topic) ?? new Set();
      listeners.add(callback);
      this.subscriptions.set(topic, listeners);
      return async () => {
        this.unsubscribeCalls++;
        const current = this.subscriptions.get(topic);
        current?.delete(callback);
        if (current && current.size === 0) this.subscriptions.delete(topic);
      };
    }

    async unsubscribe(topic?: string): Promise<void> {
      if (topic) {
        this.topicUnsubscribes.push(topic);
        this.subscriptions.delete(topic);
      } else {
        this.subscriptions.clear();
      }
      if (this.subscriptions.size === 0) {
        this.isConnected = false;
        // Le SDK appelle onDisconnect APRÈS avoir vidé la map : la liste
        // reçue est vide (débranchement propre, ignoré par pb-realtime).
        this.onDisconnect?.([]);
      }
    }

    emitConnect(): void {
      this.isConnected = true;
      for (const cb of [...(this.subscriptions.get("PB_CONNECT") ?? [])]) {
        cb({});
      }
    }

    emitDisconnect(activeSubscriptions: string[]): void {
      this.isConnected = false;
      this.onDisconnect?.(activeSubscriptions);
    }
  }

  return { fakeRealtime: new FakeRealtime() };
});

vi.mock("$lib/db-sync/pb", () => ({ pb: { realtime: fakeRealtime } }));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  initRealtimeSignals,
  onRealtimeReconnect,
  resetRealtimeSignals,
  teardownRealtimeSignals,
  type RealtimeSignalHandlers,
} from "$lib/db-sync/pb-realtime";

let reconnectCallCount = 0;
let unregisterReconnect: (() => void) | null = null;
let statuses: Array<"realtime-unavailable" | null> = [];

/** Câble les signaux vers le journal `statuses` (l'app fait de même). */
function initSignals(): Promise<void> {
  const handlers: RealtimeSignalHandlers = {
    onStatus: (status) => statuses.push(status),
  };
  return initRealtimeSignals(handlers);
}

/** Dernier statut émis (null si aucun — même lecture que l'affichage). */
function lastStatus(): "realtime-unavailable" | null {
  return statuses.length > 0 ? statuses[statuses.length - 1] : null;
}

describe("pb-realtime signals", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reconnectCallCount = 0;
    statuses = [];
    unregisterReconnect = onRealtimeReconnect(() => {
      reconnectCallCount++;
    });
  });

  afterEach(async () => {
    await teardownRealtimeSignals();
    if (unregisterReconnect) unregisterReconnect();
    unregisterReconnect = null;
    fakeRealtime.unsubscribeCalls = 0;
    fakeRealtime.topicUnsubscribes = [];
    fakeRealtime.subscribeCalls = 0;
    fakeRealtime.subscriptions.clear();
    vi.useRealTimers();
  });

  it("consomme la première connexion puis notifie les reconnexions", async () => {
    await initSignals();

    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(0);
    expect(lastStatus()).toBeNull();

    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(1);
  });

  it("émet « realtime-unavailable » seulement après le debounce de 3 s", async () => {
    await initSignals();
    fakeRealtime.emitConnect();

    fakeRealtime.emitDisconnect(["events"]);
    vi.advanceTimersByTime(2_999);
    expect(lastStatus()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(lastStatus()).toBe("realtime-unavailable");
  });

  it("annule l'affichage si une reconnexion survient dans la fenêtre de debounce", async () => {
    await initSignals();
    fakeRealtime.emitConnect();

    fakeRealtime.emitDisconnect(["events"]);
    fakeRealtime.emitConnect();
    vi.advanceTimersByTime(5_000);
    expect(lastStatus()).toBeNull();
    // la reconnexion notifie quand même le resync orchestrateur
    expect(reconnectCallCount).toBe(1);
  });

  it("ignore un débranchement propre (aucun abonné actif)", async () => {
    await initSignals();
    fakeRealtime.emitConnect();

    fakeRealtime.emitDisconnect([]);
    vi.advanceTimersByTime(10_000);
    expect(lastStatus()).toBeNull();
  });

  it("PB_CONNECT (retour du SSE) n'écrit jamais « connected » — le resync tranche", async () => {
    await initSignals();
    fakeRealtime.emitConnect();

    // Reconnexions en série : aucun statut émis, seulement des resyncs.
    fakeRealtime.emitConnect();
    fakeRealtime.emitConnect();
    vi.advanceTimersByTime(10_000);
    expect(statuses).toEqual([]);
    expect(reconnectCallCount).toBe(2);
  });

  it("teardown : unsub PB_CONNECT, hook retiré, callback null, re-init re-consomme", async () => {
    await initSignals();
    fakeRealtime.emitConnect();
    fakeRealtime.emitDisconnect(["events"]);
    vi.advanceTimersByTime(3_000);
    expect(lastStatus()).toBe("realtime-unavailable");

    await teardownRealtimeSignals();
    expect(fakeRealtime.unsubscribeCalls).toBe(1);
    expect(fakeRealtime.onDisconnect).toBeUndefined();
    expect(lastStatus()).toBeNull();

    // plus aucun effet post-teardown (pas de hook, pas d'abonné)
    fakeRealtime.emitDisconnect(["events"]);
    vi.advanceTimersByTime(5_000);
    expect(lastStatus()).toBeNull();
    expect(reconnectCallCount).toBe(0);

    // re-init : la première connexion est re-consommée
    await initSignals();
    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(0);
    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(1);
  });

  it("échec d'abonnement au login (serveur injoignable) : résilient, sans crash", async () => {
    const original = fakeRealtime.subscribe.bind(fakeRealtime);
    fakeRealtime.subscribe = async () => {
      throw new Error("connect failed");
    };

    await expect(initSignals()).resolves.toBeUndefined();
    expect(fakeRealtime.onDisconnect).toBeUndefined();
    expect(lastStatus()).toBeNull();
    // Le SDK garde le listener d'un subscribe rejeté : nettoyage ciblé.
    expect(fakeRealtime.topicUnsubscribes).toContain("PB_CONNECT");

    // répare le fake pour le teardown d'afterEach
    fakeRealtime.subscribe = original;
  });

  it("un wipe SDK efface PB_CONNECT ; resetRealtimeSignals le ré-arme", async () => {
    await initSignals();
    fakeRealtime.emitConnect();
    expect(fakeRealtime.subscriptions.has("PB_CONNECT")).toBe(true);

    // `pb.realtime.unsubscribe()` global : la map SDK est vidée, PB_CONNECT
    // compris, et la socket ferme.
    await fakeRealtime.unsubscribe();
    expect(fakeRealtime.subscriptions.size).toBe(0);
    expect(fakeRealtime.isConnected).toBe(false);

    // Sans reset, `initRealtimeSignals` early-return sur le handle mort.
    // Avec reset, le handle est oublié et PB_CONNECT est réinstallé.
    resetRealtimeSignals();
    await initSignals();
    expect(fakeRealtime.subscriptions.get("PB_CONNECT")?.size).toBe(1);

    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(0);
    fakeRealtime.emitConnect();
    expect(reconnectCallCount).toBe(1);
  });

  it("deux init concurrentes partagent une seule souscription", async () => {
    await Promise.all([initSignals(), initSignals()]);
    expect(fakeRealtime.subscribeCalls).toBe(1);
    expect(fakeRealtime.subscriptions.get("PB_CONNECT")?.size).toBe(1);
  });

  it("reset pendant l'init : le handle tardif est refermé, sans publication", async () => {
    const original = fakeRealtime.subscribe.bind(fakeRealtime);
    let resolveSubscribe!: (unsub: () => Promise<void>) => void;
    const handle = vi.fn(async () => {});
    fakeRealtime.subscribe = () =>
      new Promise<() => Promise<void>>((resolve) => {
        resolveSubscribe = resolve;
      });

    try {
      const init = initSignals();
      resetRealtimeSignals();
      resolveSubscribe(handle);
      await init;
      await Promise.resolve();

      expect(handle).toHaveBeenCalledTimes(1);
      expect(fakeRealtime.onDisconnect).toBeUndefined();
    } finally {
      fakeRealtime.subscribe = original;
    }
  });
});
