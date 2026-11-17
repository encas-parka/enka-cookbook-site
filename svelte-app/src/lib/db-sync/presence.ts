/**
 * db-sync — présence dérivée : le statut de connectivité est une projection
 * d'observations datées, pas un verdict posé par la dernière passe de resync.
 *
 * Trois propriétés portent la décision :
 *  - **un propriétaire** : ce module possède l'évidence (réponses HTTP, SSE
 *    haut/bas, verdicts de passe, échecs de transport des lectures, sondes de
 *    santé, réseau local) et en dérive l'état affiché. `StatusBarStore` ne fait
 *    que le projeter ;
 *  - **deux réfutations** : `PB_CONNECT` prouve le serveur joignable **et** le
 *    transport haut (le serveur vient d'émettre sur le flux) ; une réponse 2xx
 *    prouve le serveur joignable. Une preuve positive lève la dégradation
 *    qu'elle contredit, sans attendre la passe suivante ;
 *  - **pas de dégradation sans observation ni de grâce périmée** : `403`/`404`
 *    et requêtes annulées ne changent rien ; au retour du réseau local,
 *    l'évidence d'avant-coupure est invalidée — l'ancien statut n'est pas
 *    réaffiché, on attend la première observation.
 *
 * Le module est un **réducteur pur** : aucun import, aucun timer, aucun accès
 * au client PocketBase. Le câblage effectif (écoute réseau, sonde de santé)
 * vit dans `presence-runtime.ts` ; celui-ci peut importer le client, jamais
 * l'inverse (test d'architecture `db-sync/__tests__/architecture.test.ts`).
 *
 * @module db-sync/presence
 */

/** État affichable dérivé. `null` = rien à dire (« connecté » est silencieux). */
export type PresenceStatus =
  "expired" | "offline" | "unreachable" | "realtime-down";

/** Verdict d'une passe réseau de l'orchestrateur (ADR 0008). */
export type PresencePassOutcome =
  "complete" | "refused" | "forbidden" | "incomplete";

/**
 * Observations acceptées. Chacune est datée au moment du `apply` : le module
 * ne devine jamais un horodatage.
 */
export type PresenceEvent =
  | { type: "http-response"; status: number }
  | { type: "sse-up" }
  | { type: "sse-down" }
  | { type: "pass"; outcome: PresencePassOutcome }
  | { type: "transport-failure" }
  | { type: "realtime"; live: boolean }
  | { type: "probe"; ok: boolean }
  | { type: "auth-expired" }
  | { type: "auth-ok" }
  | { type: "network"; online: boolean }
  | { type: "session-ended" };

/**
 * Évidence courante. `unknown` marque l'absence d'observation retenue (début
 * de session, retour réseau) — ce n'est ni une preuve de panne ni une preuve
 * de santé.
 */
export interface PresenceState {
  readonly auth: "ok" | "expired";
  readonly network: "online" | "offline";
  readonly server: "unknown" | "reachable" | "unreachable";
  readonly realtime: "unknown" | "up" | "down";
  /** Horodatage de la dernière observation retenue (ms), `null` si aucune. */
  readonly observedAt: number | null;
}

export const INITIAL_PRESENCE: PresenceState = {
  auth: "ok",
  network: "online",
  server: "unknown",
  realtime: "unknown",
  observedAt: null,
};

/** Patch d'observation — seuls les champs renseignés bougent. */
type PresencePatch = Partial<
  Pick<PresenceState, "auth" | "network" | "server" | "realtime">
>;

function samePresence(a: PresenceState, b: PresenceState): boolean {
  return (
    a.auth === b.auth &&
    a.network === b.network &&
    a.server === b.server &&
    a.realtime === b.realtime &&
    a.observedAt === b.observedAt
  );
}

/**
 * Applique un patch daté. Retourne **le même objet** quand rien ne change :
 * l'identité de l'état est le signal de notification (pas de re-rendu ni de
 * sonde relancée pour une observation neutre).
 */
