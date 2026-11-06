/**
 * db-sync — adaptateur du port de transport temps réel sur le SDK PocketBase.
 *
 * **Frontière** : tout ce que le noyau (`realtime-supervisor.ts`) ne doit pas
 * savoir vit ici — la construction des topics SDK (collection/record + suffixe
 * `?options=`), la correspondance réversible clé de déclaration → entrée du
 * SDK, la déconnexion débouncée, et l'usage des champs runtime du
 * `RealtimeService` (`lastSentSubscriptions`, `onDisconnect`). Le noyau ne
 * reçoit que quatre membres : `submit`, `withdraw`, `connected`, `onConnect`.
 *
 * `onDisconnect` a un propriétaire unique : l'adaptateur ne la prend qu'au
 * premier auditeur de `onStableDisconnect` et rend la valeur trouvée au
 * dernier. Aucun autre code ne pose ce hook — la déconnexion stable reste
 * observée pour la vie de l'onglet, pas seulement d'une session.
 *
 * Sémantique d'une issue de lot, telle que mesurée sur le SDK 0.28.1 :
 *  - un refus de protocole (`4xx`) rejette les promesses `subscribe()` du lot
 *    mais laisse leurs écouteurs dans la map SDK : ils sont retirés ici par la
 *    clé SDK exacte (topic + suffixe d'options, jamais `unsubscribe(topic)` nu,
 *    qui tue toutes les variantes du préfixe) avant qu'une tentative ultérieure
 *    puisse empiler un second écouteur. L'issue est `{status:"rejected", error}` ;
 *  - un échec de transport (connexion impossible, coupure en vol) n'a pas de
 *    `status` : le lot est nettoyé et la promesse est rejetée. Le noyau laisse
 *    alors ses déclarations `submitted` — « en attente n'est pas morte » ;
 *  - une déconnexion stable n'est JAMAIS une issue de lot : elle sort par
 *    `onStableDisconnect` (signal de statut) et par `connected`, après le
 *    debounce de `onDisconnect`.
 *
 * Un lot dont toutes les déclarations sont déjà enregistrées ne produit aucun
 * envoi (`hasUnsentSubscriptions()` faux, la promesse `subscribe()` résout sans
 * re-POST) : `topics` est alors vide. Un enregistrement n'existe que pour une
 * déclaration précédemment acceptée — un rejet la retire de la map — donc le
 * verdict `accepted` du lot ne fait que reconfirmer un fait déjà acquis, il
 * n'en fabrique pas un nouveau. Au retour d'une connexion, le SDK a déjà
 * re-soumis la map entière avant de tirer `PB_CONNECT` ; `onConnect` ne
 * déclenche donc qu'une réconciliation, pas un nouvel accusé par topic.
 *
 * Un wipe externe (`pb.realtime.unsubscribe()` sans topic) vide la map du SDK
 * sans prévenir l'adaptateur. `submit` lit donc les clés réellement
 * enregistrées (`subscriptions`, cast gardé comme `lastSentSubscriptions`) :
 * une entrée possédée dont la clé a disparu est ré-inscrite au lieu d'être
 * sautée, sinon le lot serait accusé à tort et aucune livraison n'arriverait.
 * Le signal `PB_CONNECT` subit le même sort : son handle est mort avec la map,
 * il est oublié sans être appelé et ré-inscrit au lot suivant — sans quoi
 * `onConnect` resterait muet pour la vie de l'onglet. Le retrait d'une
 * souscription refusée (pas de handle, écouteur conservé en map) se fait **par
 * identité d'écouteur** (`unsubscribeByTopicAndListener`), jamais par préfixe :
 * `unsubscribeByPrefix("events")` emporterait `events?options=…` voisin déjà
 * accepté.
 *
 * Le noyau ne promet pas la livraison : `onEvent` est invoqué ici, sur
 * l'écouteur réellement branché, et seulement tant que la déclaration vit.
 *
 * @module db-sync/realtime-transport
 */

import {
  declarationTargetIdentity,
  type RealtimeDeclaration,
  type RealtimeSubmissionOutcome,
  type RealtimeTransportPort,
} from "$lib/db-sync/realtime-supervisor";

