/**
 * realtime-transport — l'adaptateur du port sur un faux SDK scriptable.
 *
 * Le faux ne prouve pas le SDK (c'est le rôle de
 * `realtime-transport-conformance.test.ts`, branché sur le vrai
 * `RealtimeService`) : il laisse seulement piloter accepter, rejeter,
 * différer un envoi, rejouer la map et vider le transport, et il tient la map
 * topic → écouteurs pour compter les orphelins.
 *
 * Contrats épinglés ici :
 *  - lot vide = aucun envoi ; lot accepté = `topics` lus dans le corps du POST,
 *    lot refusé attribué à ses propres topics ;
 *  - un envoi refusé retire ses écouteurs (ni orphelin, ni doublon au rejeu) ;
 *  - `withdraw` retire par écouteur : deux déclarations voisines du même topic
 *    ne meurent pas ensemble, une clé inconnue est un no-op ;
 *  - la clé SDK distingue deux déclarations qui ne diffèrent que par
 *    filtre/options ;
 *  - la déconnexion est débouncée et n'est jamais une issue de lot ;
 *  - un reset du superviseur ne laisse que `PB_CONNECT`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { RealtimeSupervisor } from "$lib/db-sync/realtime-supervisor";
import {
  createRealtimeTransport,
  sdkTopicFor,
  type RealtimeSdkClient,
  type RealtimeSdkOptions,
  type RealtimeSdkRealtime,
  type RealtimeUnsubscribe,
} from "$lib/db-sync/realtime-transport";

type Listener = (event: unknown) => void;

interface PendingSend {
  body: { clientId: string; subscriptions: string[] };
  waiters: Array<{
    resolve: () => void;
    reject: (error: unknown) => void;
  }>;
  /** Un envoi de connexion tire les `PB_CONNECT` après succès. */
  connect: boolean;
}

/** Encodage de topic du SDK, reproduit indépendamment de l'adaptateur. */
function sdkKey(topic: string, options?: RealtimeSdkOptions): string {
  if (!options) return topic;
  const query: Record<string, string> = { ...(options.query ?? {}) };
  if (options.filter !== undefined) query.filter = options.filter;
  return (
    topic +
    "?options=" +
    encodeURIComponent(JSON.stringify({ query, headers: undefined }))
  );
}

class FakeRealtime implements RealtimeSdkRealtime {
  isConnected = false;
  onDisconnect?: (activeSubscriptions: string[]) => void;
  lastSentSubscriptions: string[] = [];
  readonly subscriptions = new Map<string, Listener[]>();
  readonly subscribeCalls: { topic: string; options?: RealtimeSdkOptions }[] =
    [];
  readonly sends: PendingSend[] = [];