function observe(
  state: PresenceState,
  patch: PresencePatch,
  at: number | null,
): PresenceState {
  const next: PresenceState = { ...state, ...patch, observedAt: at };
  return samePresence(state, next) ? state : next;
}

/**
 * Verdict de passe réseau : `complete` prouve le serveur joignable,
 * `incomplete` le dégrade, `refused` est un refus d'auth, `forbidden` (règle)
 * n'appuie ni la panne ni l'expiration.
 */
function reducePass(
  state: PresenceState,
  outcome: PresencePassOutcome,
  at: number,
): PresenceState {
  if (outcome === "complete")
    return observe(state, { server: "reachable" }, at);
  if (outcome === "incomplete")
    return observe(state, { server: "unreachable" }, at);
  if (outcome === "refused")
    return observe(state, { auth: "expired", server: "reachable" }, at);
  return state;
}

/**
 * Réducteur : `state × event × horodatage → state`. Aucune autre dépendance —
 * la table de transitions des tests est la spécification.
 */
export function reducePresence(
  state: PresenceState,
  event: PresenceEvent,
  at: number,
): PresenceState {
  switch (event.type) {
    case "http-response":
      // Seule une réponse 2xx est une preuve positive. `403`/`404`, `5xx` et
      // les réponses interrompues ne dégradent pas : la panne se constate par
      // les classements de phase, pas par une réponse quelconque du serveur.
      if (event.status >= 200 && event.status < 300) {
        return observe(state, { server: "reachable" }, at);
      }
      // Le serveur a répondu : un 401 prouve qu'il est joignable, mais refuse
      // la session (ADR 0007 — taxonomie d'erreur par opération).
      if (event.status === 401) {
        return observe(state, { auth: "expired", server: "reachable" }, at);
      }
      return state;
    case "sse-up":
      // `PB_CONNECT` : le serveur vient d'émettre sur le flux. Réfute les deux
      // dégradations d'un coup.
      return observe(state, { server: "reachable", realtime: "up" }, at);
    case "sse-down":
      return observe(state, { realtime: "down" }, at);
    case "pass":
      return reducePass(state, event.outcome, at);
    case "transport-failure":
      // Un fetch de page n'est pas une passe, mais une lecture qui n'a joint
      // personne prouve la même panne serveur. Double observation assumée :
      // l'état dérivé est idempotent, seule la datation bouge.
      return observe(state, { server: "unreachable" }, at);
    case "realtime":
      return observe(state, { realtime: event.live ? "up" : "down" }, at);
    case "probe":
      // Une sonde en échec conserve la dégradation : on ne sait rien de plus
      // qu'avant, et « ok » est déjà couvert par la réponse 2xx.
      return event.ok ? observe(state, { server: "reachable" }, at) : state;
    case "auth-expired":
      return observe(state, { auth: "expired" }, at);
    case "auth-ok":
      return state.auth === "ok" ? state : observe(state, { auth: "ok" }, at);
    case "network":
      // Transition du réseau local : l'évidence HTTP/SSE d'avant-coupure est
      // invalidée dans les deux sens. Au retour `online`, l'état est donc
      // silencieux jusqu'à la première observation (grâce silencieuse).
      return observe(
        state,
        {
          network: event.online ? "online" : "offline",
          server: "unknown",
          realtime: "unknown",
        },
        null,
      );
    case "session-ended":
      // Fin de session : plus d'identité ni de transport à décrire. Le réseau
      // local reste une observation vraie, indépendante de la session.
      return observe(
        state,
        { auth: "ok", server: "unknown", realtime: "unknown" },
        null,
      );
  }
}

/**
 * Priorité d'affichage : `expired > offline > unreachable > realtime-down`.
 * « Connecté » est silencieux — c'est pourquoi `null` n'est pas un statut.
 */