/**
 * Doit rester supérieur au backoff interne du SDK (~2 s par cycle de
 * reconnexion) : `onDisconnect` tire à chaque cycle, un signal immédiat
 * clignoterait.
 */
const DISCONNECT_DEBOUNCE_MS = 3_000;

/** Topic littéral du SDK pour le signal de (re)connexion. */
const CONNECT_TOPIC = "PB_CONNECT";

export type RealtimeUnsubscribe = () => Promise<void>;

export interface RealtimeSdkOptions {
  readonly filter?: string;
  readonly query?: Readonly<Record<string, string>>;
}

/**
 * Surface minimale du `RealtimeService` dont l'adaptateur a besoin. Un faux
 * SDK de test s'y conforme ; le vrai `PocketBase` y est structurellement
 * assignable. `lastSentSubscriptions` n'y figure pas — `private` dans les
 * typings du SDK, il est lu par un accesseur runtime documenté plus bas.
 */
export interface RealtimeSdkRealtime {
  subscribe(
    topic: string,
    listener: (event: unknown) => void,
    options?: RealtimeSdkOptions,
  ): Promise<RealtimeUnsubscribe>;
  /**
   * Retrait par préfixe. Réservé au repli quand la map du SDK n'est pas
   * lisible : préférer le retrait par identité d'écouteur (`#discard`).
   */
  unsubscribeByPrefix(keyPrefix: string): Promise<void>;
  /**
   * Retrait exact d'un écouteur d'un topic. Le SDK le range dans sa map sous
   * une enveloppe interne ; l'adaptateur lit cette enveloppe et la retire par
   * identité (`#discard`), sans préfixe — un préfixe nu emporterait les
   * variantes `?options=` voisines du même topic.
   */
  unsubscribeByTopicAndListener?(
    topic: string,
    listener: (...args: unknown[]) => unknown,
  ): Promise<void>;
  /**
   * Retrait global (`unsubscribe()` sans topic) : vide la map du SDK puis
   * re-soumet une map vide, ce qui déclenche `disconnect()` — EventSource
   * fermé, `clientId` effacé. C'est le seul levier pour obtenir une identité
   * de socket neuve (récupération `auth-mismatch`).
   */
  unsubscribe(topic?: string): Promise<void>;
  readonly isConnected: boolean;
  onDisconnect?: ((activeSubscriptions: string[]) => void) | undefined;
}

export interface RealtimeSdkClient {
  readonly realtime: RealtimeSdkRealtime;
}

/**
 * Options réellement passées au SDK. `undefined` quand la déclaration n'a ni
 * filtre ni query : pas de suffixe d'options vide. La query est copiée parce
 * que le SDK normalise les options en y ajoutant `filter` — il muterait la
 * déclaration sinon.
 */
function sdkOptionsFor(
  declaration: RealtimeDeclaration,
): RealtimeSdkOptions | undefined {
  if (declaration.filter === undefined && declaration.query === undefined) {
    return undefined;
  }
  return {
    ...(declaration.filter !== undefined ? { filter: declaration.filter } : {}),
    ...(declaration.query !== undefined
      ? { query: { ...declaration.query } }
      : {}),
  };
}

/**
 * Topic SDK d'une déclaration — la clé de la map `subscriptions` du SDK,
 * suffixe d'options compris. Deux déclarations de même collection ne
 * collisionnent que si elles portent le même filtre ET les mêmes options : le
 * suffixe fait partie de la clé.
 *
 * L'encodage est celui du SDK (`?options=<encodeURIComponent(JSON.stringify(
 * {query, headers}))>`, les options inconnues comme `filter` étant rangées
 * dans `query`), reproduit ici pour que l'adaptateur puisse nommer et
 * comparer les entrées sans lire la map privée.
 */