  #clientId = "";
  #nextClientId = 1;
  #connectionWaiters: Array<{
    resolve: () => void;
    reject: (error: unknown) => void;
  }> = [];
  /** Les `subscribe()` d'un même tick partagent un envoi (coalescence SDK). */
  #batch: Array<{
    resolve: () => void;
    reject: (error: unknown) => void;
  }> | null = null;

  subscribe(
    topic: string,
    listener: Listener,
    options?: RealtimeSdkOptions,
  ): Promise<RealtimeUnsubscribe> {
    this.subscribeCalls.push({ topic, options });
    const key = sdkKey(topic, options);
    const existing = this.subscriptions.get(key);
    const isNewKey = !existing;
    if (existing) existing.push(listener);
    else this.subscriptions.set(key, [listener]);

    const handle: RealtimeUnsubscribe = async () => {
      this.#remove(topic, listener);
    };

    if (!this.isConnected) {
      return new Promise<RealtimeUnsubscribe>((resolve, reject) => {
        this.#connectionWaiters.push({
          resolve: () => resolve(handle),
          reject,
        });
      });
    }
    if (!isNewKey) return Promise.resolve(handle);
    return this.#send(false).then(() => handle);
  }

  async unsubscribeByPrefix(keyPrefix: string): Promise<void> {
    for (const key of this.keys()) {
      if (!`${key}?`.startsWith(keyPrefix)) continue;
      this.subscriptions.delete(key);
    }
  }

  /** Première connexion : le SDK envoie la map puis tire `PB_CONNECT`. */
  connect(): void {
    if (this.isConnected) return;
    this.isConnected = true;
    this.#clientId = `client-${this.#nextClientId++}`;
    this.#send(true).catch(() => {});
  }

  /** Reconnexion : la map entière repart, puis `PB_CONNECT`. */
  reconnect(): void {
    this.isConnected = false;
    this.connect();
  }

  /** Wipe global du transport (équivalent `unsubscribe()` sans topic). */
  wipe(): void {
    this.subscriptions.clear();
    this.lastSentSubscriptions = [];
  }

  /** Répond au plus ancien envoi en attente. */
  respond(status = 204): void {
    const send = this.sends.shift();
    if (!send) throw new Error("[faux SDK] aucun envoi en attente");
    if (status >= 400) {
      if (send.connect) {
        // Nuance mesurée : un 4xx au PREMIER submit ferme la socket.
        this.isConnected = false;
        this.#clientId = "";
        const waiters = this.#connectionWaiters;
        this.#connectionWaiters = [];
        for (const waiter of waiters) {
          waiter.reject({ status, message: "isSameAuth" });
        }
      }
      for (const waiter of send.waiters) {
        waiter.reject({ status, message: "isSameAuth" });
      }
      return;
    }
    for (const waiter of send.waiters) waiter.resolve();
    if (send.connect) {
      const waiters = this.#connectionWaiters;
      this.#connectionWaiters = [];
      for (const waiter of waiters) waiter.resolve();
      this.#emitConnect();
    }
  }

  /** Échec de transport (coupure, serveur injoignable). */
  fail(error: unknown = new Error("socket closed")): void {
    this.isConnected = false;
    this.#clientId = "";
    const waiters = this.#connectionWaiters;
    this.#connectionWaiters = [];
    for (const waiter of waiters) waiter.reject(error);
    const sends = this.sends.splice(0, this.sends.length);
    for (const send of sends) {
      for (const waiter of send.waiters) waiter.reject(error);
    }
    if (this.#batch) {
      const batch = this.#batch;
      this.#batch = null;
      for (const waiter of batch) waiter.reject(error);
    }
  }

  /** Simule la déconnexion vue par le SDK (backoff, `onDisconnect`). */
  drop(): void {
    this.isConnected = false;
    this.#clientId = "";
    this.onDisconnect?.(this.keys());
  }

  keys(): string[] {
    return [...this.subscriptions.keys()];
  }

  listenerCount(key: string): number {
    return this.subscriptions.get(key)?.length ?? 0;
  }

  deliver(key: string, event: unknown): void {
    for (const listener of [...(this.subscriptions.get(key) ?? [])]) {
      listener(event);
    }
  }

  #emitConnect(): void {
    for (const key of this.keys()) {
      if (key === "PB_CONNECT") {
        for (const listener of [...(this.subscriptions.get(key) ?? [])]) {
          listener({});
        }
      }
    }
  }

  #remove(topic: string, listener: Listener): void {
    for (const key of this.keys()) {
      if (key !== topic && !key.startsWith(`${topic}?`)) continue;
      const listeners = this.subscriptions.get(key) ?? [];
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
      if (listeners.length === 0) this.subscriptions.delete(key);
    }
  }

  #send(connect = false): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (connect) {
        this.#createSend(true, [{ resolve, reject }]);
        return;
      }
      if (!this.#batch) {
        this.#batch = [];
        queueMicrotask(() => {
          const batch = this.#batch ?? [];
          this.#batch = null;
          if (batch.length > 0) this.#createSend(false, batch);
        });
      }
      this.#batch.push({ resolve, reject });
    });
  }

  #createSend(
    connect: boolean,
    waiters: Array<{
      resolve: () => void;
      reject: (error: unknown) => void;
    }>,
  ): void {
    const body = {
      clientId: this.#clientId,
      subscriptions: this.keys(),
    };
    // Le SDK écrit le corps AVANT l'envoi : un refus le laisse en place.
    this.lastSentSubscriptions = [...body.subscriptions];
    this.sends.push({ body, waiters, connect });
  }
}