export function presenceStatus(state: PresenceState): PresenceStatus | null {
  if (state.auth === "expired") return "expired";
  if (state.network === "offline") return "offline";
  if (state.server === "unreachable") return "unreachable";
  if (state.realtime === "down") return "realtime-down";
  return null;
}

/**
 * Vrai quand la sonde de santé a un sens : une dégradation serveur observée,
 * hors ligne et hors session expirée. C'est exactement l'état dérivé
 * `unreachable`, donc la sonde ne tourne jamais pour `realtime-down` (la
 * reconnexion SSE appartient au SDK).
 */
export function needsServerProbe(state: PresenceState): boolean {
  return presenceStatus(state) === "unreachable";
}

/** Abonné notifié à chaque changement d'évidence. */
export type PresenceListener = (state: PresenceState) => void;

/**
 * Détenteur de l'évidence. L'horloge est injectable : les tests pilotent la
 * datation sans fake timers.
 */
export class PresenceTracker {
  #state: PresenceState = INITIAL_PRESENCE;
  #listeners = new Set<PresenceListener>();
  #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  get state(): PresenceState {
    return this.#state;
  }

  get status(): PresenceStatus | null {
    return presenceStatus(this.#state);
  }

  /** Voir `needsServerProbe`. */
  get needsProbe(): boolean {
    return needsServerProbe(this.#state);
  }

  subscribe(listener: PresenceListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Applique une observation ; retourne l'état courant (inchangé si neutre). */
  apply(event: PresenceEvent): PresenceState {
    const next = reducePresence(this.#state, event, this.#now());
    if (next === this.#state) return this.#state;
    this.#state = next;
    for (const listener of [...this.#listeners]) listener(next);
    return next;
  }

  /** Réponse HTTP reçue par le client (hook `afterSend`, 2xx/401 seulement). */
  recordHttpResponse(status: number): void {
    this.apply({ type: "http-response", status });
  }

  /** `PB_CONNECT` : serveur joignable et transport haut. */
  recordSseUp(): void {
    this.apply({ type: "sse-up" });
  }

  /** Perte stable du transport (debounce de l'adaptateur écoulé). */
  recordSseDown(): void {
    this.apply({ type: "sse-down" });
  }

  /** Verdict de direct de l'orchestrateur (vivacité du superviseur). */
  recordRealtime(live: boolean): void {
    this.apply({ type: "realtime", live });
  }

  /** Verdict d'une passe réseau. */
  recordPass(outcome: PresencePassOutcome): void {
    this.apply({ type: "pass", outcome });
  }

  /** Échec de transport d'une lecture (`runFetch` → `read-observations`). */
  recordTransportFailure(): void {
    this.apply({ type: "transport-failure" });
  }

  /** Résultat d'une sonde de santé. */
  recordProbe(ok: boolean): void {
    this.apply({ type: "probe", ok });
  }

  /** Refus d'authentification (`401`, `400` d'`authRefresh`). */
  recordAuthExpired(): void {
    this.apply({ type: "auth-expired" });
  }

  /** Session de nouveau valide : l'état d'expiration seul est effacé. */
  recordAuthOk(): void {
    this.apply({ type: "auth-ok" });
  }

  /** Transition du réseau local (événements `online`/`offline`). */
  recordNetwork(online: boolean): void {
    this.apply({ type: "network", online });
  }

  /** Teardown de session (`onStatus(null)` des signaux SSE). */
  recordSessionEnded(): void {
    this.apply({ type: "session-ended" });
  }

  /** Remise à zéro complète — réservée aux tests et au neuf d'un boot. */
  reset(): void {
    if (this.#state === INITIAL_PRESENCE) return;
    this.#state = INITIAL_PRESENCE;
    for (const listener of [...this.#listeners]) listener(this.#state);
  }
}

/** Singleton app — le seul propriétaire de l'état de connectivité. */
export const presence = new PresenceTracker();