export function sdkTopicFor(declaration: RealtimeDeclaration): string {
  const base = declaration.topic;
  const options = sdkOptionsFor(declaration);
  if (!options) return base;

  // Ordre des clés du SDK : la query fournie d'abord, `filter` ajouté ensuite.
  const query: Record<string, string> = { ...(options.query ?? {}) };
  if (options.filter !== undefined) query.filter = options.filter;

  const suffix =
    "options=" +
    encodeURIComponent(JSON.stringify({ query, headers: undefined }));
  return `${base}${base.includes("?") ? "&" : "?"}${suffix}`;
}

/**
 * Corps du dernier envoi. Champ `private` dans les typings du SDK mais écrit
 * AVANT chaque POST (mesuré) : il nomme le lot, il n'accuse rien.
 */
function readSentTopics(client: RealtimeSdkClient): readonly string[] {
  const value = (
    client.realtime as unknown as { lastSentSubscriptions?: unknown }
  ).lastSentSubscriptions;
  return Array.isArray(value)
    ? value.filter((topic): topic is string => typeof topic === "string")
    : [];
}

function sameTopics(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((topic, index) => topic === right[index])
  );
}

/**
 * Map `subscriptions` du `RealtimeService`, lue par cast gardé : `private` dans
 * les typings, présente dans le bundle sous la forme `clé SDK → écouteurs`
 * (`topic?options=…`, même encodage que `lastSentSubscriptions`). Elle sert à
 * détecter un wipe externe (une entrée possédée dont la clé a disparu) et à
 * retirer un écouteur par identité. `null` quand le client ne l'expose pas
 * (faux SDK minimal) : l'adaptateur retombe alors sur ses propres entrées.
 */
type SdkSubscriptionMap =
  Map<string, readonly unknown[]> | Record<string, unknown>;

function readSdkSubscriptionMap(
  client: RealtimeSdkClient,
): SdkSubscriptionMap | null {
  const subscriptions = (
    client.realtime as unknown as { subscriptions?: unknown }
  ).subscriptions;
  if (subscriptions instanceof Map) {
    return subscriptions as Map<string, readonly unknown[]>;
  }
  if (
    typeof subscriptions === "object" &&
    subscriptions !== null &&
    !Array.isArray(subscriptions)
  ) {
    return subscriptions as Record<string, unknown>;
  }
  return null;
}

/** Clés de la map SDK, ou `null` quand elle n'est pas lisible. */
function readSdkSubscriptionKeys(
  client: RealtimeSdkClient,
): Set<string> | null {
  const map = readSdkSubscriptionMap(client);
  if (map === null) return null;
  if (map instanceof Map) return new Set(map.keys());
  return new Set(Object.keys(map));
}

/** Écouteurs enregistrés pour une clé SDK exacte, ou `null` si illisible. */
function readSdkListeners(
  client: RealtimeSdkClient,
  sdkTopic: string,
): readonly unknown[] | null {
  const map = readSdkSubscriptionMap(client);
  if (map === null) return null;
  const value = map instanceof Map ? map.get(sdkTopic) : map[sdkTopic];
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return [...value];
  return value ? [value] : [];
}

/** Statut d'un refus de protocole ; `null` pour un échec de transport. */
function protocolStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }
  const status = (error as { status: unknown }).status;
  // Un `5xx` est une réponse du serveur : refus de protocole, pas une coupure
  // de transport (sinon les déclarations restent en vol et le badge ment).
  return typeof status === "number" && status >= 400 ? status : null;
}

interface TransportEntry {
  readonly key: string;
  /** Dernière déclaration connue : le handler suit une redéclaration. */
  declaration: RealtimeDeclaration;
  readonly target: string;
  /** Topic passé au SDK (sans suffixe d'options). */
  readonly rawTopic: string;
  /** Clé de la map SDK (suffixe d'options compris). */
  readonly sdkTopic: string;
  readonly listener: (event: unknown) => void;
  handle: RealtimeUnsubscribe | null;
  withdrawn: boolean;
}

/**
 * Adaptateur du port. Une instance par client PocketBase ; l'instance possède
 * ses entrées et son signal `PB_CONNECT`, aucun état de module.
 */