function createFake(): { sdk: FakeRealtime; client: RealtimeSdkClient } {
  const sdk = new FakeRealtime();
  return { sdk, client: { realtime: sdk } };
}

async function waitForSendCount(
  sdk: FakeRealtime,
  count: number,
): Promise<void> {
  await vi.waitFor(
    () => {
      expect(sdk.sends.length).toBe(count);
    },
    { interval: 1, timeout: 1_000 },
  );
}

/** Ouvre le transport : PB_CONNECT souscrit, envoi de connexion acquitté. */
async function openSignal(sdk: FakeRealtime): Promise<void> {
  sdk.connect();
  await waitForSendCount(sdk, 1);
  sdk.respond(204);
  await vi.waitFor(() => {
    expect(sdk.isConnected).toBe(true);
  });
}

/** Transport déjà connecté, sans signal `PB_CONNECT` (aucun `onConnect`). */
function connected(sdk: FakeRealtime): void {
  sdk.isConnected = true;
}

const declaration = (key: string, topic = key) => ({ key, topic });

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("submit — issue d'un lot", () => {
  it("un lot vide ne produit aucun envoi", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const outcome = await transport.submit([]);

    expect(outcome).toEqual({ status: "accepted", topics: [] });
    expect(sdk.sends).toHaveLength(0);
    expect(sdk.subscribeCalls).toHaveLength(0);
  });

  it("un lot accepté rend les topics réellement envoyés, lus dans le corps", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const recipes = {
      key: "recipes",
      topic: "recipes",
      filter: 'event = "e1"',
    };
    const submitted = transport.submit([declaration("events"), recipes]);
    await waitForSendCount(sdk, 1);
    const body = [...sdk.sends[0]!.body.subscriptions];
    expect(body).toEqual(["events", sdkTopicFor(recipes)]);
    sdk.respond(204);

    const outcome = await submitted;
    expect(outcome.status).toBe("accepted");
    expect(outcome.topics).toEqual(body);
  });

  it("un refus est classé sur le statut et attribué au lot qui l'a envoyé", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const first = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    const acceptedOutcome = await first;
    expect(acceptedOutcome.status).toBe("accepted");
    expect(acceptedOutcome.topics).toEqual(["events"]);

    const second = transport.submit([declaration("products")]);
    await waitForSendCount(sdk, 1);
    // Le corps de CET envoi est la map entière, pas seulement la nouveauté.
    const refusedTopics = [...sdk.sends[0]!.body.subscriptions];
    expect(refusedTopics).toEqual(["events", "products"]);
    sdk.respond(403);

    const outcome = await second;
    expect(outcome.status).toBe("rejected");
    expect((outcome as { error: unknown }).error).toMatchObject({
      status: 403,
    });
    expect(outcome.topics).toEqual(refusedTopics);
    expect(outcome.topics).not.toEqual(acceptedOutcome.topics);
    // Le lot refusé est nettoyé : rejouer n'empile pas d'orphelin.
    expect(sdk.listenerCount("products")).toBe(0);
    expect(sdk.listenerCount("events")).toBe(1);
  });

  it("un échec de transport rejette la promesse, pas une issue de lot", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);

    const submission = transport.submit([declaration("events")]);
    await vi.waitFor(() => {
      expect(sdk.listenerCount("events")).toBe(1);
    });
    sdk.fail();

    await expect(submission).rejects.toThrow(/socket closed/);
    expect(sdk.listenerCount("events")).toBe(0);
  });

  it("resoumettre une déclaration inchangée ne re-POST pas et n'empile rien", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const item = declaration("events");
    const first = transport.submit([item]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;
    expect(sdk.listenerCount("events")).toBe(1);

    const second = await transport.submit([{ ...item, onEvent: () => {} }]);
    expect(second).toEqual({ status: "accepted", topics: [] });
    expect(sdk.sends).toHaveLength(0);
    expect(sdk.listenerCount("events")).toBe(1);
  });

  it("changer la cible d'une même clé remplace l'écouteur", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const first = transport.submit([declaration("events", "events/a")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;

    const second = transport.submit([declaration("events", "events/b")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await second;

    expect(sdk.listenerCount("events/a")).toBe(0);
    expect(sdk.listenerCount("events/b")).toBe(1);
  });
});

describe("withdraw — retrait par écouteur", () => {
  it("retire la clé connue et ignore une clé inconnue", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const delivered = vi.fn();
    const submission = transport.submit([
      { key: "events", topic: "events", onEvent: delivered },
    ]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;
    expect(sdk.listenerCount("events")).toBe(1);

    await transport.withdraw(["inconnue"]);
    expect(sdk.listenerCount("events")).toBe(1);

    await transport.withdraw(["events"]);
    expect(sdk.listenerCount("events")).toBe(0);
    sdk.deliver("events", { action: "create" });
    expect(delivered).not.toHaveBeenCalled();
  });

  it("ne tue pas deux déclarations voisines du même topic", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const a = { key: "a", topic: "events", filter: 'event = "a"' };
    const b = { key: "b", topic: "events", filter: 'event = "b"' };
    const submission = transport.submit([a, b]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    const keyA = sdkTopicFor(a);
    const keyB = sdkTopicFor(b);
    expect(keyA).not.toBe(keyB);
    expect(sdk.listenerCount(keyA)).toBe(1);
    expect(sdk.listenerCount(keyB)).toBe(1);

    await transport.withdraw(["a"]);

    expect(sdk.listenerCount(keyA)).toBe(0);
    expect(sdk.listenerCount(keyB)).toBe(1);
  });

  it("referme un écouteur retiré pendant son établissement", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);

    const submission = transport.submit([declaration("events")]);
    await vi.waitFor(() => {
      expect(sdk.listenerCount("events")).toBe(1);
    });
    await transport.withdraw(["events"]);
    expect(sdk.listenerCount("events")).toBe(0);

    sdk.connect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);

    await expect(submission).resolves.toMatchObject({ status: "accepted" });
    expect(sdk.listenerCount("events")).toBe(0);
  });
});

