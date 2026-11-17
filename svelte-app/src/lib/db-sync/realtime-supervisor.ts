/**
 * db-sync — noyau du superviseur temps réel : un propriétaire unique des
 * déclarations de session et des envois au transport.
 *
 * Le module ne connaît ni PocketBase, ni Svelte, ni Dexie : il ne voit qu'un
 * **port étroit** injecté (`submit`, `withdraw`, `connected`, `onConnect`) et
 * des `topic` opaques. Aucun état au niveau module, aucun singleton — le
 * câblage crée l'instance. Ces deux contraintes le rendent extractible tel
 * quel, et vérifiables par le test d'architecture (`__tests__/
 * architecture.test.ts`).
 *
 * Sémantique des issues d'un lot — la distinction est portée par le port :
 *  - `submit` **résout** `{status:"rejected"}` : le protocole a refusé le lot
 *    (par exemple un `403` d'identité). Les déclarations du lot passent
 *    `unacked`, prêtes pour un rejeu explicite (`reset("auth-mismatch")`) ;
 *  - `submit` **rejette** : le transport n'a pas abouti. Les déclarations du
 *    lot restent `submitted` — « en attente n'est pas morte »
 *    (ADR 0011 — superviseur unique) — et `lastError` garde la cause pour le
 *    diagnostic. Un `reconcile()` ultérieur réessaiera.
 *
 * `live` est un verdict de **soumission**, pas une promesse de livraison : un
 * lot accusé prouve que le transport a accepté l'ensemble, pas qu'un filtre
 * serveur laissera passer chaque événement. Les handlers (`onEvent`) sont
 * portés par les déclarations mais le noyau ne les invoque jamais — la
 * livraison reste la propriété de l'adaptateur.
 *
 * @module db-sync/realtime-supervisor
 */

/** Raisons connues d'un `reset`. Toute autre valeur échoue explicitement. */
export type RealtimeResetReason = "logout" | "identity" | "auth-mismatch";

/**
 * Cycle d'une déclaration : posée (`declared`), partie dans un lot
 * (`submitted`), puis accusée (`acked`) ou refusée par le protocole
 * (`unacked`). `submitted` n'est pas `unacked` : une coupure de transport
 * laisse la déclaration en vol.
 */
export type RealtimeDeclarationState =
  "declared" | "submitted" | "acked" | "unacked";

/**
 * Une déclaration de session. `topic`, `filter` et `query` sont opaques pour
 * le noyau : la construction du topic de transport (suffixe d'options compris)
 * appartient à l'adaptateur. `query` n'est porté que pour que la cible d'une
 * déclaration se distingue d'une autre qui ne diffère que par ses options ;
 * le noyau ne lui donne aucun sens au-delà de cette identité.
 */
export interface RealtimeDeclaration {
  readonly key: string;
  readonly topic: string;
  readonly filter?: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly onEvent?: (event: unknown) => void;
}

export interface RealtimeAcceptedOutcome {
  readonly status: "accepted";
  readonly topics: readonly string[];
}

export interface RealtimeRejectedOutcome {
  readonly status: "rejected";
  readonly topics: readonly string[];
  readonly error?: unknown;
}

/** Issue d'un lot : un refus est une réponse, pas une exception. */
export type RealtimeSubmissionOutcome =
  RealtimeAcceptedOutcome | RealtimeRejectedOutcome;

/**
 * Port de transport — quatre membres plus une capacité optionnelle.
 *
 * `onConnect` est l'unique signal de cycle de vie : la reconnexion déclenche
 * une réconciliation. La déconnexion n'y figure pas — l'adaptateur lit la
 * propriété du SDK et débounce lui-même.
 *
 * `recycle` est réservé à `reset("auth-mismatch")` : le serveur lie l'auth au
 * `clientId`, donc rejouer sur la même socket reçoit le même `403`. Un
 * transport capable de libérer la socket l'expose ; ceux qui ne le peuvent pas
 * l'omettent (le noyau rejoue alors sur la socket courante).
 */
export interface RealtimeTransportPort {
  submit(
    declarations: readonly RealtimeDeclaration[],
  ): Promise<RealtimeSubmissionOutcome>;
  withdraw(keys: readonly string[]): Promise<void>;
  readonly connected: boolean;
  onConnect(listener: () => void): () => void;
  recycle?(): Promise<void>;
}

/** Vue d'une déclaration, dérivée de l'état — aucune instrumentation parallèle. */
export interface RealtimeDeclarationDiagnostic {
  readonly key: string;
  readonly topic: string;
  readonly filter: string | undefined;
  readonly query: Readonly<Record<string, string>> | undefined;
  readonly state: RealtimeDeclarationState;
  readonly lastError: unknown;
  readonly lastSubmitAt: number | null;
}