export class PocketBaseRealtimeTransport implements RealtimeTransportPort {
  readonly #client: RealtimeSdkClient;
  readonly #entries = new Map<string, TransportEntry>();
  readonly #connectListeners = new Set<() => void>();
  readonly #stableDisconnectListeners = new Set<() => void>();
  #signal: {
    readonly listener: (event: unknown) => void;
    handle: RealtimeUnsubscribe | null;
    disposed: boolean;
  } | null = null;
  /** Hook `onDisconnect` posé par l'adaptateur, s'il a un auditeur. */
  #disconnectHook: ((activeSubscriptions: string[]) => void) | null = null;
  /** Valeur trouvée sur la propriété à l'armement, restaurée au désarmement. */
  #previousDisconnect: ((activeSubscriptions: string[]) => void) | undefined =
    undefined;
  #disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #busy = false;

  constructor(client: RealtimeSdkClient) {
    this.#client = client;
  }

  get connected(): boolean {
    return this.#client.realtime.isConnected;
  }

  /**
   * Enregistre un écouteur de connexion et arme le signal `PB_CONNECT` si
   * besoin. Le SDK n'a pas d'`onConnect` : la connexion s'observe en
   * souscrivant ce topic, qu'il rejoue après avoir re-soumis la map.
   */
  onConnect(listener: () => void): () => void {
    this.#connectListeners.add(listener);
    this.#armSignal();
    return () => {
      this.#connectListeners.delete(listener);
      if (this.#connectListeners.size === 0) this.#disarmSignal();
    };
  }

  /**
   * Ré-arme le signal de connexion s'il a été retiré par `closeSignal()`
   * (fin de session) ou par un wipe externe. Idempotent : un signal déjà
   * enregistré n'est pas re-souscrit.
   */
  ensureConnectSignal(): void {
    this.#ensureSignalRegistration();
  }

  /**
   * Ferme la session de signal sans toucher aux écouteurs de connexion : le
   * `PB_CONNECT` est retiré de la map SDK. Quand plus aucune déclaration ne
   * vit, la map devient vide et le SDK ferme lui-même l'EventSource — c'est
   * l'autoclose, jamais un `unsubscribe()` global posé par l'appelant.
   */
  closeSignal(): void {
    this.#disarmSignal();
  }

  /**
   * Libère la socket pour un **nouveau `clientId`** — réservé à la
   * récupération `auth-mismatch`. Le serveur lie l'auth du client au
   * `clientId` au premier subscribe (`isSameAuth`) : rejouer sur la même
   * socket rejouerait le même `403`. `unsubscribe()` sans topic vide la map
   * du SDK ; `sendSubscriptions()` sans écouteur appelle alors `disconnect()`,
   * qui ferme l'EventSource et efface `clientId` (mesuré dans le bundle
   * 0.28.1, suite de conformité). Le signal `PB_CONNECT` est ré-armé dans la
   * foulée et la connexion suivante obtient une identité neuve.
   *
   * Effet de bord assumé : le wipe emporte aussi les souscriptions `locks`
   * d'une page d'édition ouverte (exemption page-scoped du périmètre) ; elles
   * se ré-arment au prochain geste d'édition. Aucun autre appelant ne doit
   * utiliser ce membre — `logout`/`identity` retirent les déclarations sans
   * forcer de reconnexion.
   */
  async recycleSocket(): Promise<void> {
    // Ne pas intercaler le wipe avec un lot en vol : le lot perdant est déjà
    // invalidé par la génération du superviseur, mais ses `subscribe` ne
    // doivent pas repeupler la map après le wipe.
    await this.#queue;
    this.#disarmSignal();
    await this.#client.realtime.unsubscribe();
    for (const entry of this.#entries.values()) {
      entry.withdrawn = true;
      entry.handle = null;
    }
    this.#entries.clear();
    this.#ensureSignalRegistration();
  }

  /**
   * Signal de déconnexion STABLE, hors port : l'app en fait un état de
   * statut. Une micro-coupure guérie avant l'échéance du debounce n'émet rien.
   *
   * La propriété SDK `onDisconnect` n'a qu'un propriétaire : l'adaptateur ne la
   * prend qu'ici, au premier auditeur, et la rend (la valeur trouvée) au
   * dernier.
   */
  onStableDisconnect(listener: () => void): () => void {
    this.#stableDisconnectListeners.add(listener);
    this.#armDisconnectHook();
    return () => {
      this.#stableDisconnectListeners.delete(listener);
      if (this.#stableDisconnectListeners.size === 0) {
        this.#disarmDisconnectHook();
      }
    };
  }

  /**
   * Soumet un lot. Les déclarations déjà enregistrées pour la même cible sont
   * seulement rafraîchies (handler) : le SDK ne re-POST pas et un second
   * `subscribe` empilerait un écouteur orphelin.
   */
  submit(
    declarations: readonly RealtimeDeclaration[],
  ): Promise<RealtimeSubmissionOutcome> {
    return this.#enqueue(() => this.#submit(declarations));
  }

  /** Retire les déclarations connues ; une clé inconnue est un no-op. */
  async withdraw(keys: readonly string[]): Promise<void> {
    const discarded: Promise<void>[] = [];
    for (const key of keys) {
      const entry = this.#entries.get(key);
      if (!entry) continue;
      discarded.push(this.#discard(entry));
    }
    await Promise.all(discarded);
  }

  async #submit(
    declarations: readonly RealtimeDeclaration[],
  ): Promise<RealtimeSubmissionOutcome> {
    // Un wipe global (`pb.realtime.unsubscribe()` d'une fin de session ou
    // d'un protocole externe) emporte `PB_CONNECT` avec la map : le handle de
    // signal est mort et `onConnect` ne tirerait plus jamais. Le ré-armer
    // avant le lot, sans appeler le handle mort.
    this.#ensureSignalRegistration();
    if (declarations.length === 0) {
      return { status: "accepted", topics: [] };
    }

    // Divergence : un wipe externe (`pb.realtime.unsubscribe()` sans topic) vide
    // la map SDK sans prévenir l'adaptateur. Une entrée possédée dont la clé a
    // disparu doit être ré-inscrite, sinon `submit` l'accuse à tort (`acked`,
    // `topics: []`) et plus aucune livraison n'arrive.
    const sdkKeys = readSdkSubscriptionKeys(this.#client);
    const fresh: TransportEntry[] = [];
    const settled: Promise<void>[] = [];
    for (const declaration of declarations) {
      const target = declarationTargetIdentity(declaration);
      const existing = this.#entries.get(declaration.key);
      if (existing) {
        const stillRegistered =
          sdkKeys === null || sdkKeys.has(existing.sdkTopic);
        if (existing.target === target && stillRegistered) {
          existing.declaration = declaration;
          continue;
        }
        if (existing.target === target) {
          // Cible inchangée mais l'écouteur a été emporté par un wipe : le
          // handle est mort, on oublie l'entrée sans l'appeler.
          this.#forget(existing);
        } else {
          await this.#discard(existing);
        }
      }
      const registration = this.#register(declaration, target);
      fresh.push(registration.entry);
      settled.push(registration.settled);
    }

    if (fresh.length === 0) {
      return { status: "accepted", topics: [] };
    }

    const before = readSentTopics(this.#client);
    try {
      await Promise.all(settled);
    } catch (error) {
      const topics = readSentTopics(this.#client);
      await Promise.all(fresh.map((entry) => this.#discard(entry)));
      if (protocolStatus(error) !== null) {
        return { status: "rejected", topics, error };
      }
      // Échec de transport : le lot est nettoyé et l'erreur remonte au noyau,
      // qui garde ses déclarations en vol.
      throw error;
    }

    // `lastSentSubscriptions` est le corps écrit au moment de l'envoi : le lot
    // qui a déclenché un POST est la map entière, pas les seules nouveautés.
    // Corps inchangé = aucune souscription nouvelle n'a été envoyée (deux clés
    // de déclaration portant exactement la même cible) : rien à nommer.
    const after = readSentTopics(this.#client);
    return {
      status: "accepted",
      topics: sameTopics(before, after) ? [] : after,
    };
  }

  #register(
    declaration: RealtimeDeclaration,
    target: string,
  ): { entry: TransportEntry; settled: Promise<void> } {
    const entry: TransportEntry = {
      key: declaration.key,
      declaration,
      target,
      rawTopic: declaration.topic,
      sdkTopic: sdkTopicFor(declaration),
      listener: (event: unknown) => {
        entry.declaration.onEvent?.(event);
      },
      handle: null,
      withdrawn: false,
    };
    const settled = this.#client.realtime
      .subscribe(entry.rawTopic, entry.listener, sdkOptionsFor(declaration))
      .then((handle) => {
        entry.handle = handle;
        // Retirée pendant son établissement : le handle tardif est refermé
        // ici, la map ayant déjà été nettoyée par identité d'écouteur.
        if (entry.withdrawn) {
          void handle().catch(() => {});
        }
      });
    this.#entries.set(entry.key, entry);
    return { entry, settled };
  }

  /** Oublie une entrée dont l'écouteur SDK a déjà disparu (wipe externe). */
  #forget(entry: TransportEntry): void {
    this.#entries.delete(entry.key);
    entry.withdrawn = true;
  }

  /**
   * Retire une entrée du transport, sans collatéral.
   *
   * Le retrait passe par le handle rendu par `subscribe` quand il existe. Pour
   * une souscription **rejetée** (le SDK ne rend pas de handle mais garde son
   * écouteur en map), il lit la map `subscriptions` du SDK et retire
   * l'écouteur **par identité** (`unsubscribeByTopicAndListener(rawTopic,
   * wrapper)`), comme le ferait le handle disparu. Le préfixe n'est jamais
   * utilisé quand la map est lisible : `unsubscribeByPrefix("events")`
   * emporterait `events?options=…` voisin déjà accepté — perte de livraison
   * silencieuse. Le préfixe ne sert que de repli sur un faux SDK sans map.
   */
  async #discard(entry: TransportEntry): Promise<void> {
    this.#entries.delete(entry.key);
    entry.withdrawn = true;
    try {
      if (entry.handle) {
        await entry.handle();
        return;
      }
      const listeners = readSdkListeners(this.#client, entry.sdkTopic);
      if (listeners !== null) {
        if (listeners.length === 0) return;
        const remove = this.#client.realtime.unsubscribeByTopicAndListener;
        if (remove) {
          for (const listener of listeners) {
            if (typeof listener === "function") {
              await remove.call(
                this.#client.realtime,
                entry.rawTopic,
                listener as (...args: unknown[]) => unknown,
              );
            }
          }
          return;
        }
      }
      // Repli : faux SDK sans map lisible. Clé SDK exacte (suffixe compris).
      await this.#client.realtime.unsubscribeByPrefix(entry.sdkTopic);
    } catch (error) {
      console.debug(
        `[realtime-transport] retrait de ${entry.key} échoué:`,
        error,
      );
    }
  }

  #armSignal(): void {
    if (this.#signal) return;
    const listener = (): void => {
      // Reconnecté avant l'échéance : micro-coupure guérie, jamais signalée.
      this.#clearDisconnectTimer();
      for (const callback of [...this.#connectListeners]) callback();
    };
    const signal = {
      listener,
      handle: null as RealtimeUnsubscribe | null,
      disposed: false,
    };
    this.#signal = signal;

    const onSubscribeError = (error: unknown): void => {
      // Le SDK garde l'écouteur d'un `subscribe` rejeté et ne rend pas de
      // handle : on le retire par identité pour qu'une ré-arme ultérieure ne
      // l'empile pas.
      if (this.#signal === signal) this.#signal = null;
      void this.#client.realtime
        .unsubscribeByPrefix(CONNECT_TOPIC)
        .catch(() => {});
      console.warn("[realtime-transport] abonnement PB_CONNECT échoué:", error);
    };

    try {
      this.#client.realtime
        .subscribe(CONNECT_TOPIC, listener)
        .then((handle) => {
          signal.handle = handle;
          if (signal.disposed) {
            void handle().catch(() => {});
            return;
          }
        })
        .catch(onSubscribeError);
    } catch (error) {
      // Un faux SDK (ou une implémentation qui jette avant de rendre une
      // promesse) ne doit pas casser l'ouverture de session.
      onSubscribeError(error);
    }
  }

  /**
   * Ré-arme le signal de connexion quand un wipe externe a vidé la map du SDK
   * sans prévenir l'adaptateur : `#signal` pointerait alors sur un handle mort
   * et `onConnect` resterait muet pour la vie de l'onglet. Le handle mort
   * n'est pas appelé (la map est déjà vide) ; le nouveau signal est ré-inscrit
   * sous le même topic. Un signal vivant n'est pas touché.
   */
  #ensureSignalRegistration(): void {
    if (this.#connectListeners.size === 0) return;
    if (this.#signal !== null) {
      const keys = readSdkSubscriptionKeys(this.#client);
      if (keys === null || keys.has(CONNECT_TOPIC)) return;
      this.#signal.disposed = true;
      this.#signal = null;
    }
    this.#armSignal();
  }

  #disarmSignal(): void {
    const signal = this.#signal;
    this.#signal = null;
    this.#clearDisconnectTimer();
    if (!signal) return;
    signal.disposed = true;
    if (signal.handle) {
      void signal.handle().catch(() => {});
    } else {
      void this.#client.realtime
        .unsubscribeByPrefix(CONNECT_TOPIC)
        .catch(() => {});
    }
  }

  /**
   * Prend possession de `onDisconnect` seulement quand un auditeur de
   * déconnexion stable existe. Mémorise la valeur précédente pour la rendre au
   * désarmement (si personne ne l'a reprise entre-temps).
   */
  #armDisconnectHook(): void {
    if (this.#disconnectHook !== null) return;
    const hook = (activeSubscriptions: string[]): void => {
      // Débranchement propre (plus aucun abonné) : pas une panne.
      if (activeSubscriptions.length === 0) return;
      this.#clearDisconnectTimer();
      this.#disconnectTimer = setTimeout(() => {
        this.#disconnectTimer = null;
        for (const callback of [...this.#stableDisconnectListeners]) callback();
      }, DISCONNECT_DEBOUNCE_MS);
    };
    this.#disconnectHook = hook;
    this.#previousDisconnect = this.#client.realtime.onDisconnect;
    this.#client.realtime.onDisconnect = hook;
  }

  /**
   * Rend la propriété. Ne restaure que si l'adaptateur la détient encore : un
   * tiers qui l'aurait reprise entre-temps n'est jamais écrasé.
   */
  #disarmDisconnectHook(): void {
    const hook = this.#disconnectHook;
    if (hook === null) return;
    this.#clearDisconnectTimer();
    if (this.#client.realtime.onDisconnect === hook) {
      this.#client.realtime.onDisconnect = this.#previousDisconnect;
    }
    this.#disconnectHook = null;
    this.#previousDisconnect = undefined;
  }

  #clearDisconnectTimer(): void {
    if (this.#disconnectTimer !== null) {
      clearTimeout(this.#disconnectTimer);
      this.#disconnectTimer = null;
    }
  }

  /**
   * Un seul lot en vol à la fois : `lastSentSubscriptions` reste attribuable.
   * Le premier lot part **synchroniquement** (l'enregistrement des écouteurs
   * SDK est un effet synchrone de `subscribe`) ; les suivants attendent la
   * fin du précédent.
   */
  #enqueue<T>(job: () => Promise<T>): Promise<T> {
    const wasBusy = this.#busy;
    this.#busy = true;
    let run: Promise<T>;
    try {
      run = wasBusy ? this.#queue.then(job, job) : job();
    } catch (error) {
      // Échec synchrone du lot : libère la file immédiatement.
      this.#busy = false;
      return Promise.reject<T>(error);
    }
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.#queue = tail;
    void tail.then(() => {
      if (this.#queue === tail) this.#busy = false;
    });
    return run;
  }
}

/** Fabrique injectable, sur le motif de `createDeletionsChannel`. */
export function createRealtimeTransport(
  client: RealtimeSdkClient,
): PocketBaseRealtimeTransport {
  return new PocketBaseRealtimeTransport(client);
}
