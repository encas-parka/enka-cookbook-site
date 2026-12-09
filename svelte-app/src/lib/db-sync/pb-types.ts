/**
 * pb-sync — Types for PocketBase synchronization
 *
 * Mirrors the contract of `aw-types.ts` but adapted for PocketBase's API.
 * The key difference: PocketBase uses `id`/`created`/`updated` instead of
 * `id`/`created`/`updated`. No normalization needed.
 *
 * The internal types (AwDoc, bridgeToMap, etc.) remain unchanged — pb-collection
 * converts between formats transparently.
 *
 * @module db-sync/pb-types
 */

// =============================================================================
// DOCUMENT CONSTRAINT — PbDoc is now the canonical shape
// =============================================================================

import type { PbDoc } from "./aw-types";
import type { PassOutcomeObserver } from "./pass-outcomes";

export type { PbDoc } from "./aw-types";

// =============================================================================
// QUERY OPTIONS
// =============================================================================

/**
 * Options for `initialFetch()`, `revalidate()` and `view()`.
 * Uses PocketBase filter syntax instead of Appwrite Query helpers.
 *
 * `T` parameterises `reconcileFilter` only — every other option is
 * collection-agnostic.
 */
export interface PbFetchOptions<T extends PbDoc = PbDoc> {
  /**
   * PocketBase filter. Two forms:
   * - Raw string: `'active = true'` (use only for static values)
   * - Parameterized tuple: `['field = {:var}', { var: value }]` (recommended)
   */
  filter?: string | [template: string, vars: Record<string, unknown>];
  /**
   * Filter applied ONLY when the delta cursor is absent (first sync, or the
   * post-reset session full fetch): bounds the otherwise-unbounded fetch
   * (ex. `dateEnd >= {:floor}` on events). Deliberately ignored on every
   * incremental fetch — a bound must never exclude *mutations* of records
   * outside the window, only their initial population.
   */
  epochFilter?: string | [template: string, vars: Record<string, unknown>];
  /**
   * Périmètre de la purge de réconciliation (ADR 0008) :
   * seules les rows qui satisfont ce prédicat sont éligibles à la purge. Un
   * fetch borné par `epochFilter` déclare ICI la même borne — les rows hors
   * fenêtre, absentes de la réponse par construction, survivent à la passe.
   * Absent = tout le périmètre du fetch (scope inclus).
   */
  reconcileFilter?: (row: T) => boolean;
  /**
   * Scopes the delta-sync cursor in `syncMeta` (key `${collection}:${scopeKey}`).
   * Required whenever `filter` scopes the fetch (ex. `eventId`) — without it,
   * switching scope silently misses records whose `updated` predates the
   * newest record of another scope.
   */
  scopeKey?: string;
  /** Fields to include in the response (projection) */
  fields?: string;
  /** Relations to expand (e.g. `'author,team'`) */
  expand?: string;
  /** Raw HTTP query params (escape hatch) */
  query?: Record<string, string>;
}

/**
 * Options for `subscribe()`.
 * Extends PbFetchOptions with realtime-specific options.
 *
 * `filter` is applied SERVER-side (ADR 0007 — filtrage serveur des
 * souscriptions event-scoped): the server delivers only records matching it,
 * evaluated against the subscription's frozen auth. An
 * event-scoped subscriber passes the SAME predicate as its fetch
 * (`['eventId = {:eventId}', { eventId }]`) — a client-side guard would still
 * receive every event's traffic. `scopeKey`, `epochFilter` and
 * `reconcileFilter` are fetch-only (cursor scope, initial-window bound,
 * reconciliation perimeter) and are ignored here.
 */
export interface PbSubscribeOptions extends PbFetchOptions {
  /** Watch a specific record instead of the whole collection */
  record?: string;
}

/**
 * Options for `list()` — paginated listing.
 */
export interface PbListOptions extends PbFetchOptions {
  /** Sort expression (e.g. `'-created'` for descending) */
  sort?: string;
  /** Page number (1-based) */
  page?: number;
  /** Items per page */
  perPage?: number;
}

/**
 * Options shared by the bulk write operations.
 */
export interface PbBulkOptions {
  /**
   * Sub-requests per batch chunk. Defaults to `PB_BATCH_MAX_REQUESTS`
   * (conservative client bound — PocketBase's default `batch.maxRequests`);
   * clamped to it — a larger value would exceed the deployment setting.
   */
  batchSize?: number;
}

// =============================================================================
// BATCH OPERATIONS
// =============================================================================

/**
 * One collection inside a multi-collection sync batch (`createSyncBatch`).
 * Operations are queued in call order; payloads are stripped of PocketBase
 * system fields and of the local `_rev` before they are sent.
 */
export interface PbSyncBatchCollection {
  create(
    data: Record<string, unknown> & { id?: string },
  ): PbSyncBatchCollection;
  /** Create-or-update decided server-side: update when the id exists. */
  upsert(
    data: Record<string, unknown> & { id?: string },
  ): PbSyncBatchCollection;
  update(id: string, data: Record<string, unknown>): PbSyncBatchCollection;
  delete(id: string): PbSyncBatchCollection;
}

/**
 * Result of a multi-collection batch: server records in operation order.
 * Delete legs answer no body and are omitted.
 */
export interface PbSyncBatchResult {
  records: PbDoc[];
}

/**
 * Batch builder spanning several PocketBase collections. One `send()` = one
 * `POST /api/batch` = one server transaction. Beyond
 * `PB_BATCH_MAX_REQUESTS` operations the send is refused, never chunked.
 */