interface DeclarationEntry {
  declaration: RealtimeDeclaration;
  state: RealtimeDeclarationState;
  lastError: unknown;
  lastSubmitAt: number | null;
}

/**
 * Identité stable d'un objet d'options : l'ordre des clés ne crée pas une
 * seconde cible. Purement structurel — aucune connaissance de PocketBase.
 * Exportée : `pb-collection` et l'adaptateur DOIVENT utiliser la même règle
 * que `sameTarget` (une divergence null/absent ou d'ordre casserait
 * silencieusement la comparaison de cibles).
 */
export function queryIdentity(
  query?: Readonly<Record<string, string>>,
): string {
  if (!query) return "";
  return JSON.stringify(
    Object.keys(query)
      .sort()
      .map((key) => [key, query[key]]),
  );
}

/**
 * Identité complète d'une cible de déclaration : topic + filtre + options.
 * La clé de déclaration n'en fait pas partie.
 */
export function declarationTargetIdentity(
  declaration: RealtimeDeclaration,
): string {
  return JSON.stringify([
    declaration.topic,
    declaration.filter ?? null,
    declaration.query === undefined ? null : queryIdentity(declaration.query),
  ]);
}

/** Une cible = topic + filtre + options ; la clé n'en fait pas partie. */
function sameTarget(
  left: RealtimeDeclaration,
  right: RealtimeDeclaration,
): boolean {
  return declarationTargetIdentity(left) === declarationTargetIdentity(right);
}

/**
 * Le noyau. Une instance par session, créée par le câblage.
 *
 * Coalescence : deux `reconcile()` concurrents partagent la même opération.
 * Seul un `declare()` ajouté ou retargetté pendant le vol marque le second lot,
 * exécuté à la fin du premier dans la même opération.
 */
export class RealtimeSupervisor {
  readonly #port: RealtimeTransportPort;
  readonly #declarations = new Map<string, DeclarationEntry>();
  #inFlight: Promise<void> | null = null;
  #dirty = false;
  #generation = 0;

  constructor(port: RealtimeTransportPort) {
    this.#port = port;
    port.onConnect(() => {
      // `reconcile` ne rejette jamais : un échec de transport est une issue
      // de lot, pas une promesse flottante.
      void this.reconcile();
    });
  }

  /**
   * Déclare une cible. Redéclarer la même cible remplace l'objet (handler
   * compris) sans changer l'état ; changer la cible repasse la déclaration en
   * `declared` et exige un lot. Une déclaration posée pendant un vol marque le
   * second lot.
   */
  declare(declaration: RealtimeDeclaration): void {
    if (!declaration || !declaration.key || !declaration.topic) {
      throw new Error("Une déclaration exige une clé et un topic");
    }
    const existing = this.#declarations.get(declaration.key);
    if (!existing) {
      this.#declarations.set(declaration.key, {
        declaration,
        state: "declared",
        lastError: null,
        lastSubmitAt: null,
      });
      if (this.#inFlight !== null) this.#dirty = true;
      return;
    }
    const same = sameTarget(existing.declaration, declaration);
    existing.declaration = declaration;
    if (same) return;
    existing.state = "declared";
    existing.lastError = null;
    if (this.#inFlight !== null) this.#dirty = true;
  }

