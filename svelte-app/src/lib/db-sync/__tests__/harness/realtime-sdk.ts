/**
 * Harnais partagé des suites « transport temps réel contre le SDK réel ».
 *
 * Aucun serveur : `EventSource` est remplacé par un double global et tout le
 * HTTP du client passe par `beforeSend`, qui injecte un faux `fetch` capturé
 * (le POST realtime n'accepte aucune option `fetch` par requête). Le client
 * doit être un `PocketBase` neuf (`new PocketBase(url, new BaseAuthStore())`) :
 * le singleton `pb` porte un `afterSend` câblé sur la présence.
 *
 * Voir `realtime-sdk-conformance.test.ts` pour les faits épinglés et
 * `realtime-transport-conformance.test.ts` pour leur lecture via l'adaptateur.
 */

import { expect, vi } from "vitest";
import PocketBase, { BaseAuthStore } from "pocketbase";

export interface FakeSseEvent {
  data?: string;
  lastEventId?: string;
}

export type FakeSseListener = (event: FakeSseEvent) => void;

/**
 * `EventSource` de test : `initConnect` l'instancie puis branche `onerror` et
 * un listener `PB_CONNECT` (qui porte le `clientId` dans `lastEventId`).
 */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  onerror: ((event: unknown) => void) | null = null;
  closed = false;

  readonly #listeners = new Map<string, FakeSseListener[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: FakeSseListener): void {
    const listeners = this.#listeners.get(type) ?? [];
    listeners.push(listener);
    this.#listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: FakeSseListener): void {
    const listeners = this.#listeners.get(type);
    if (!listeners) return;
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  }

  /** Nombre d'écouteurs du SDK encore branchés pour un topic. */
  listenerCount(type: string): number {
    return this.#listeners.get(type)?.length ?? 0;
  }

  emit(type: string, event: FakeSseEvent = {}): void {
    for (const listener of [...(this.#listeners.get(type) ?? [])]) {
      listener(event);
    }
  }

  /** Établissement SSE : le SDK lit `clientId` dans `lastEventId`. */
  emitConnect(clientId: string): void {
    this.emit("PB_CONNECT", { lastEventId: clientId });
  }

  /** Coupure réseau vue par le SDK (déclenche son backoff interne). */
  fail(): void {
    this.onerror?.({});
  }

  close(): void {
    this.closed = true;
  }
}

export interface RealtimeBody {
  clientId: string;
  subscriptions: string[];
}

export interface CapturedRequest {
  url: string;
  method: string;
  body: RealtimeBody;
}

function makeResponse(status: number, body?: unknown): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body ?? {}), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export interface Harness {
  readonly requests: CapturedRequest[];
  readonly fetchImpl: (
    url: string,
    options: Record<string, unknown>,
  ) => Promise<Response>;
  /** Résout toutes les réponses en attente (les envois du SDK sont sérialisés). */
  respond(status: number, body?: unknown): void;
  readonly pendingRequests: number;
}

export function createHarness(): Harness {
  const requests: CapturedRequest[] = [];
  let resolvers: Array<(response: Response) => void> = [];

  const fetchImpl = (
    url: string,
    options: Record<string, any>,
  ): Promise<Response> => {
    if (!url.endsWith("/api/realtime")) {
      throw new Error(
        `[harnais] requête inattendue (${options?.method ?? "?"} ${url}) — ` +
          "le faux transport ne couvre que POST /api/realtime",
      );
    }
    const body =
      typeof options.body === "string"
        ? JSON.parse(options.body)
        : options.body;
    requests.push({ url, method: options.method, body });
    return new Promise<Response>((resolve) => {
      resolvers.push(resolve);
    });
  };

  return {
    requests,
    fetchImpl,
    respond(status: number, body?: unknown): void {
      const pending = resolvers;
      resolvers = [];
      for (const resolve of pending) resolve(makeResponse(status, body));
    },
    get pendingRequests(): number {
      return resolvers.length;
    },
  };
}

export function createClient(harness: Harness): PocketBase {
  const pb = new PocketBase("http://realtime.test", new BaseAuthStore());
  pb.beforeSend = (url, options) => ({
    url,
    options: { ...options, fetch: harness.fetchImpl },
  });
  return pb;
}

/** `lastSentSubscriptions` est privé en TS mais présent dans le bundle. */
export function lastSentSubscriptions(pb: PocketBase): string[] {
  return (pb.realtime as unknown as { lastSentSubscriptions: string[] })
    .lastSentSubscriptions;
}

export const noop = (): void => {};

export async function waitForEventSources(
  count: number,
): Promise<FakeEventSource> {
  await vi.waitFor(
    () => {
      expect(FakeEventSource.instances).toHaveLength(count);
    },
    { interval: 1, timeout: 1_000 },
  );
  return FakeEventSource.instances[count - 1]!;
}

export async function waitForRequests(
  harness: Harness,
  count: number,
): Promise<void> {
  await vi.waitFor(
    () => {
      expect(harness.requests).toHaveLength(count);
    },
    { interval: 1, timeout: 1_000 },
  );
}

/** Premier établissement : construit la socket, émet PB_CONNECT, attend le POST. */
export async function establish(
  harness: Harness,
  clientId = "client-1",
): Promise<FakeEventSource> {
  const eventSource = await waitForEventSources(1);
  eventSource.emitConnect(clientId);
  await waitForRequests(harness, 1);
  return eventSource;
}

/** Installe les globals et les fake timers d'une suite SDK réelle. */
export function installSdkGlobals(): void {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  // Filet : si `beforeSend` n'injecte pas le faux transport, on échoue
  // bruyamment au lieu de toucher le réseau.
  vi.stubGlobal("fetch", () => {
    throw new Error(
      "[harnais] fetch global atteint — `beforeSend` n'a pas injecté le faux transport",
    );
  });
}

export function restoreSdkGlobals(): void {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
}