export interface PbSyncBatch {
  collection(name: PbCollectionName): PbSyncBatchCollection;
  send(): Promise<PbSyncBatchResult>;
}

/** Options du lot multi-collections (`createSyncBatch`). */
export interface PbSyncBatchOptions {
  /**
   * Même seam d'issue que les collections, pour les confirmations du lot.
   * Obligatoire : un lot abandonné remonte `abandoned`, jamais une valeur
   * par défaut qui le ferait passer pour réussi.
   */
  onPassOutcome: PassOutcomeObserver;
}

// =============================================================================
// MERGE STRATEGIES
// =============================================================================

/**
 * Per-field merge function: (localValue, serverValue) => mergedValue.
 * Used for array fields that may be concurrently modified.
 * Same signature as aw-sync.
 */
export type MergeStrategy<T> = (local: T, remote: T) => T;

// =============================================================================
// SYNC COLLECTION OPTIONS
// =============================================================================

/**
 * Configuration for a PocketBase sync collection.
 * Mirrors `AwSyncOptions` with PocketBase-specific additions.
 */
export interface PbSyncOptions<T extends PbDoc> {
  /** Per-field merge strategies for concurrent array resolution */
  mergeStrategies?: {
    [K in keyof T]?: MergeStrategy<NonNullable<T[K]>>;
  };
  /** Called when realtime subscription becomes active / inactive */
  onSubscriptionChange?: (active: boolean) => void;
  /**
   * Observateur d'issue de passe. Chaque passe remonte UNE issue, `complete` /
   * `failed` / `abandoned` / `skipped`, et tout appelant la consomme : plus
   * d'observateur optionnel depuis la fin de la migration d'expansion. Aucune
   * valeur par défaut n'est inventée — un abandon n'est jamais un succès. Les
   * signatures des opérations restent inchangées ; les issues locales ne
   * deviennent jamais un verdict réseau, dont la traduction appartient à
   * l'orchestrateur.
   */
  onPassOutcome: PassOutcomeObserver;
  /**
   * Exige qu'un jeton d'identité ait été armé avant la création de la
   * collection. Une collection privée sans jeton armé est refusée : l'oubli ne
   * peut pas laisser un scope protégé sans barrière. Absent sur les scopes
   * publics, qui n'ont pas d'identité à barrer.
   */
  requiresIdentity?: boolean;
  /**
   * Session-cursor policy (ADR 0001): the cursor does not survive across
   * sessions. `initialFetch` ignores the persisted cursor and always runs
   * the full session fetch (mutations AND grant widenings caught);
   * `revalidate` stays a pure delta with a TTL fallback (`forceFull`
   * asserts a session start). `true` = shared default TTL
   * (`SESSION_FULL_SYNC_TTL_MS`); `{ ttlMs }` tunes it per collection.
   */
  sessionCursor?: true | { ttlMs?: number };
  /**
   * Filet de purge par diff (ADR 0006) : sur un fetch EXHAUSTIF par
   * construction (meta absent — session full ou premier fetch d'un scope),
   * purge les rows locales du périmètre absentes de la réponse. Jamais sur
   * un delta. `false` pour une collection qui gère ses propres purges
   * (miroir tombstone `deletions`). Défaut : true.
   */
  reconcile?: boolean;
  /**
   * Champ de scope de la purge : quand un fetch porte un `scopeKey`
   * (collections event-scoped), seules les rows locales dont ce champ égale
   * le scopeKey sont éligibles à la purge — jamais une row d'un autre event.
   */
  scopeField?: keyof T & string;
  /**
   * Prédicat d'exclusion de la purge : true = la row locale survit même
   * absente de la réponse (produits virtuels matérialisés localement, ids
   * sémantiques non encore servis).
   */
  reconcileExclude?: (row: T) => boolean;
}

/**
 * Options de `update()` d'une collection sync.
 */
export interface PbUpdateOptions {
  /**
   * Applique les stratégies de merge (défaut : true). Passer `false` sur une
   * écriture destructrice : une union par clé ne sait pas exprimer un retrait
   * d'entrée, elle referait apparaître l'entrée encore présente côté serveur.
   */
  merge?: boolean;
}

// =============================================================================
// SUBSCRIPTION REF
// =============================================================================

/**
 * Opaque handle returned by `subscribe()`.
 *
 * `established` est un indice de setup, pas une vérité continue : il résout
 * `true` quand un lot contenant la déclaration est accepté, `false` quand
 * elle est refusée par le protocole **ou** quand l'envoi échoue (transport),
 * et `false` si elle est désactivée avant son issue. La déclaration reste
 * enregistrée pour un rejeu ; le cycle de vie vivant se lit sur la collection
 * (`isLive()`).
 */
export interface PbSubscriptionRef {
  readonly id: string;
  readonly collection: string;
  /** Topic SDK demandé (`"*"` ou id de record). */
  readonly topic: string;
  /** Filtre serveur résolu de cette inscription (`undefined` = topic entier). */
  readonly filter?: string;
  readonly established: Promise<boolean>;
}

// =============================================================================
// COLLECTION NAME TYPE
// =============================================================================

/**
 * Valid PocketBase collection names.
 * Must match the collections defined in `pocketbase/pb_migrations/`.
 */
export type PbCollectionName =
  | "teams"
  | "events"
  | "products"
  | "purchases"
  | "recipes"
  | "event_materiel"
  | "event_todos"
  | "materiel"
  | "materiel_loan"
  | "teamdocs"
  | "locks"
  | "notifications"
  | "share_links"
  | "ingredients"
  | "categories"
  | "deletions";