  /**
   * Réconcilie l'ensemble : un lot, puis un second seulement si une
   * déclaration est arrivée ou a changé de cible pendant le vol.
   */
  reconcile(): Promise<void> {
    if (this.#inFlight !== null) return this.#inFlight;
    return (this.#inFlight = this.#drain());
  }

  /**
   * `logout`/`identity` vident l'ensemble et retirent les déclarations du
   * port ; `auth-mismatch` conserve l'ensemble, le repasse en `declared`,
   * retire les clés du port puis rejoue. Une génération incrémentée jette le
   * lot éventuellement en vol.
   */
  async reset(reason: RealtimeResetReason): Promise<void> {
    if (
      reason !== "logout" &&
      reason !== "identity" &&
      reason !== "auth-mismatch"
    ) {
      throw new Error(`reset: raison inconnue « ${reason} »`);
    }
    this.#generation += 1;
    const keys = [...this.#declarations.keys()];

    if (reason === "logout" || reason === "identity") {
      this.#declarations.clear();
      if (keys.length > 0) await this.#port.withdraw(keys);
      return;
    }

    for (const entry of this.#declarations.values()) {
      entry.state = "declared";
      entry.lastError = null;
    }
    if (keys.length > 0) await this.#port.withdraw(keys);
    // Le serveur lie l'auth au `clientId` : rejouer sur la même socket
    // rejouerait le même `403`. Le transport libère la socket (nouveau
    // `clientId`) avant le rejeu ; sans cette capacité, on rejoue tel quel.
    await this.#port.recycle?.();
    // Le lot en vol a été invalidé par la génération : marquer le rejeu
    // garantit qu'il a lieu à sa terminaison, dans la même opération.
    if (this.#inFlight !== null) this.#dirty = true;
    await this.reconcile();
  }

  /** Vrai si la clé est déclarée (état, pas vivacité). */
  has(key: string): boolean {
    return this.#declarations.has(key);
  }

  /**
   * Retire une déclaration et la retire du transport sans toucher au reste.
   * Laisse le lot en vol se terminer avant le retrait : une inscription
   * tardive de ce lot ré-inscrirait la cible sans déclaration propriétaire.
   */
  async undeclare(key: string): Promise<void> {
    if (!this.#declarations.delete(key)) return;
    const inFlight = this.#inFlight;
    if (inFlight) await inFlight;
    await this.#port.withdraw([key]);
  }

  /** État courant, dérivé des déclarations seules. */
  diagnostics(): RealtimeDeclarationDiagnostic[] {
    return [...this.#declarations.values()].map((entry) => ({
      key: entry.declaration.key,
      topic: entry.declaration.topic,
      filter: entry.declaration.filter,
      query: entry.declaration.query,
      state: entry.state,
      lastError: entry.lastError,
      lastSubmitAt: entry.lastSubmitAt,
    }));
  }

  /**
   * Vrai quand le transport est haut et que chaque déclaration est accusée,
   * en vol (`submitted`) ou **posée pendant un lot en vol** (`declared` avec
   * une réconciliation en cours : elle partira au lot suivant). Une
   * déclaration `declared` au repos n'a pas encore été soumise : elle n'est
   * pas vivante. Un ensemble vide est vivant dès que la socket est haute.
   */
  get live(): boolean {
    if (!this.#port.connected) return false;
    if (this.#declarations.size === 0) return true;
    for (const entry of this.#declarations.values()) {
      if (!this.#countsAsLive(entry)) return false;
    }
    return true;
  }

  /**
   * Même règle de vivacité, restreinte à un sous-ensemble de clés : la règle
   * vit ici, pas chez chaque appelant. Une clé absente (déclaration déjà
   * retirée) rend le sous-ensemble non vivant ; un ensemble vide suit la
   * règle globale (socket haute).
   */
  liveFor(keys: readonly string[]): boolean {
    if (!this.#port.connected) return false;
    if (keys.length === 0) return true;
    for (const key of keys) {
      const entry = this.#declarations.get(key);
      if (!entry) return false;
      if (!this.#countsAsLive(entry)) return false;
    }
    return true;
  }

  /**
   * `declared` compte tant qu'un lot est en vol : la déclaration est dans la
   * file du second lot (`#dirty`), pas morte. Elle reste non vivante au repos
   * (déclarée sans réconciliation demandée).
   */
  #countsAsLive(entry: DeclarationEntry): boolean {
    if (entry.state === "acked" || entry.state === "submitted") return true;
    return entry.state === "declared" && this.#inFlight !== null;
  }

  async #drain(): Promise<void> {
    try {
      do {
        this.#dirty = false;
        await this.#runReconcile();
      } while (this.#dirty);
    } finally {
      // Libéré avant la résolution : un appelant qui reprend la main voit un
      // superviseur au repos et peut relancer un lot sans espérer.
      this.#inFlight = null;
    }
  }

  async #runReconcile(): Promise<void> {
    const generation = this.#generation;
    const batch = [...this.#declarations.values()].map((entry) => ({
      entry,
      declaration: entry.declaration,
    }));
    if (batch.length === 0) return;

    for (const { entry } of batch) entry.state = "submitted";
    const submitted = batch.map(({ declaration }) => declaration);

    let outcome: RealtimeSubmissionOutcome;
    try {
      outcome = await this.#port.submit(submitted);
    } catch (error) {
      // Échec de transport : les déclarations restent en vol. L'erreur est
      // conservée pour le diagnostic mais ne condamne pas le lot.
      if (generation !== this.#generation) return;
      const at = Date.now();
      for (const { entry, declaration } of batch) {
        if (!sameTarget(entry.declaration, declaration)) continue;
        entry.lastError = error;
        entry.lastSubmitAt = at;
      }
      return;
    }

    // Un reset survenu pendant le vol a déjà invalidé ce lot : ni accusé ni
    // refus, l'état courant appartient au reset.
    if (generation !== this.#generation) return;

    const at = Date.now();
    for (const { entry, declaration } of batch) {
      // Cible changée pendant le vol : ce lot a soumis l'ancienne ; la
      // déclaration courante sera couverte par le second lot.
      if (!sameTarget(entry.declaration, declaration)) continue;
      entry.lastSubmitAt = at;
      if (outcome.status === "accepted") {
        entry.state = "acked";
        entry.lastError = null;
      } else {
        entry.state = "unacked";
        entry.lastError = outcome.error ?? null;
      }
    }
  }
}