describe("clé SDK — réversibilité et collisions", () => {
  it("le topic de l'adaptateur est exactement celui envoyé par le SDK", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const declarations = [
      { key: "events", topic: "events/*" },
      { key: "scoped", topic: "events/e1", filter: 'event = "e1"' },
      { key: "query", topic: "events/*", query: { expand: "team" } },
    ];
    const submission = transport.submit(declarations);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    expect(sdk.keys()).toEqual(declarations.map((item) => sdkTopicFor(item)));
    // Le suffixe d'options fait partie de la clé : trois entrées distinctes.
    expect(new Set(declarations.map((item) => sdkTopicFor(item))).size).toBe(3);
  });
});

describe("connexion et déconnexion", () => {
  it("connected reflète la socket", () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    expect(transport.connected).toBe(false);
    connected(sdk);
    expect(transport.connected).toBe(true);
    sdk.drop();
    expect(transport.connected).toBe(false);
  });

  it("onConnect déclenche une réconciliation sans réabonner l'existant", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    supervisor.declare(declaration("events"));
    const first = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;
    expect(sdk.listenerCount("events")).toBe(1);

    sdk.reconnect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    // Le SDK a re-soumis la map ; l'adaptateur ne réabonne rien.
    await vi.waitFor(() => {
      expect(supervisor.diagnostics()[0]!.state).toBe("acked");
    });
    expect(sdk.listenerCount("events")).toBe(1);
    expect(sdk.sends).toHaveLength(0);
  });

  it("une déconnexion stable est débouncée et n'est jamais une issue de lot", async () => {
    vi.useFakeTimers();
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    transport.onConnect(() => {});
    const stable = vi.fn();
    transport.onStableDisconnect(stable);
    await openSignal(sdk);

    sdk.drop();
    // Micro-coupure guérie avant l'échéance : rien n'est signalé.
    vi.advanceTimersByTime(1_000);
    sdk.reconnect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    vi.advanceTimersByTime(5_000);
    expect(stable).not.toHaveBeenCalled();

    // Coupure qui dure : le signal sort après le debounce.
    sdk.drop();
    vi.advanceTimersByTime(2_999);
    expect(stable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stable).toHaveBeenCalledTimes(1);
  });

  it("une déconnexion en vol produit un échec de transport, pas un refus", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const submission = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.drop();
    sdk.fail(new Error("coupure"));

    await expect(submission).rejects.toThrow(/coupure/);
    expect(sdk.listenerCount("events")).toBe(0);
  });

  it("onConnect ne prend pas possession de onDisconnect d'un tiers", () => {
    const { sdk, client } = createFake();
    const previous = vi.fn();
    sdk.onDisconnect = previous;
    const transport = createRealtimeTransport(client);

    // C'est ce que fait le constructeur du superviseur.
    transport.onConnect(() => {});

    expect(sdk.onDisconnect).toBe(previous);
  });

  it("onStableDisconnect arme le hook à la demande, filtre un débranchement propre et le rend au dernier auditeur", () => {
    vi.useFakeTimers();
    const { sdk, client } = createFake();
    const previous = vi.fn();
    sdk.onDisconnect = previous;
    const transport = createRealtimeTransport(client);
    transport.onConnect(() => {});

    const stable = vi.fn();
    const unsubscribe = transport.onStableDisconnect(stable);
    expect(sdk.onDisconnect).not.toBe(previous);
    const hook = sdk.onDisconnect!;

    // Débranchement propre : 0 abonné, pas une panne.
    hook([]);
    vi.advanceTimersByTime(5_000);
    expect(stable).not.toHaveBeenCalled();

    // Perte réelle : signal après le debounce, pas avant.
    hook(["events"]);
    vi.advanceTimersByTime(2_999);
    expect(stable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stable).toHaveBeenCalledTimes(1);

    // Dernier auditeur parti : la propriété retrouve sa valeur précédente.
    unsubscribe();
    expect(sdk.onDisconnect).toBe(previous);
    // `drop()` passe désormais par le tiers : l'adaptateur n'émet plus.
    sdk.drop();
    vi.advanceTimersByTime(5_000);
    expect(stable).toHaveBeenCalledTimes(1);
  });
});

describe("superviseur branché sur l'adaptateur", () => {
  it("un reset ne laisse aucun listener orphelin, PB_CONNECT excepté", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    supervisor.declare(declaration("events"));
    const recipes = { key: "recipes", topic: "recipes", filter: "x = 1" };
    supervisor.declare(recipes);
    const submission = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;
    expect(sdk.keys()).toEqual(["PB_CONNECT", "events", sdkTopicFor(recipes)]);

    await supervisor.reset("logout");

    expect(sdk.keys()).toEqual(["PB_CONNECT"]);
  });

  it("accepte un lot, en accuse les déclarations, et livre au bon handler", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    const received: unknown[] = [];
    supervisor.declare({
      key: "events",
      topic: "events/*",
      onEvent: (event) => received.push(event),
    });
    const submission = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    expect(supervisor.diagnostics()[0]!.state).toBe("acked");
    expect(supervisor.live).toBe(true);

    sdk.deliver("events/*", { action: "create", record: { id: "e1" } });
    expect(received).toEqual([{ action: "create", record: { id: "e1" } }]);
  });
});
