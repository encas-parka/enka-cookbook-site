/**
 * Faux `RealtimeService` du SDK PocketBase — partagé par les suites du
 * superviseur, de l'adaptateur et des collections.
 *
 * Il ne prouve pas le SDK (c'est le rôle des suites de conformité) : il laisse
 * piloter accepter, rejeter, différer un envoi, rejouer la map, vider le
 * transport, et tient la map topic → écouteurs pour compter les orphelins.
 */

import type {
  RealtimeSdkClient,
  RealtimeSdkOptions,
  RealtimeSdkRealtime,
  RealtimeUnsubscribe,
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
export function sdkKey(topic: string, options?: RealtimeSdkOptions): string {
  if (!options) return topic;
  const query: Record<string, string> = { ...(options.query ?? {}) };
  if (options.filter !== undefined) query.filter = options.filter;
  return (
    topic +
    "?options=" +
    encodeURIComponent(JSON.stringify({ query, headers: undefined }))
  );
}

export class FakeRealtime implements RealtimeSdkRealtime {
  isConnected = false;
  onDisconnect?: (activeSubscriptions: string[]) => void;
  lastSentSubscriptions: string[] = [];
  readonly subscriptions = new Map<string, Listener[]>();
  readonly subscribeCalls: { topic: string; options?: RealtimeSdkOptions }[] =
    [];
  readonly sends: PendingSend[] = [];

  #clientId = "";
  #nextClientId = 1;
  /**
   * Modèle opt-in du serveur `isSameAuth` : chaque `clientId` est lié à
   * l'auth courante au premier envoi ; un envoi ultérieur du même clientId
   * avec une autre auth est refusé `403`, sans déconnexion (fait mesuré).
   * Désactivé par défaut : les autres suites gardent un faux SDK neutre.
   */
  authBinding: { auth: string } | null = null;
  readonly #clientAuth = new Map<string, string>();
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
      // Fidélité au vrai SDK quand le modèle `isSameAuth` est actif :
      // `subscribe` sur une socket basse ouvre la connexion.
      if (this.authBinding) this.connect();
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

  /** Active (ou réinitialise) le modèle `isSameAuth` pour un test. */
  bindAuth(auth: string): void {
    this.authBinding = { auth };
    this.#clientAuth.clear();
  }

  async unsubscribeByPrefix(keyPrefix: string): Promise<void> {
    for (const key of this.keys()) {
      if (!`${key}?`.startsWith(keyPrefix)) continue;
      this.subscriptions.delete(key);
    }
  }

  /**
   * Retrait global (`unsubscribe()` sans topic) fidèle au SDK : vide la map,
   * puis `disconnect()` — la socket tombe et le `clientId` est effacé. C'est
   * le levier de `recycleSocket` (récupération `auth-mismatch`).
   */
  async unsubscribe(topic?: string): Promise<void> {
    if (topic) {
      for (const key of this.keys()) {
        if (key === topic || key.startsWith(`${topic}?`)) {
          this.subscriptions.delete(key);
        }
      }
    } else {
      this.subscriptions.clear();
    }
    this.lastSentSubscriptions = [];
    if (!this.hasListeners()) {
      this.isConnected = false;
      this.#clientId = "";
      this.onDisconnect?.([]);
    }
  }

  /** Écouteurs restants, toutes clés confondues (le SDK : `hasSubscriptionListeners`). */
  hasListeners(): boolean {
    return [...this.subscriptions.values()].some(
      (listeners) => listeners.length > 0,
    );
  }

  /** Identité courante de la socket (effacée par `disconnect`/`unsubscribe`). */
  get clientId(): string {
    return this.#clientId;
  }

  /**
   * Retrait exact par identité, comme le SDK : le topic matche ses variantes
   * `?options=`, mais seul l'écouteur désigné est retiré.
   */
  async unsubscribeByTopicAndListener(
    topic: string,
    listener: (...args: unknown[]) => unknown,
  ): Promise<void> {
    for (const key of this.keys()) {
      if (key !== topic && !key.startsWith(`${topic}?`)) continue;
      const listeners = this.subscriptions.get(key) ?? [];
      const index = listeners.indexOf(listener as Listener);
      if (index >= 0) listeners.splice(index, 1);
      if (listeners.length === 0) this.subscriptions.delete(key);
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
    const send = this.sends[0];
    if (this.authBinding && send) {
      const bound = this.#clientAuth.get(send.body.clientId);
      if (bound === undefined) {
        this.#clientAuth.set(send.body.clientId, this.authBinding.auth);
      } else if (bound !== this.authBinding.auth) {
        // Le serveur refuse l'envoi, pas la connexion (mesuré : un `4xx` de
        // submit sur connexion établie ne déconnecte rien).
        status = 403;
      }
    }
    if (!send) throw new Error("[faux SDK] aucun envoi en attente");
    this.sends.shift();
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

export function createFake(): { sdk: FakeRealtime; client: RealtimeSdkClient } {
  const sdk = new FakeRealtime();
  return { sdk, client: { realtime: sdk } };
}
