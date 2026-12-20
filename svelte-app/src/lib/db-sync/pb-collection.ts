/**
 * pb-sync — Sync Collection
 *
 * Provides `createSyncCollection()`, the core bridge between PocketBase and Dexie (IndexedDB).
 *
 * This is the PocketBase equivalent of `aw-collection.ts`, with the **same external contract**
 * so that stores can switch with minimal changes (only query options differ).
 *
 * Key design decisions vs aw-collection:
 * - **Normalization**: PocketBase records (`id`/`created`/`updated`) are converted to
 *   Appwrite format (`id`/`created`/`updated`) — no normalization needed.
 *   This means the entire rest of the codebase (types, bridge, stores, components) is untouched.
 * - **Delta sync**: Uses `updated >= {:since}` filter on the `updated` field (auto-managed by PB).
 *   The cursor is persisted per scope in the `syncMeta` table (key
 *   `${collection}:${scopeKey}` — see `scopeKey` in `PbFetchOptions`) and
 *   written atomically with the upserts in a single Dexie transaction:
 *   a failed upsert never advances the cursor.
 * - **Fetch queue**: one FIFO per collection + scope, covering `initialFetch`,
 *   `revalidate` and `resetCursor`. A full fetch never joins an in-flight
 *   delta (each call does its work, in order), and a cursor reset runs after
 *   the pass it was queued behind (ADR 0008 — file sérialisée).
 * - **Identity barrier**: a single opaque mandate is captured before every
 *   network call and re-checked at the last point before every write of the
 *   declared perimeter — fetch, realtime delivery, tombstones, confirmations
 *   and the intent mirror. `clearLocal()` arms a fresh mandate synchronously,
 *   so a pass started before an identity purge writes nothing — row, cursor,
 *   reconciliation purge or confirmation (ADR 0008 — garde au point d'écriture).
 * - **Cache never regresses**: an incoming record strictly older than the
 *   local copy is skipped (equality is written — the `>=` boundary replay
 *   stays intact), an id present in the local `deletions` mirror is never
 *   re-inserted, and the delta cursor is monotone (ADR 0008 — règles d'écriture
 *   du fetch). A reconciliation purge only touches rows the caller's
 *   `reconcileFilter` authorises (ADR 0008 — périmètre de purge).
 * - **Realtime**: PocketBase SSE replaces Appwrite WebSocket. Each collection
 *   owns its subscription registry (`subscribe` / `unsubscribeAll`) and
 *   exposes the two states of ADR 0007: a subscription is *registered* while
 *   it lives in the map, *live* while the socket is up — an in-flight initial
 *   submit is pending, not dead. A rejected subscription removes itself and is
 *   exposed through `lastError()` instead of leaking an unhandled rejection.
 * - **Pagination**: Uses `getFullList()` for initial sync (auto-paginates internally).
 * - **Batch**: Uses PocketBase native `pb.createBatch()` for bulk operations,
 *   including the native upsert (update when the body carries an existing id,
 *   create otherwise). `createSyncBatch()` spans several collections in ONE
 *   batch — hence one server transaction — with optimistic writes and
 *   rollback per collection; it refuses more sub-requests than
 *   `PB_BATCH_MAX_REQUESTS` instead of silently chunking them.
 *
 * Architecture:
 * ```
 * PocketBase (REST + SSE Realtime)
 *   ↕ delta sync + optimistic writes
 * Dexie (IndexedDB) — records use id as PK
 *   ↕ liveQuery
 * SvelteMap / Components — reads id, updated (unchanged)
 * ```
 *
 * @module db-sync/pb-collection
 */

import type { Table, UpdateSpec } from "dexie";
import type PocketBase from "pocketbase";
import type { RecordModel, SubBatchService } from "pocketbase";
import { SESSION_FULL_SYNC_TTL_MS } from "../constants/sync";
import { db, type SyncMetaRow } from "./aw-db";
import { AuthRefusalError, isAuthRefusal } from "./auth-refusal";
import {
  armIdentityBarrier,
  captureIdentityMandate,
  isIdentityBarrierArmed,
  isMandateCurrent,
  type IdentityMandate,
} from "./identity-barrier";
import type { PassOutcomeObserver } from "./pass-outcomes";
import { emitReadObservation, isTransportFailure } from "./read-observations";
import { SessionProofFailureError, verifySessionProof } from "./session-proof";
import {
  isForbiddenRealtimeError,
  RealtimeAuthMismatchError,
} from "./realtime-auth-mismatch";
import { declareSyncedCollection } from "./registry";
import { getSessionRealtime, peekSessionRealtime } from "./session-realtime";
import { queryIdentity, type RealtimeDeclaration } from "./realtime-supervisor";
import type {
  PbFetchOptions,
  PbSubscribeOptions,
  PbListOptions,
  PbBulkOptions,
  PbSyncOptions,
  PbUpdateOptions,
  PbSubscriptionRef,
  PbCollectionName,
  PbSyncBatch,
  PbSyncBatchCollection,
  PbSyncBatchOptions,
} from "./pb-types";
import type { PbDoc } from "./aw-types";

// =============================================================================
// SYSTEM FIELD HELPERS
// =============================================================================

/**
 * Champs système PocketBase + révision locale : jamais envoyés à l'API.
 * `_rev` n'existe que dans Dexie (ponts réactifs et empreintes,
 * ADR 0009 — révision locale _rev) ;
 * un champ inconnu côté PocketBase ferait rejeter la charge en 400.
 */
const SYSTEM_FIELDS = new Set(["id", "created", "updated", "_rev"]);
const SYSTEM_FIELDS_KEEP_ID = new Set(["created", "updated", "_rev"]);

function stripSystemFields<T extends Record<string, unknown>>(
  data: Partial<T>,
  keepId = false,
): Record<string, unknown> {
  const strip = keepId ? SYSTEM_FIELDS_KEEP_ID : SYSTEM_FIELDS;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!strip.has(key) && value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Deep plain copy of a value tree — dereferences Svelte 5 `$state` proxies
 * (and any other Proxy) by copying own enumerable properties.
 *
 * IndexedDB storage (`table.put`/`table.update`) uses structured clone, which
 * cannot clone proxies: a reactive payload written optimistically throws
 * `DataCloneError: Proxy object could not be cloned`. Callers pass reactive
 * state (e.g. EventEditPage's shadow draft) — normalizing here, at the
 * pb-sync write boundary, protects every write path at once.
 */
function toPlain<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map(toPlain) as unknown as T;
  }
  const result: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "function") continue;
    result[key] = toPlain(v);
  }
  return result as unknown as T;
}

/**
 * Lexical max of the `updated` field across records — PB datetime strings
 * (`YYYY-MM-DD HH:mm:ss.SSSZ`) sort lexically, the same contract as the
 * delta filter. Returns '' when no record carries a usable value, in which
 * case the cursor keeps its previous position (never skips unfetched data).
 */
function maxUpdated(records: PbDoc[]): string {
  let max = "";
  for (const record of records) {
    const u = record.updated || "";
    if (u > max) max = u;
  }
  return max;
}

/**
 * Format a Date in PocketBase's canonical datetime format
 * (`YYYY-MM-DD HH:mm:ss.SSSZ` — space separator, UTC): the shared lexical
 * contract of delta cursors and datetime filters.
 */
export function pbDate(date: Date = new Date()): string {
  return date.toISOString().replace("T", " ");
}

/**
 * Marge retirée à l'horloge client avant de plafonner le curseur — absorbe
 * une petite avance de l'horloge client sans re-fetch superflu.
 */
const CURSOR_CLOCK_MARGIN_MS = 5 * 60 * 1000;

/**
 * Horloge client au format PB (`YYYY-MM-DD HH:mm:ss.SSSZ`, UTC) — le même
 * gabarit lexical que `maxUpdated` et le filtre delta. NB : `toISOString()`
 * produit un séparateur `T`, qui trierait lexiquement AU-DESSUS de tout
 * timestamp PB du même jour (espace < T) et rendrait le plafond inopérant
 * pour les dérives intra-journal — d'où `pbDate()`.
 */
function clientClockCap(now: number = Date.now()): string {
  return pbDate(new Date(now - CURSOR_CLOCK_MARGIN_MS));
}

/**
 * Garde « anti-curseur empoisonné » : plafonne le curseur delta à l'horloge
 * client (moins marge). Un `updated` futur (dérive d'horloge serveur) ne
 * doit jamais hisser le curseur au-dessus du présent — une fois l'horloge
 * corrigée, tout record écrit après correction passerait sous le curseur :
 * trou permanent. `min()` ne peut qu'abaisser le curseur — au pire (horloge
 * client fausse) le delta re-fetch des records connus (upserts idempotents),
 * il ne saute jamais de données.
 */
function capToClientClock(cursor: string): string {
  if (!cursor) return cursor;
  const cap = clientClockCap();
  return cursor > cap ? cap : cursor;
}

/**
 * Ids tombstonés d'une collection, lus dans le miroir local `deletions`
 * (ADR 0006). À lire DANS la transaction d'écriture : Dexie sérialise, donc
 * une tombstone écrite après le début de la transaction est appliquée par
 * son drain après le commit, jamais perdue entre les deux
 * (ADR 0008 — précédence de la tombstone).
 */
async function readTombstonedIds(collectionName: string): Promise<Set<string>> {
  const rows = await db.deletions
    .where("targetCollection")
    .equals(collectionName)
    .toArray();
  return new Set(rows.map((row) => row.targetId));
}

/**
 * Vrai si `targetId` figure dans les tombstones locales de la collection.
 * Sert au handler temps réel, qui n'ouvre pas de transaction englobante.
 */
async function isTombstoned(
  collectionName: string,
  targetId: string,
): Promise<boolean> {
  const row = await db.deletions
    .where("targetCollection")
    .equals(collectionName)
    .and((stone) => stone.targetId === targetId)
    .first();
  return row !== undefined;
}

// =============================================================================
// MERGE HELPERS
// =============================================================================

/**
 * Factory that creates a merge strategy for array fields.
 * Merges local and remote arrays by a unique key, preferring local values on conflict.
 *
 * @example
 * ```ts
 * mergeStrategies: { participants: mergeByKey<Participant>('id') }
 * ```
 */
export function mergeByKey<T>(key: keyof T & string) {
  return (local: T[], remote: T[]): T[] => {
    const map = new Map<unknown, T>();
    for (const item of remote ?? [])
      map.set((item as Record<string, unknown>)[key], item);
    for (const item of local ?? [])
      map.set((item as Record<string, unknown>)[key], item);
    return Array.from(map.values());
  };
}

/** Apply merge strategies to a payload, using the server record as base. */
function applyMergeStrategies<T extends PbDoc>(
  payload: Partial<T>,
  serverRecord: T,
  strategies: PbSyncOptions<T>["mergeStrategies"],
): Partial<T> {
  if (!strategies) return payload;
  const merged = { ...payload };
  for (const field of Object.keys(strategies) as (keyof T)[]) {
    if (field in payload && strategies[field]) {
      (merged as Record<string, unknown>)[field as string] = strategies[field]!(
        payload[field] as NonNullable<T[keyof T]>,
        serverRecord[field] as NonNullable<T[keyof T]>,
      );
    }
  }
  return merged;
}

// =============================================================================
// FILTER RESOLUTION
// =============================================================================

/**
 * Resolves a PbFetchOptions filter to a PocketBase filter string.
 * Supports both raw strings and parameterized tuples via `pb.filter()`.
 */
function resolveFilter<T extends PbDoc>(
  pb: PocketBase,
  params?: PbFetchOptions<T>,
): string | undefined {
  if (!params?.filter) return undefined;
  if (Array.isArray(params.filter)) {
    return pb.filter(params.filter[0], params.filter[1]);
  }
  return params.filter;
}

/**
 * Un `403` à l'établissement d'une souscription est le refus `isSameAuth` de
 * PocketBase (l'auth figée de la socket ne correspond plus à celle du client) :
 * il est classé pour `lastError()` et le diagnostic du superviseur. La
 * récupération bornée (ADR 0011 — superviseur unique) est déclenchée par
 * l'issue du lot, pas par une signalisation app-side. Tout autre rejet reste
 * tel quel.
 */
function classifySubscriptionError(err: unknown): unknown {
  if (!isForbiddenRealtimeError(err)) return err;
  return new RealtimeAuthMismatchError(err);
}

// =============================================================================
// ERROR CLASS
// =============================================================================

/**
 * Thrown when a PocketBase operation returns 404 — the record was hard-deleted on the server.
 */
export class RecordDeletedError extends Error {
  readonly recordId: string;
  readonly collectionId: string;

  constructor(recordId: string, collectionId: string) {
    super(`Record "${recordId}" was deleted from "${collectionId}"`);
    this.name = "RecordDeletedError";
    this.recordId = recordId;
    this.collectionId = collectionId;
  }
}

/**
 * Thrown by `update` when the record is neither in the local cache nor on the
 * server (verified live). The caller may upsert — e.g. materialize a virtual
 * record — or surface the error; an unknown id is still a legitimate failure.
 */
export class RecordNotFoundError extends Error {
  readonly recordId: string;
  readonly collectionId: string;

  constructor(recordId: string, collectionId: string) {
    super(`Record "${recordId}" not found on "${collectionId}" (server 404)`);
    this.name = "RecordNotFoundError";
    this.recordId = recordId;
    this.collectionId = collectionId;
  }
}

/**
 * Thrown when `update` pushes a 404 but a re-fetch finds the record still
 * readable: the identity lost **write** access (PocketBase answers 404 to a
 * rule-rejected update on a still-readable record — leak-protection). The
 * local copy is preserved (rollback to the pre-write snapshot) and this error
 * travels on the silent channel (ADR 0009 — canal par information) — the
 * caller must not toast it.
 * Distinct from `RecordForbiddenError` (best-effort 403 mapping) : this one is
 * a *verified* server state, not an HTTP classification.
 */
export class RecordWriteDeniedError extends Error {
  readonly recordId: string;
  readonly collectionId: string;

  constructor(recordId: string, collectionId: string) {
    super(
      `Write to record "${recordId}" on "${collectionId}" was denied (record still readable)`,
    );
    this.name = "RecordWriteDeniedError";
    this.recordId = recordId;
    this.collectionId = collectionId;
  }
}

// =============================================================================
// DOMAIN WRITE ERRORS
// =============================================================================

/**
 * Contexte d'un refus d'écriture, conservé pour que l'application décide du
 * message et pour que les mappings existants (codes de champ PB) continuent
 * de fonctionner sur l'erreur typée.
 */
export interface RecordWriteErrorDetails {
  collectionId: string;
  recordId?: string;
  /** Statut HTTP du serveur (ou `response.code` quand le SDK l'omet). */
  status?: number;
  /** Corps d'erreur PocketBase (`response.data` porte les erreurs de champ). */
  response?: unknown;
  cause?: unknown;
}

/** Base commune : statut et corps d'erreur restent lisibles par les appelants. */
abstract class RecordWriteError extends Error {
  readonly collectionId: string;
  readonly recordId: string | null;
  readonly status: number | undefined;
  readonly response: unknown;

  protected constructor(
    name: string,
    message: string,
    details: RecordWriteErrorDetails,
  ) {
    super(
      message,
      details.cause === undefined ? undefined : { cause: details.cause },
    );
    this.name = name;
    this.collectionId = details.collectionId;
    this.recordId = details.recordId ?? null;
    this.status = details.status;
    this.response = details.response;
  }
}

/**
 * Le serveur a refusé de supprimer le record parce qu'il est encore
 * référencé (400 sur un `remove`) — p. ex. un matériel prêté. Le hook
 * serveur reste la garantie autoritaire ; ce classement est un best-effort
 * fondé sur l'opération et le statut, jamais sur le texte du message.
 */
export class RecordReferencedError extends RecordWriteError {
  constructor(details: RecordWriteErrorDetails) {
    super(
      "RecordReferencedError",
      `Record "${details.recordId ?? "(unknown)"}" on "${details.collectionId}" is still referenced (server ${details.status ?? 400})`,
      details,
    );
  }
}

/**
 * Conflit d'unicité ou de version (409, ou 400 portant un champ
 * `validation_not_unique`).
 */
export class RecordConflictError extends RecordWriteError {
  constructor(details: RecordWriteErrorDetails) {
    super(
      "RecordConflictError",
      `Record on "${details.collectionId}" conflicts with an existing record (server ${details.status ?? 400})`,
      details,
    );
  }
}

/** Refus d'autorisation (403) — l'identité n'a pas le droit de cette écriture. */
export class RecordForbiddenError extends RecordWriteError {
  constructor(details: RecordWriteErrorDetails) {
    super(
      "RecordForbiddenError",
      `Write on "${details.collectionId}" is forbidden for this identity (server 403)`,
      details,
    );
  }
}

/** Rejet de validation du serveur (400 hors suppression et hors unicité). */
export class RecordValidationError extends RecordWriteError {
  constructor(details: RecordWriteErrorDetails) {
    super(
      "RecordValidationError",
      `Record on "${details.collectionId}" was rejected by validation (server 400)`,
      details,
    );
  }
}

type WriteOperation = "create" | "update" | "remove";

/**
 * Classement best-effort d'un rejet d'écriture PocketBase. Les décisions
 * reposent sur l'opération, le statut HTTP et la forme des erreurs de champ —
 * jamais sur le texte du message. Les échecs de lot restent bruts (leur
 * `PartialBatchError.cause` porte le statut de la sous-requête, pas une
 * opération unitaire).
 */
function toDomainWriteError(
  err: unknown,
  operation: WriteOperation,
  collectionId: string,
  recordId?: string,
): unknown {
  const shape = err as
    { status?: unknown; response?: { code?: unknown } } | null | undefined;
  const response = shape?.response;
  const status =
    typeof shape?.status === "number"
      ? shape.status
      : typeof response?.code === "number"
        ? response.code
        : undefined;
  if (status === undefined) return err;

  const details: RecordWriteErrorDetails = {
    collectionId,
    recordId,
    status,
    response,
    cause: err,
  };
  if (status === 403) return new RecordForbiddenError(details);
  if (status === 409) return new RecordConflictError(details);
  if (status !== 400) return err;
  if (hasUniqueFieldError(response)) return new RecordConflictError(details);
  if (operation === "remove") return new RecordReferencedError(details);
  return new RecordValidationError(details);
}

/** Un 400 d'unicité porte `validation_not_unique` sur au moins un champ. */
function hasUniqueFieldError(response: unknown): boolean {
  const data = (response as { data?: unknown } | null | undefined)?.data;
  if (!data || typeof data !== "object") return false;
  return Object.values(data as Record<string, unknown>).some(
    (field) =>
      (field as { code?: unknown } | null | undefined)?.code ===
      "validation_not_unique",
  );
}

// =============================================================================
// BATCH TYPES (module scope — referenced by the public return type)
// =============================================================================

export interface BatchResult<T extends PbDoc> {
  records: T[];
}

export interface CollectionBatch<T extends PbDoc> {
  create(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  /**
   * Create-or-update decided server-side: PocketBase executes the request
   * as an update when the body carries an id that already exists, as a
   * create otherwise (`PUT /records`). For callers that cannot know
   * whether the record is already on the server — the primitive tranches
   * both ways. A client id is preserved (same keepId seam as `create`).
   */
  upsert(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  update(id: string, data: Partial<T>): CollectionBatch<T>;
  delete(id: string): CollectionBatch<T>;
  send(): Promise<BatchResult<T>>;
}

/**
 * Nombre maximal de sous-requêtes par lot — borne client **fixe**, alignée sur
 * le défaut PocketBase (`batch.maxRequests = 50`). Elle est volontairement
 * conservatrice et n'est jamais négociée avec le serveur (l'API settings est
 * réservée aux superusers) : un déploiement plus permissif est sans effet,
 * un déploiement plus strict impose de baisser cette constante au build.
 *
 * `createSyncBatch()` refuse au-delà (`SyncBatchLimitError`) plutôt que de
 * découper : la limite est une frontière de transaction. Les `bulk*`, dont
 * les lots sont indépendants, découpent à cette taille.
 *
 * Prérequis serveur (activation, `maxRequests`, `timeout`) :
 * `db-sync/README.md` § Deployment prerequisites.
 */
export const PB_BATCH_MAX_REQUESTS = 50;

/**
 * Splits items into batch-sized chunks, clamped to PB_BATCH_MAX_REQUESTS.
 */
function* batchChunks<X>(items: X[], size?: number): Generator<X[]> {
  const step = Math.max(
    1,
    Math.min(size ?? PB_BATCH_MAX_REQUESTS, PB_BATCH_MAX_REQUESTS),
  );
  for (let i = 0; i < items.length; i += step) yield items.slice(i, i + step);
}

/**
 * Lot refusé AVANT toute écriture, locale comme serveur : le nombre de
 * sous-requêtes dépasse `PB_BATCH_MAX_REQUESTS`. Un lot multi-collections
 * porte un invariant qui traverse les collections ; le découper en
 * transactions successives le briserait, donc il est refusé — jamais chunké.
 */
export class SyncBatchLimitError extends Error {
  readonly count: number;
  readonly limit: number;

  constructor(count: number, limit: number) {
    super(
      `Batch of ${count} sub-requests exceeds the ${limit}-request limit (refused, not chunked)`,
    );
    this.name = "SyncBatchLimitError";
    this.count = count;
    this.limit = limit;
  }
}

/**
 * Échec d'un lot **après** que des lots précédents ont été committés :
 * `committed` porte ce que le serveur (et le miroir Dexie) garde réellement
 * — records pour create/update/upsert, ids pour delete — `failedAt` l'index
 * du premier item du lot en échec dans l'entrée d'origine, `cause` l'erreur
 * PB (404, 400, refus de transaction…). Aucune compensation n'est tentée :
 * les lots committés restent committés. Le rejeu pré-filtre les ids déjà
 * présents plutôt que de renvoyer un lot entier.
 */
export class PartialBatchError<C = unknown> extends Error {
  readonly committed: C;
  readonly failedAt: number;

  constructor(committed: C, failedAt: number, cause: unknown) {
    const count = Array.isArray(committed) ? committed.length : 0;
    super(
      `Bulk operation failed at item ${failedAt} after ${count} committed record(s)`,
      { cause },
    );
    this.name = "PartialBatchError";
    this.committed = committed;
    this.failedAt = failedAt;
  }
}

// =============================================================================
// ATOMIC BATCH CORE — one server transaction, rollback per collection
// =============================================================================

type BatchOpKind = "create" | "update" | "upsert" | "delete";

interface BatchOp {
  kind: BatchOpKind;
  collection: PbCollectionName;
  id?: string;
  data?: Record<string, unknown>;
}

/**
 * Mandat capturé avant le réseau du lot, et seam d'issue. Le lot partage le
 * même cœur pour `createBatch()` et `createSyncBatch()` : la garde de
 * confirmation n'est écrite qu'ici (une écriture confirmée après un changement
 * d'identité ne réinsère aucune ligne, ADR 0008).
 */
interface BatchBarrier {
  mandate: IdentityMandate;
  onPassOutcome?: PassOutcomeObserver;
}

/**
 * Dexie mirror per PocketBase collection. A collection absent from this map
 * (`notifications`) has no local mirror: its batch legs are server-only —
 * nothing to write optimistically, nothing to roll back.
 */
const LOCAL_TABLES: Partial<Record<PbCollectionName, Table<PbDoc>>> = {
  events: db.events as unknown as Table<PbDoc>,
  products: db.products as unknown as Table<PbDoc>,
  purchases: db.purchases as unknown as Table<PbDoc>,
  recipes: db.recipes as unknown as Table<PbDoc>,
  materiel: db.materiels as unknown as Table<PbDoc>,
  materiel_loan: db.materielLoans as unknown as Table<PbDoc>,
  event_materiel: db.eventMateriels as unknown as Table<PbDoc>,
  event_todos: db.eventTodos as unknown as Table<PbDoc>,
  teamdocs: db.teamdocs as unknown as Table<PbDoc>,
  teams: db.teams as unknown as Table<PbDoc>,
  locks: db.locks as unknown as Table<PbDoc>,
  share_links: db.shareLinks as unknown as Table<PbDoc>,
  ingredients: db.ingredients as unknown as Table<PbDoc>,
  categories: db.categories as unknown as Table<PbDoc>,
  deletions: db.deletions as unknown as Table<PbDoc>,
};

/**
 * Table Dexie d'une collection PocketBase, ou `null` quand elle n'a pas de
 * miroir local (`notifications`, collection inconnue). Source
 * UNIQUE du mapping : le lot (`sendBatch`) et le canal `deletions`
 * (`purgeTarget`) la partagent — une collection synchronisée s'ajoute ici et
 * nulle part ailleurs.
 */
export function localTableFor(collection: string): Table<PbDoc> | null {
  return (
    (LOCAL_TABLES as Partial<Record<string, Table<PbDoc>>>)[collection] ?? null
  );
}

/**
 * Unique construction site for batch operations. Both the mono-collection
 * `createBatch()` and the multi-collection `createSyncBatch().collection()`
 * append through it, so a new operation kind or a system field is handled
 * once. Callers keep thin builder methods that only delegate and return
 * themselves for chaining.
 */
function appendBatchOps(collection: PbCollectionName, ops: BatchOp[]) {
  return {
    create<T extends Record<string, unknown>>(data: Partial<T>) {
      ops.push({
        kind: "create",
        collection,
        data: stripSystemFields(toPlain(data), true),
      });
    },
    upsert<T extends Record<string, unknown>>(data: Partial<T>) {
      const stripped = stripSystemFields(toPlain(data), true);
      ops.push({
        kind: "upsert",
        collection,
        id: stripped.id as string | undefined,
        data: stripped,
      });
    },
    update<T extends Record<string, unknown>>(id: string, data: Partial<T>) {
      ops.push({
        kind: "update",
        collection,
        id,
        data: stripSystemFields(toPlain(data)),
      });
    },
    delete(id: string) {
      ops.push({ kind: "delete", collection, id });
    },
  };
}

/**
 * Queues one operation onto an SDK sub-batch. Send-side twin of
 * `appendBatchOps`: the `op.kind` dispatch over `sub.*` exists here once for
 * both builders. The optimistic local write keeps its own switch in
 * `sendBatch` — snapshots and rollback are a different concern.
 */
function queueServerOp(sub: SubBatchService, op: BatchOp): void {
  switch (op.kind) {
    case "create":
      sub.create(op.data!);
      break;
    case "upsert":
      sub.upsert(op.data!);
      break;
    case "update":
      sub.update(op.id!, op.data!);
      break;
    case "delete":
      sub.delete(op.id!);
      break;
  }
}

/** Rows an operation needs a pre-batch snapshot for (rollback material). */
function needsSnapshot(op: BatchOp): boolean {
  return (
    op.kind === "delete" ||
    op.kind === "update" ||
    (op.kind === "upsert" && op.id !== undefined)
  );
}

/**
 * Sends every queued operation through ONE `pb.createBatch()`, so the server
 * commits them in a single transaction. Each collection with a local mirror
 * is written optimistically before the call; on failure every collection is
 * rolled back independently — snapshots restored, rows an optimistic upsert
 * created removed — so no collection keeps a partial state or an orphan line.
 *
 * Shared by the mono-collection `createBatch()` and the multi-collection
 * `createSyncBatch()`: the transaction boundary and its rollback exist once.
 * Returns the server bodies in operation order (delete legs have none).
 *
 * Operations beyond `PB_BATCH_MAX_REQUESTS` are refused before any write:
 * the limit is a transaction boundary, never a chunk size.
 */
async function sendBatch(
  pbClient: PocketBase,
  ops: BatchOp[],
  tableFor: (collection: PbCollectionName) => Table<PbDoc> | null,
  barrier: BatchBarrier,
): Promise<PbDoc[]> {
  if (ops.length === 0) return [];
  if (ops.length > PB_BATCH_MAX_REQUESTS) {
    throw new SyncBatchLimitError(ops.length, PB_BATCH_MAX_REQUESTS);
  }

  // Snapshots, per collection, before any local write. The map also tells
  // the rollback which rows existed before the batch (orphan detection).
  const idsByCollection = new Map<PbCollectionName, string[]>();
  for (const op of ops) {
    if (!needsSnapshot(op)) continue;
    const id = op.id!;
    const ids = idsByCollection.get(op.collection);
    if (!ids) idsByCollection.set(op.collection, [id]);
    else if (!ids.includes(id)) ids.push(id);
  }
  const snapshots = new Map<PbCollectionName, Map<string, PbDoc>>();
  for (const [collection, ids] of idsByCollection) {
    const table = tableFor(collection);
    if (!table) continue;
    const rows = await table.bulkGet(ids);
    const byId = new Map<string, PbDoc>();
    rows.forEach((row, index) => {
      if (row) byId.set(ids[index]!, row);
    });
    snapshots.set(collection, byId);
  }

  // Optimistic local writes, in queue order: a later leg on the same row
  // must see the previous one's write.
  for (const op of ops) {
    const table = tableFor(op.collection);
    if (!table) continue;
    switch (op.kind) {
      case "update": {
        const current = await table.get(op.id!);
        if (current) {
          await table.put({
            ...current,
            ...op.data,
            _rev: (current._rev ?? 0) + 1,
          } as PbDoc);
        }
        break;
      }
      case "upsert": {
        // An id-less upsert stays server-first: PocketBase generates the id
        // and the confirmation mirrors the created row.
        if (op.id !== undefined) {
          const current = await table.get(op.id);
          await table.put({
            ...(current ?? {}),
            ...op.data,
            _rev: (current?._rev ?? 0) + 1,
          } as PbDoc);
        }
        break;
      }
      case "delete":
        await table.delete(op.id!);
        break;
    }
  }

  try {
    // One request, one server transaction.
    const batch = pbClient.createBatch();
    for (const op of ops) queueServerOp(batch.collection(op.collection), op);

    const results = await batch.send();

    // Le mandat a été capturé avant les écritures optimistes et le réseau :
    // une purge intercalée a déjà vidé le miroir. Ni confirmation, ni
    // rollback — restaurer les snapshots réinsérerait les lignes de
    // l'identité sortante dans le cache de la suivante. Les records sont
    // rendus comme aujourd'hui : le serveur a accepté l'écriture.
    const abandoned = !isMandateCurrent(barrier.mandate);

    // Confirm per collection — a mixed batch must never write one
    // collection's rows into another table — keeping the caller's order.
    const confirmed = new Map<PbCollectionName, PbDoc[]>();
    const records: PbDoc[] = [];
    ops.forEach((op, index) => {
      const body = results[index]?.body;
      if (!body) return;
      const record = body as PbDoc;
      records.push(record);
      const rows = confirmed.get(op.collection);
      if (rows) rows.push(record);
      else confirmed.set(op.collection, [record]);
    });
    if (abandoned) {
      barrier.onPassOutcome?.("abandoned");
      console.warn(
        "[pb-sync] lot confirmé après un changement d'identité — miroir abandonné",
      );
      return records;
    }
    for (const [collection, rows] of confirmed) {
      await tableFor(collection)?.bulkPut(rows);
    }
    barrier.onPassOutcome?.("complete");

    return records;
  } catch (err) {
    if (!isMandateCurrent(barrier.mandate)) {
      // Même abandon sur une jambe en échec : aucun rollback ne doit
      // réinsérer l'état de l'identité sortante.
      barrier.onPassOutcome?.("abandoned");
      console.warn(
        "[pb-sync] lot échoué après un changement d'identité — rollback abandonné",
      );
      throw err;
    }
    // Rollback per collection. Restoring the snapshots undoes update/delete
    // and upserts on existing rows; a row an optimistic upsert CREATED has
    // no snapshot and is dropped. Creates are never written before the
    // server confirms, so a failed batch leaves no orphan line anywhere.
    for (const [collection, byId] of snapshots) {
      if (byId.size === 0) continue;
      await tableFor(collection)?.bulkPut([...byId.values()]);
    }
    for (const op of ops) {
      if (
        op.kind === "upsert" &&
        op.id !== undefined &&
        !snapshots.get(op.collection)?.has(op.id)
      ) {
        await tableFor(op.collection)?.delete(op.id);
      }
    }
    throw err;
  }
}

/**
 * Creates a batch spanning SEVERAL PocketBase collections. Every queued
 * operation is sent by ONE `pb.createBatch()`, hence committed in a single
 * server transaction; the local mirrors of the participating collections are
 * written optimistically before the call and rolled back together when any
 * sub-request fails.
 *
 * Never chunks: an operation carrying an invariant across collections is
 * refused (`SyncBatchLimitError`) beyond `PB_BATCH_MAX_REQUESTS`. The `bulk*`
 * operations remain the tool for independent records of a single collection.
 *
 * Collections without a Dexie mirror (`notifications`) are server-only here:
 * the transaction still applies to them, but there is no local state to write
 * or roll back.
 *
 * @example
 * ```ts
 * const batch = createSyncBatch(pb, {
 *   onPassOutcome: (outcome) => store.recordOutcome(outcome),
 * });
 * batch.collection("materiel_loan").create({ ...loan, id: loanId });
 * batch.collection("event_materiel").create({ ...projection, loanId });
 * await batch.send();
 * ```
 */
export function createSyncBatch(
  pbClient: PocketBase,
  options: PbSyncBatchOptions,
): PbSyncBatch {
  const ops: BatchOp[] = [];

  const batch: PbSyncBatch = {
    collection(name) {
      const append = appendBatchOps(name, ops);
      const sub: PbSyncBatchCollection = {
        create(data) {
          append.create(data);
          return sub;
        },
        upsert(data) {
          append.upsert(data);
          return sub;
        },
        update(id, data) {
          append.update(id, data);
          return sub;
        },
        delete(id) {
          append.delete(id);
          return sub;
        },
      };
      return sub;
    },

    async send() {
      // Capturé à l'entrée, avant les lectures Dexie et le réseau : une purge
      // survenue pendant le lot rend la confirmation inoffensive.
      const mandate = captureIdentityMandate();
      return {
        records: await sendBatch(pbClient, ops, localTableFor, {
          mandate,
          onPassOutcome: options?.onPassOutcome,
        }),
      };
    },
  };

  return batch;
}

// =============================================================================
// createSyncCollection
// =============================================================================

/**
 * Creates a sync collection that binds a PocketBase collection to a Dexie table
 * with realtime subscriptions, optimistic writes, and merge strategies.
 *
 * **Same external contract as `aw-collection.ts`** — the only difference is the
 * PocketBase-specific query options (`filter` instead of `queries`).
 *
 * @param pb - PocketBase client instance
 * @param table - Dexie table (uses `id` as primary key)
 * @param collectionName - PocketBase collection name
 * @param options - Sync configuration ; `onPassOutcome` is mandatory so every
 *   pass reports its outcome and every caller consumes it (ADR 0021)
 *
 * @example
 * ```ts
 * const teamdocs = createSyncCollection<Teamdocs>(pb, db.teamdocs, 'teamdocs', {
 *   onPassOutcome: (outcome) => store.recordOutcome(outcome),
 * });
 *
 * await teamdocs.initialFetch();
 * teamdocs.subscribe();
 * // Components read via liveQuery on teamdocs.getTable()
 * ```
 */
export function createSyncCollection<T extends PbDoc>(
  pb: PocketBase,
  table: Table<T>,
  collectionName: PbCollectionName,
  options: PbSyncOptions<T>,
) {
  // Un scope qui exige une identité sans jeton armé est refusé AVANT toute
  // déclaration : l'oubli de l'armement ne peut pas laisser une collection
  // privée sans barrière, ni la faire entrer dans le registre. Un scope public
  // n'a pas d'identité à barrer ; il consomme quand même son issue de passe.
  if (options?.requiresIdentity && !isIdentityBarrierArmed()) {
    throw new Error(
      `[pb-sync] ${collectionName}: scope requiring identity refused — no identity token armed`,
    );
  }

  // Registre SyncManager : la collection se déclare à sa création — le test
  // d'architecture de complétude affirme qu'un participant de store la
  // couvre (une collection sans participant rougit le test, pas le prod).
  declareSyncedCollection(collectionName);

  const mergeStrategies = options?.mergeStrategies;
  const onSubscriptionChange = options?.onSubscriptionChange;
  const onPassOutcome = options?.onPassOutcome;
  const reconcileEnabled = options?.reconcile ?? true;
  const scopeField = options?.scopeField;
  const reconcileExclude = options?.reconcileExclude;

  // Session-cursor policy (ADR 0001): `true` = shared default TTL,
  // `{ ttlMs }` = per-collection tuning. null stamp = no successful full in
  // this page yet → the first revalidate runs the full.
  const sessionMode = Boolean(options?.sessionCursor);
  const sessionTtlMs =
    typeof options?.sessionCursor === "object"
      ? (options.sessionCursor.ttlMs ?? SESSION_FULL_SYNC_TTL_MS)
      : SESSION_FULL_SYNC_TTL_MS;
  let lastSessionFullAt: number | null = null;

  /**
   * Barrière d'identité (ADR 0008 — garde au point d'écriture) : un seul
   * mandat opaque pour toute la lib, armé synchrone par `clearLocal()` et par
   * la transition d'identité avant publication. Chaque passe le capture avant
   * le réseau et le revérifie au dernier point avant d'écrire. Aucun second
   * compteur local, aucun identifiant métier : le canal des suppressions et
   * le miroir d'intention lisent la même barrière.
   *
   * Distincte de la génération de session de l'orchestrateur
   * (`#sessionGeneration`, ADR 0007) : celle-ci abandonne les protocoles
   * realtime d'une session remplacée ; celle-là barre le dernier point
   * d'écriture, y compris les fetchs qu'aucune session ne possède
   * (initialisation event-scoped, pages).
   */
  /**
   * File des fetchs par périmètre (`syncMetaKey`). `initialFetch`,
   * `revalidate` et `resetCursor` partagent la même entrée : un reset ne peut
   * plus être annulé par le curseur d'une passe en vol, et un full ne joint
   * jamais un delta (ADR 0008). FIFO, chaque appel exécute
   * son travail.
   */
  const fetchQueues = new Map<string, Promise<void>>();

  let subCounter = 0;
  /** Dernière erreur d'établissement — consommée par le diagnostic/UI. */
  let subscriptionError: unknown = null;
  /**
   * Déclarations enregistrées (ADR 0007) :
   * - `active` est le garde du handler SSE — passé à `false` AVANT tout
   *   désabonnement, si bien qu'un événement déjà délivré n'écrit plus dans
   *   Dexie pendant/après la purge d'identité ;
   * - la déclaration vit au superviseur **pour la session** : l'oublier ici
   *   (fin de scope, wipe) ne la retire pas du transport — c'est
   *   `reset("logout"|"identity")` qui la retire.
   */
  interface SubscriptionEntry {
    ref: PbSubscriptionRef;
    /** Topic SDK (`"*"` ou id de record) — clé de l'idempotence de scope. */
    topic: string;
    /** `query` brut normalisé — seconde clé de l'idempotence (`ensureSubscribed`). */
    queryKey: string;
    /** Désabonne l'observateur d'issue de lot de cette déclaration. */
    stopSettled: (() => void) | null;
    active: boolean;
  }
  const subscriptions = new Map<string, SubscriptionEntry>();

  // =====================================================================
  // LIFECYCLE — INITIAL FETCH (DELTA SYNC)
  // =====================================================================

  /**
   * Clé du curseur delta de cette collection dans `syncMeta` — scoped
   * (`${collectionName}:${scopeKey}`) ou non. Une seule définition du
   * format : initialFetch, resetCursor et clearLocal la partagent.
   */
  function syncMetaKey(scopeKey?: string): string {
    return scopeKey ? `${collectionName}:${scopeKey}` : collectionName;
  }

  /**
   * Enfile `exec` derrière l'opération courante de ce périmètre. La promesse
   * rendue porte l'issue de CETTE exécution (rejet compris) ; la queue ne
   * retient que sa terminaison, pour que l'opération suivante parte dans tous
   * les cas. FIFO strict : l'entrée est retirée quand elle est la dernière.
   */
  function enqueueFetch(
    scopeKey: string | undefined,
    exec: () => Promise<void>,
  ): Promise<void> {
    const key = syncMetaKey(scopeKey);
    const previous = fetchQueues.get(key) ?? Promise.resolve();
    const run = previous.then(exec);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    fetchQueues.set(key, tail);
    void tail.then(() => {
      if (fetchQueues.get(key) === tail) fetchQueues.delete(key);
    });
    return run;
  }

  /**
   * Upsert conditionnel + précédence de la tombstone
   * (ADR 0008 — upsert conditionnel et précédence de la tombstone).
   *
   * - `existing.updated > incoming.updated` → skip : une réponse capturée
   *   avant une écriture confirmée ne fait pas régresser le cache. L'égalité
   *   est écrite — le replay frontière `updated >= since` reste idempotent.
   * - `existing.updated === incoming.updated` avec une révision locale
   *   (`_rev > 0`) → skip : le cache affiche une écriture optimiste non
   *   confirmée, que la réponse frontière écraserait avec les champs serveur.
   *   Le curseur avance quand même, il se calcule sur la réponse.
   * - Un id tombstoné n'est jamais réinséré : une suppression reçue survit à
   *   une réponse en vol.
   *
   * `tombstoned` doit provenir de la transaction courante. `stillValid` est
   * la garde du handler temps réel, revérifiée après la lecture locale (une
   * livraison désabonnée n'écrit pas). Retourne `false` quand l'écriture est
   * abandonnée — le handler s'en sert pour éviter un re-scan inutile.
   */
  async function applyIfFresh(
    record: T,
    tombstoned: ReadonlySet<string>,
    options: {
      stillValid?: () => boolean;
      /** Étiquette de log — `fetch` par défaut. */
      origin?: string;
    } = {},
  ): Promise<boolean> {
    const origin = options.origin ?? "fetch";
    if (tombstoned.has(record.id)) {
      console.debug(
        `[pb-sync] ${origin} ${collectionName}/${record.id}: réinsertion bloquée par une tombstone`,
      );
      return false;
    }
    const existing = await table.get(record.id);
    if (options.stillValid && !options.stillValid()) return false;
    if (existing && existing.updated > record.updated) {
      console.debug(
        `[pb-sync] ${origin} ${collectionName}/${record.id}: réponse périmée ignorée (${record.updated} < ${existing.updated})`,
      );
      return false;
    }
    if (
      existing &&
      existing.updated === record.updated &&
      (existing._rev ?? 0) > 0
    ) {
      console.debug(
        `[pb-sync] ${origin} ${collectionName}/${record.id}: optimisme local conservé (updated identique, _rev=${existing._rev})`,
      );
      return false;
    }
    if (existing) {
      await table.update(record.id, record as unknown as UpdateSpec<T>);
    } else {
      await table.put(record);
    }
    return true;
  }

  /**
   * Prédicat unique d'éligibilité à la purge par diff (ADR 0006, ADR 0008 —
   * périmètre de purge) : une row locale hors réponse, du périmètre de scope,
   * non exclue et autorisée par `reconcileFilter`. Partagé par le pré-contrôle
   * de la preuve de session et la purge transactionnelle pour ne jamais
   * diverger.
   */
  function isReconcileCandidate(
    row: T,
    freshIds: ReadonlySet<string>,
    reconcileFilter?: (row: T) => boolean,
  ): boolean {
    if (freshIds.has(row.id)) return false;
    if (reconcileExclude?.(row)) return false;
    if (reconcileFilter && !reconcileFilter(row)) return false;
    return true;
  }

  /**
   * Collecte les rows locales du périmètre éligibles à la purge. Lecture Dexie
   * hors transaction : le pré-contrôle de la preuve de session s'en sert avant
   * le réseau de preuve, et la transaction d'écriture purge ensuite EXACTEMENT
   * ces candidates (une row apparue entre-temps n'est jamais purgée sans preuve).
   */
  async function selectReconcileCandidates(
    freshIds: ReadonlySet<string>,
    scopeKey?: string,
    reconcileFilter?: (row: T) => boolean,
  ): Promise<T[]> {
    const field = scopeField;
    const localRows =
      field && scopeKey
        ? await table
            .filter(
              (row) =>
                (row as unknown as Record<string, unknown>)[field] === scopeKey,
            )
            .toArray()
        : await table.toArray();
    return localRows.filter((row) =>
      isReconcileCandidate(row, freshIds, reconcileFilter),
    );
  }

  /**
   * Filet de purge par diff (ADR 0006) — exécuté DANS la transaction des
   * upserts, sur un fetch exhaustif seulement. Une row locale du périmètre
   * absente de la réponse n'existe plus côté serveur (delete hors SSE, grant
   * rétréci, échec post-commit de tombstone, absence > 90 j) : on la purge.
   *
   * Périmètre : `scopeKey` (collections event-scoped) puis `reconcileFilter`
   * porté par l'appel de fetch (ADR 0008 — périmètre de purge) — on ne purge
   * que dans le périmètre réellement interrogé. Un fetch borné (`epochFilter`)
   * doit déclarer la même borne, sinon les rows hors fenêtre, absentes de la
   * réponse par construction, seraient purgées.
   *
   * Exclusions : `reconcileExclude` (produits virtuels matérialisés
   * localement — ids sémantiques pas encore servis) ; les collections qui
   * gèrent leurs propres purges déclarent `reconcile: false`.
   *
   * `precomputedCandidates` : liste collectée AVANT la preuve de session (hors
   * transaction). Quand elle est fournie, la purge ne porte que sur ces ids —
   * aucune row apparue entre le pré-contrôle et la transaction n'est purgée.
   */
  async function reconcileLocalRows(
    records: T[],
    scopeKey?: string,
    reconcileFilter?: (row: T) => boolean,
    precomputedCandidates?: T[],
  ): Promise<void> {
    const freshIds = new Set(records.map((r) => r.id));
    const candidates =
      precomputedCandidates ??
      (await selectReconcileCandidates(freshIds, scopeKey, reconcileFilter));

    let purged = 0;
    for (const row of candidates) {
      if (!isReconcileCandidate(row, freshIds, reconcileFilter)) continue;
      await table.delete(row.id);
      purged++;
    }
    if (purged > 0) {
      console.log(
        `[pb-sync] ${collectionName}: reconcile — ${purged} local row(s) purged`,
      );
    }
  }

  /**
   * Fetch engine — one body, two regimes. The persisted cursor (scoped by
   * `scopeKey` when provided, key `${collectionName}:${scopeKey}` in the
   * `syncMeta` table) bounds the fetch UNLESS `sessionFull` asserts a
   * session fetch: the cursor is then ignored (read as absent) and the
   * epochFilter applies. The cursor is written in the SAME Dexie
   * transaction as the upserts — if any upsert fails, both roll back, so
   * the cursor never skips unfetched data — where it can only move forward
   * (monotone, ADR 0008 — curseur monotone). Inside the transaction, each
   * record is only written when it is not older than the local copy and not
   * tombstoned (ADR 0008 — upsert conditionnel et précédence de la tombstone).
   * Uses `getFullList()` with auto-pagination (PocketBase SDK
   * handles this).
   */
  async function runFetch(
    fetchOptions: PbFetchOptions<T> | undefined,
    sessionFull: boolean,
  ): Promise<void> {
    // Un scope qui exige une identité sans jeton armé est ignoré : ni réseau,
    // ni écriture, ni verdict — `skipped` est une issue locale.
    if (options?.requiresIdentity && !isIdentityBarrierArmed()) {
      onPassOutcome?.("skipped");
      console.warn(
        `[pb-sync] ${collectionName}: passe ignorée — jeton d'identité non armé`,
      );
      return;
    }
    // Mandat d'identité : capturé avant toute lecture Dexie et tout appel
    // réseau. `clearLocal()` le révoque de façon synchrone.
    const mandate = captureIdentityMandate();

    // 1. Read the persisted delta cursor (scoped when scopeKey is provided;
    //    ignored when sessionFull — a session start catches everything)
    const syncKey = syncMetaKey(fetchOptions?.scopeKey);
    const meta = sessionFull ? undefined : await db.syncMeta.get(syncKey);
    const since = meta?.lastSync ?? "2000-01-01 00:00:00.000Z";
    const localCount = await table.count();
    // Un fetch sans curseur persisté est EXHAUSTIF par construction : session
    // full (curseur ignoré) ou premier fetch d'un scope. Seul un exhaustif
    // peut réconcilier (purger les rows locales absentes de la réponse) ; un
    // delta purge des lignes vivantes et n'y touche JAMAIS.
    const exhaustive = !meta?.lastSync;

    // 2. Build the delta filter — `>=` replays boundary records (the upsert
    //    is idempotent by id) so same-timestamp mutations are never dropped.
    //    The epochFilter only applies when the cursor is ABSENT (session
    //    full fetch): it bounds the unbounded fetch and must NEVER apply to
    //    incremental fetches — mutations of out-of-window records stay live.
    const userFilter = resolveFilter(pb, fetchOptions);
    const epochFilter =
      meta?.lastSync && fetchOptions?.epochFilter
        ? undefined
        : resolveFilter(pb, { filter: fetchOptions?.epochFilter });
    const scopeFilter =
      [userFilter, epochFilter].filter(Boolean).join(" && ") || undefined;
    const combinedVars = {
      ...(Array.isArray(fetchOptions?.filter) ? fetchOptions!.filter[1] : {}),
      ...(Array.isArray(fetchOptions?.epochFilter)
        ? fetchOptions!.epochFilter[1]
        : {}),
      since,
    };

    const deltaFilter = scopeFilter
      ? pb.filter(`(${scopeFilter}) && updated >= {:since}`, combinedVars)
      : pb.filter("updated >= {:since}", { since });

    console.log(
      `[pb-sync] ${collectionName}${fetchOptions?.scopeKey ? `:${fetchOptions.scopeKey}` : ""}: fetching with filter="${deltaFilter}" (localCount=${localCount})`,
    );

    // 3. Fetch all updated records from PocketBase (with delta filter)
    const queryOpts = {
      sort: "updated",
      ...(fetchOptions?.fields ? { fields: fetchOptions.fields } : {}),
      ...(fetchOptions?.expand ? { expand: fetchOptions.expand } : {}),
      ...(fetchOptions?.query ? { query: fetchOptions.query } : {}),
    };

    // Snapshot de credential avant le réseau : la preuve de session compare le
    // jeton courant à celui qui a produit la réponse.
    const credentialSnapshot = pb.authStore?.token ?? "";

    // Les deux appels réseau partagent un seul signal d'échec de transport :
    // le retry « delta 0 / local vide » ne doit pas doubler l'observation.
    // La transaction Dexie reste hors du bloc — une erreur d'écriture ne
    // prouve rien sur le serveur. L'erreur est relancée telle quelle :
    // l'orchestrateur en dérive le verdict de passe.
    let freshRecords: RecordModel[];
    try {
      freshRecords = await pb.collection(collectionName).getFullList({
        filter: deltaFilter,
        ...queryOpts,
      });

      // 3b. Fallback: if delta filter returned 0 but local DB is empty,
      //     retry WITHOUT the updated filter (full fetch).
      //     This handles the case where `updated` column was added after
      //     the initial data import and existing records have null/empty values.
      if (freshRecords.length === 0 && localCount === 0) {
        // Keeps the epochFilter (a scope bound, not a delta-time filter);
        // only the `updated >=` replay condition is dropped.
        const fullFilter = scopeFilter;
        console.warn(
          `[pb-sync] ${collectionName}: delta filter returned 0, local DB empty — retrying without updated filter`,
        );
        freshRecords = await pb.collection(collectionName).getFullList({
          ...(fullFilter ? { filter: fullFilter } : {}),
          ...queryOpts,
        });
      }
    } catch (error) {
      if (isTransportFailure(error)) {
        emitReadObservation({ outcome: "transport-failure" });
      }
      onPassOutcome?.("failed");
      throw error;
    }

    // 4. Pré-contrôle de réconciliation. Une collection privée qui exige une
    //    identité peut recevoir `200` + 0 item avec un jeton invalide (la
    //    `listRule` est évaluée en invité) : sans preuve de session, une
    //    réponse vide n'autorise AUCUNE purge (docs/flux-session.md §5).
    //
    //    Mandat d'identité : la purge d'identité peut être survenue pendant
    //    le réseau. Elle est revérifiée avant le pré-contrôle, après la preuve
    //    et DANS la transaction — point où Dexie a sérialisé les deux
    //    opérations : le fetch renonce, ou sa transaction précède la purge qui
    //    effacera ses écritures.
    if (!isMandateCurrent(mandate)) {
      console.warn(
        `[pb-sync] ${collectionName}: fetch abandonné — identité purgée pendant la passe`,
      );
      onPassOutcome?.("abandoned");
      return;
    }
    const records = freshRecords as unknown as T[];
    const shouldReconcile = reconcileEnabled && exhaustive;
    let reconcileCandidates: T[] | undefined;

    if (shouldReconcile && options?.requiresIdentity && records.length === 0) {
      const candidates = await selectReconcileCandidates(
        new Set<string>(),
        fetchOptions?.scopeKey,
        fetchOptions?.reconcileFilter,
      );
      // P1 — liste vide comprise : toute row apparue après ce pré-contrôle
      // reste hors de `reconcileCandidates` et ne sera jamais purgée sans preuve.
      reconcileCandidates = candidates;
      if (!isMandateCurrent(mandate)) {
        console.warn(
          `[pb-sync] ${collectionName}: fetch abandonné — identité purgée pendant le pré-contrôle de réconciliation`,
        );
        onPassOutcome?.("abandoned");
        return;
      }
      if (candidates.length > 0) {
        // P0 credential : un refresh concurrent (même compte) a remplacé le
        // jeton entre le fetch et la preuve — la réponse vide décrit un autre
        // credential, ne pas purger et ne pas classer en refus d'auth.
        if ((pb.authStore?.token ?? "") !== credentialSnapshot) {
          console.warn(
            `[pb-sync] ${collectionName}: réconciliation abandonnée — credential changé pendant le fetch`,
          );
          onPassOutcome?.("abandoned");
          return;
        }
        try {
          const proof = await verifySessionProof(credentialSnapshot);
          if (!isMandateCurrent(mandate)) {
            console.warn(
              `[pb-sync] ${collectionName}: fetch abandonné — identité purgée pendant la preuve de session`,
            );
            onPassOutcome?.("abandoned");
            return;
          }
          if (proof === "unavailable") {
            console.warn(
              `[pb-sync] ${collectionName}: preuve de session indisponible — purge de réconciliation ignorée`,
            );
            reconcileCandidates = [];
          }
        } catch (error) {
          // P0 mandat : succès comme échec de la preuve, un mandat périmé
          // termine la passe en `abandoned` — ni `failed` ni observation.
          if (!isMandateCurrent(mandate)) {
            console.warn(
              `[pb-sync] ${collectionName}: fetch abandonné — identité purgée pendant la preuve de session`,
            );
            onPassOutcome?.("abandoned");
            return;
          }
          if (isAuthRefusal(error, "authRefresh")) {
            onPassOutcome?.("failed");
            throw new AuthRefusalError(error);
          }
          if (isTransportFailure(error)) {
            emitReadObservation({ outcome: "transport-failure" });
            onPassOutcome?.("failed");
            throw error;
          }
          // Autre échec (403/404/5xx/Error locale) : marqueur sans statut pour
          // que l'orchestrateur ne le classe ni `complete` ni silencieusement
          // `forbidden` — il tranche en passe incomplète (« unreachable »).
          onPassOutcome?.("failed");
          throw new SessionProofFailureError(error);
        }
      }
    }

    // 5. Upserts + purge de réconciliation + curseur dans UNE transaction —
    //    si une écriture échoue (y compris la purge), Dexie annule tout :
    //    ni « rows écrites / curseur avancé » ni « upserts committés / purge
    //    non exécutée ». La purge ne court que sur un fetch exhaustif.
    let abandonedInTransaction = false;

    if (records.length > 0 || shouldReconcile) {
      try {
        await db.transaction(
          "rw",
          [table, db.syncMeta, db.deletions],
          async () => {
            if (!isMandateCurrent(mandate)) {
              abandonedInTransaction = true;
              return;
            }

            // Précédence tombstone : les suppressions visibles localement
            // bloquent la réinsertion d'une réponse capturée avant elles.
            const tombstoned = await readTombstonedIds(collectionName);
            for (const record of records) {
              await applyIfFresh(record, tombstoned);
            }

            if (shouldReconcile) {
              await reconcileLocalRows(
                records,
                fetchOptions?.scopeKey,
                fetchOptions?.reconcileFilter,
                reconcileCandidates,
              );
            }

            // Curseur monotone (ADR 0008 — curseur monotone) : l'existant est
            // relu DANS la transaction qui l'écrit — un `max()` calculé hors
            // transaction pouvait régresser sur une passe concurrente. Un recul
            // serait sûr, mais n'a plus de cause légitime ; `resetCursor` et
            // `clearLocal` restent des suppressions, non concernées.
            const storedCursor =
              (await db.syncMeta.get(syncKey))?.lastSync ?? "";
            const observedCursor = capToClientClock(maxUpdated(records));
            const nextCursor =
              observedCursor > storedCursor ? observedCursor : storedCursor;
            if (nextCursor) {
              await db.syncMeta.put({
                collectionId: syncKey,
                lastSync: nextCursor,
              } satisfies SyncMetaRow);
            }
          },
        );
      } catch (error) {
        onPassOutcome?.("failed");
        throw error;
      }
    }

    if (abandonedInTransaction) {
      console.warn(
        `[pb-sync] ${collectionName}: fetch abandonné — écriture annulée par un changement d'identité`,
      );
      onPassOutcome?.("abandoned");
      return;
    }

    // A successful fetch NOT bounded by a persisted cursor is a completed
    // session catch-up — the TTL fallback restarts from it. A failed fetch
    // never reaches this line: the next revalidate retries the full. La purge
    // d'identité ne dote pas la session suivante d'un full « déjà fait ».
    if (sessionMode && !meta?.lastSync) {
      lastSessionFullAt = Date.now();
    }

    console.log(
      `[pb-sync] ${collectionName}: ${freshRecords.length} records synced (since: ${since.slice(0, 19)})`,
    );

    // Lecture aboutie : la phase réseau est terminée et l'application locale,
    // lorsqu'elle a lieu, aussi. `afterSend` observe déjà la réponse pour la
    // présence ; la fraîcheur de lecture s'abonne à cette issue.
    emitReadObservation({ outcome: "ok" });
    onPassOutcome?.("complete");
  }

  /**
   * Session start: with `sessionCursor`, ALWAYS a full fetch — the
   * persisted cursor is ignored so the catch-up covers everything missed
   * while away, mutations AND authorization widenings. Without the option,
   * this is the classic delta (cursor honored when present). The
   * epochFilter applies only when the cursor is absent — bounding the
   * initial population, never the incremental catch-up.
   */
  function initialFetch(fetchOptions?: PbFetchOptions<T>): Promise<void> {
    return enqueueFetch(fetchOptions?.scopeKey, () =>
      runFetch(fetchOptions, sessionMode),
    );
  }

  /**
   * Intra-session catch-up: a pure delta (cursor honored) while the last
   * session full is fresh — SSE-gap mutations. Past `ttlMs` (or when no
   * full has succeeded in this page yet), it runs the full session fetch
   * instead: grants widened during a long-lived background tab are caught.
   * `forceFull` asserts a session start (boot, login): skip the TTL check,
   * always the unbounded fetch. Without `sessionCursor`, a plain delta —
   * no policy attached.
   */
  function revalidate(
    fetchOptions?: PbFetchOptions<T>,
    forceFull = false,
  ): Promise<void> {
    return enqueueFetch(fetchOptions?.scopeKey, () => {
      if (!sessionMode) return runFetch(fetchOptions, false);
      // Fraîcheur évaluée À L'EXÉCUTION, pas à l'appel : une opération en
      // file profite du full de session qu'une opération précédente vient de
      // terminer, au lieu d'en relancer un d'après un état périmé.
      const stale =
        lastSessionFullAt === null ||
        Date.now() - lastSessionFullAt > sessionTtlMs;
      return runFetch(fetchOptions, forceFull || stale);
    });
  }

  /**
   * Invalide le curseur delta de cette collection SANS toucher aux données
   * locales : le prochain fetch repart de l'époque (curseur absent — en
   * session, `revalidate` fait alors un fetch complet) et rejoue des upserts
   * idempotents (pas de fenêtre d'état vide).
   *
   * À appeler quand le périmètre autorisé côté serveur s'élargit (join
   * d'event par share link, invitation team…) : les records nouvellement
   * autorisés portent un `updated` antérieur au curseur local, qu'aucun
   * delta ne ramènera jamais.
   *
   * @param scopeKey - n'invalide que le curseur de ce scope ; sans argument,
   *   c'est le curseur non-scopé de la collection qui est invalidé.
   */
  async function resetCursor(scopeKey?: string): Promise<void> {
    // Même file que les fetchs du périmètre : un curseur écrit par une passe
    // en vol ne peut plus annuler ce reset (ADR 0008 — file sérialisée).
    // Capturé à la mise en file : une purge survenue pendant la passe
    // précédente a déjà supprimé ce curseur, le reset devient inutile.
    const mandate = captureIdentityMandate();
    return enqueueFetch(scopeKey, async () => {
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        return;
      }
      await db.syncMeta.delete(syncMetaKey(scopeKey));
      console.log(`[pb-sync] resetCursor ${syncMetaKey(scopeKey)}`);
    });
  }

  // =====================================================================
  // LIFECYCLE — REALTIME SUBSCRIPTION
  // =====================================================================

  /**
   * Déclare la souscription realtime de ce scope au superviseur de session.
   *
   * Plus aucun appel au SDK ici : la déclaration (clé = `subId`, cible =
   * topic préfixé + filtre résolu + query, handler = l'application des
   * records) est possédée par le superviseur, et c'est l'adaptateur qui parle
   * au transport lors d'une réconciliation.
   *
   * Contrat hybride (ADR 0007) : synchrone et sans throw — la déclaration est
   * enregistrée immédiatement, son issue réelle s'observe via
   * `ref.established`. Un rejet laisse la déclaration `unacked` ; son rejeu
   * appartient au superviseur (`reset("auth-mismatch")` puis `reconcile()`).
   *
   * @param subOptions - Optional: scope to a specific record or add filter
   * @returns A PbSubscriptionRef for later unsubscription
   */
  function subscribeToCollection(
    subOptions?: PbSubscribeOptions,
  ): PbSubscriptionRef {
    pruneStaleEntries();
    const subId = `${collectionName}_${++subCounter}`;
    const resolvedFilter = resolveFilter(pb, subOptions);
    const topic = subOptions?.record ?? "*";

    let settle!: (accepted: boolean) => void;
    const established = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const ref: PbSubscriptionRef = {
      id: subId,
      collection: collectionName,
      topic,
      filter: resolvedFilter,
      established,
    };
    const entry: SubscriptionEntry = {
      ref,
      topic,
      queryKey: queryIdentity(subOptions?.query),
      stopSettled: null,
      active: true,
    };

    const session = getSessionRealtime();
    // L'observateur survit au premier accusé : un rejeu ultérieur du même
    // scope (reset d'identité puis réconciliation) met `lastError` à jour et
    // signale le 403 à la récupération bornée.
    entry.stopSettled = session.onSettled((declarations, outcome, failure) => {
      if (!declarations.some((declaration) => declaration.key === subId)) {
        return;
      }
      if (!entry.active) {
        settle(false);
        return;
      }
      if (outcome === null) {
        // Échec de transport : la déclaration reste en vol au superviseur (un
        // prochain lot la rejouera) mais l'indice de setup est faux.
        subscriptionError = failure ?? new Error("realtime submit failed");
        settle(false);
        return;
      }
      if (outcome.status === "accepted") {
        subscriptionError = null;
        settle(true);
        return;
      }
      subscriptionError = classifySubscriptionError(outcome.error);
      settle(false);
    });

    const declaration: RealtimeDeclaration = {
      key: subId,
      topic: `${collectionName}/${topic}`,
      ...(resolvedFilter !== undefined ? { filter: resolvedFilter } : {}),
      ...(subOptions?.query ? { query: subOptions.query } : {}),
      onEvent: (event) => {
        void applyRealtimeEvent(entry, event as { action: string; record: T });
      },
    };

    subscriptions.set(subId, entry);
    session.declare(declaration);
    onSubscriptionChange?.(true);
    console.log(`[pb-sync] declare ${subId} → ${collectionName}/${topic}`);

    return ref;
  }

  /**
   * Applique un événement SSE au cache Dexie. Comportement inchangé par
   * rapport à la souscription directe : `active` est vérifié avant ET après
   * les awaits, l'identité de la livraison est capturée à l'entrée, et une
   * tombstone intercalée rejoue la suppression en dernier
   * (ADR 0008 — garde au point d'écriture).
   */
  async function applyRealtimeEvent(
    entry: SubscriptionEntry,
    event: { action: string; record: T },
  ): Promise<void> {
    if (!entry.active) return;
    // Mandat d'identité de CETTE livraison : une purge survenue pendant
    // les awaits ci-dessous l'invalide (ADR 0008 — garde au point d'écriture).
    const mandate = captureIdentityMandate();
    const record = event.record;

    if (event.action === "delete") {
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        return;
      }
      await table.delete(record.id);
      console.log(`[pb-sync] realtime DELETE ${collectionName}/${record.id}`);
      return;
    }

    // Même règle que le fetch, partagée avec `applyIfFresh`
    // (ADR 0008 — upsert conditionnel et précédence de la tombstone). Le
    // handler garde deux choses propres : la garde de livraison
    // (`stillValid`) et le re-scan post-écriture, parce qu'il n'ouvre pas de
    // transaction englobante — le fetch obtient cet ordre du drain (Dexie
    // sérialise, ADR 0008 — précédence de la tombstone).
    const tombstoned = await readTombstonedIds(collectionName);
    const written = await applyIfFresh(record, tombstoned, {
      origin: `realtime ${event.action.toUpperCase()}`,
      stillValid: () => entry.active && isMandateCurrent(mandate),
    });
    if (!written) {
      if (!isMandateCurrent(mandate)) onPassOutcome?.("abandoned");
      return;
    }
    if (!isMandateCurrent(mandate)) {
      onPassOutcome?.("abandoned");
      return;
    }
    // Une tombstone a pu être mirroirée pendant l'écriture : la purge du
    // drain a alors pu précéder notre put. On la rejoue ici pour que la
    // suppression reste la dernière écriture — sous réserve que le mandat
    // soit toujours le nôtre.
    if (await isTombstoned(collectionName, record.id)) {
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        return;
      }
      await table.delete(record.id);
      console.debug(
        `[pb-sync] realtime ${event.action.toUpperCase()} ${collectionName}/${record.id}: annulé par une tombstone intercalée`,
      );
      return;
    }
    console.log(
      `[pb-sync] realtime ${event.action.toUpperCase()} ${collectionName}/${record.id}`,
    );
  }

  /**
   * Ferme une souscription spécifique. Elle quitte le registre app-side et
   * son handler cesse d'écrire ; la déclaration reste au superviseur pour la
   * session — le retrait effectif appartient à `reset("logout"|"identity")`.
   */
  async function unsubscribe(
    subRefOrId: PbSubscriptionRef | string,
  ): Promise<void> {
    const subId = typeof subRefOrId === "string" ? subRefOrId : subRefOrId.id;
    const entry = subscriptions.get(subId);
    if (!entry) return;

    entry.active = false;
    entry.stopSettled?.();
    subscriptions.delete(subId);
    console.log(`[pb-sync] unsubscribe ${subId}`);
    if (subscriptions.size === 0) onSubscriptionChange?.(false);
  }

  /**
   * Ferme toutes les souscriptions app-side de la collection.
   * `active = false` est posé AVANT tout nettoyage : un événement déjà
   * délivré n'écrit pas dans Dexie pendant la purge d'identité.
   *
   * La déclaration reste au superviseur pour la session (spec : durée de vie
   * de session) ; c'est `reset("logout"|"identity")` qui la retire du
   * transport. Les handlers deviennent muets, aucun écouteur SDK n'est
   * orphelin au démontage de session.
   */
  async function unsubscribeAll(): Promise<void> {
    const entries = [...subscriptions.values()];
    subscriptions.clear();
    for (const entry of entries) {
      entry.active = false;
      entry.stopSettled?.();
    }
    onSubscriptionChange?.(false);
    console.log(`[pb-sync] unsubscribeAll ${collectionName}`);
  }

  /**
   * Souscrit seulement si le triplet **topic + filtre résolu + query** n'est
   * pas déjà enregistré. Idempotence de scope consommée par les stores
   * event-scoped : la représentation du filtre (`pb.filter`) reste interne à
   * la collection.
   *
   * @returns La nouvelle ref, ou `null` quand la déclaration existe déjà.
   */
  function ensureSubscribed(
    subOptions?: PbSubscribeOptions,
  ): PbSubscriptionRef | null {
    pruneStaleEntries();
    const resolvedFilter = resolveFilter(pb, subOptions) ?? null;
    const topic = subOptions?.record ?? "*";
    const resolvedQuery = queryIdentity(subOptions?.query);
    for (const entry of subscriptions.values()) {
      if (
        entry.topic === topic &&
        (entry.ref.filter ?? null) === resolvedFilter &&
        entry.queryKey === resolvedQuery
      ) {
        return null;
      }
    }
    return subscribeToCollection(subOptions);
  }

  /**
   * Réconcilie la map app-side avec les déclarations de session : une entrée
   * dont la déclaration n'existe plus (reset de session) est morte et doit
   * disparaître. Sans cette coupe, `isRegistered()` croirait le scope encore
   * armé et le `setupRealtime` suivant ne le redéclarerait jamais — les
   * participants publics, qui n'ont pas de `purgeLocal`, en dépendent.
   *
   * À l'inverse, un wipe du transport ne retire pas la déclaration
   * (`reset("auth-mismatch")` la conserve) : l'entrée reste, l'adaptateur
   * ré-inscrit la cible au lot suivant.
   */
  function pruneStaleEntries(): void {
    const session = peekSessionRealtime();
    if (session === null) return;
    let dropped = false;
    for (const [key, entry] of subscriptions) {
      if (session.has(key)) continue;
      entry.active = false;
      entry.stopSettled?.();
      subscriptions.delete(key);
      dropped = true;
    }
    if (dropped) onSubscriptionChange?.(subscriptions.size > 0);
  }

  /**
   * Une souscription est enregistrée dès qu'une entrée vit dans la map —
   * même pendant un backoff de reconnexion. C'est la sémantique consommée par
   * l'idempotence des `setupRealtime`.
   */
  function isRegistered(): boolean {
    pruneStaleEntries();
    return subscriptions.size > 0;
  }

  /**
   * Verdict de vivacité d'une collection, dérivé du superviseur : socket
   * haute **et** toutes ses déclarations accusées ou en vol (ADR 0011).
   *
   * Une soumission en attente (`submitted`) n'est pas morte : un verdict de
   * statut qui tombe pendant l'établissement ne dégrade pas l'affichage. Un
   * refus de protocole laisse la déclaration `unacked` — `isLive()` est faux,
   * l'erreur reste lisible par `lastError()`, et le rejeu appartient au
   * superviseur.
   */
  function isLive(): boolean {
    pruneStaleEntries();
    if (subscriptions.size === 0) return false;
    return getSessionRealtime().supervisor.liveFor([...subscriptions.keys()]);
  }

  /**
   * Dernière erreur d'établissement lisible dans le diagnostic du
   * superviseur (null après un succès). Le classement `403` est conservé.
   */
  function lastError(): unknown {
    if (subscriptionError !== null) return subscriptionError;
    pruneStaleEntries();
    const session = getSessionRealtime();
    for (const diagnostic of session.diagnostics()) {
      if (subscriptions.has(diagnostic.key) && diagnostic.lastError) {
        return diagnostic.lastError;
      }
    }
    return null;
  }

  // =====================================================================
  // CRUD — CREATE
  // =====================================================================

  /**
   * Creates a record on PocketBase, normalizes the response, and mirrors to Dexie.
   *
   * @param data - Record data (id is optional and passed through to PocketBase)
   * @returns The confirmed record
   */
  async function create(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): Promise<T> {
    // Mandat capturé avant le réseau ; la confirmation n'écrit que s'il est
    // toujours courant (ADR 0008 — garde au point d'écriture).
    const mandate = captureIdentityMandate();
    const pbData = stripSystemFields(toPlain(data) as Partial<T>, true);

    try {
      const pbResult = await pb.collection(collectionName).create(pbData);

      const confirmed = pbResult as unknown as T;
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        console.warn(
          `[pb-sync] create abandonné ${collectionName}/${confirmed.id} — identité changée`,
        );
        return confirmed;
      }
      await table.put(confirmed);
      onPassOutcome?.("complete");
      console.log(`[pb-sync] create ${collectionName}/${confirmed.id}`);
      return confirmed;
    } catch (err) {
      throw toDomainWriteError(err, "create", collectionName, data.id);
    }
  }

  // =====================================================================
  // CRUD — UPDATE (OPTIMISTIC WITH ROLLBACK)
  // =====================================================================

  /**
   * Optimistic update: writes to Dexie immediately, pushes to PocketBase,
   * rolls back on failure. Applies merge strategies for array fields if
   * configured — write-side: the pushed payload is merged against the server
   * record read at push time, so a stale local cache cannot drop an entry
   * that is already committed server-side.
   *
   * The optimistic write bumps the local `_rev` and leaves `updated` alone;
   * the snapshot restored on failure carries the previous revision, so both
   * the edit and its rollback stay visible to the bridges
   * (ADR 0009 — révision locale _rev).
   *
   * @param id - Record id
   * @param data - Partial update data
   * @param options.merge - `false` skips the merge strategies; required for a
   *   destructive write (removing a keyed entry), which a keyed union cannot
   *   express.
   * @returns The confirmed record
   */
  async function update(
    id: string,
    data: Partial<T>,
    options?: PbUpdateOptions,
  ): Promise<T> {
    // Mandat capturé avant le premier appel réseau (rattachement, merge,
    // push) : toute confirmation ou rollback ultérieur est barré.
    const mandate = captureIdentityMandate();
    // 0. Normalize the payload: dereference $state proxies BEFORE the
    //    optimistic Dexie write (structured clone cannot clone proxies)
    data = toPlain(data);

    // 1. Snapshot current state (for rollback). Offline-first attach: the
    //    record may exist server-side while still missing from the local
    //    cache (delta sync behind) — mirror it instead of failing. A server
    //    404 throws typed: the caller decides whether to upsert (e.g. a
    //    virtual record) or surface the error.
    let current = await table.get(id);
    if (!current) {
      let serverRaw;
      try {
        serverRaw = await pb.collection(collectionName).getOne(id, {
          requestKey: null,
        });
      } catch (err: any) {
        if (err?.status === 404) {
          throw new RecordNotFoundError(id, collectionName);
        }
        throw err;
      }
      current = serverRaw as unknown as T;
      await table.put(current);
    }

    // 2. Optimistic write to Dexie — `updated` is server truth and stays
    //    untouched; the local revision bump is what reactive bridges and
    //    derivation fingerprints can see before the server confirms.
    const nextRev = (current._rev ?? 0) + 1;
    await table.update(id, {
      ...data,
      _rev: nextRev,
    } as unknown as UpdateSpec<T>);

    try {
      // 3. Apply merge strategies if needed
      let payload = stripSystemFields(data);
      if (mergeStrategies && options?.merge !== false) {
        const fieldsToMerge = Object.keys(mergeStrategies) as (keyof T)[];
        const hasConflictableField = fieldsToMerge.some((f) => f in data);
        if (hasConflictableField) {
          const serverRaw = await pb.collection(collectionName).getOne(id, {
            requestKey: null,
          });
          const serverRecord = serverRaw as unknown as T;
          const merged = applyMergeStrategies(
            data,
            serverRecord,
            mergeStrategies,
          );
          payload = stripSystemFields(merged);
        }
      }

      // 4. Push to PocketBase
      const pbResult = await pb.collection(collectionName).update(id, payload);

      // 5. Confirm with server state — `put` remplace la ligne (même contrat
      //    que `create` et le `bulkPut` des lots) : la révision locale
      //    disparaît, elle ne marque qu'une écriture optimiste en attente.
      const confirmed = pbResult as unknown as T;
      if (!isMandateCurrent(mandate)) {
        // Ni put ni rollback : le rollback remettrait la ligne de l'identité
        // sortante dans le cache de la suivante. Le serveur a accepté
        // l'écriture, l'absence de ligne locale est observée par l'issue.
        onPassOutcome?.("abandoned");
        console.warn(
          `[pb-sync] update abandonné ${collectionName}/${id} — identité changée`,
        );
        return confirmed;
      }
      await table.put(confirmed);
      onPassOutcome?.("complete");
      console.log(`[pb-sync] update ${collectionName}/${id}`);
      return confirmed;
    } catch (err: any) {
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        throw toDomainWriteError(err, "update", collectionName, id);
      }
      if (err?.status === 404) {
        // 6. Un 404 au push est ambigu : record hard-deleted côté serveur, OU
        //    rejet de la règle d'update sur un record resté lisible (PB répond
        //    404 par leak-protection dans les deux cas). Le re-fetch tranche.
        try {
          await pb.collection(collectionName).getOne(id, { requestKey: null });
        } catch (refetchErr: any) {
          if (refetchErr?.status === 404) {
            // Record réellement supprimé : purge du miroir local (hard delete
            // partout, ADR 0006) — comportement conservé.
            await table.delete(id);
            throw new RecordDeletedError(id, collectionName);
          }
          throw refetchErr;
        }

        // Record toujours lisible : perte d'accès en *écriture* seulement.
        // Copie locale conservée (rollback au snapshot pré-écriture), erreur
        // typée sur le canal silencieux (ADR 0009 — canal par information) —
        // ni purge, ni toast.
        await table.put(current);
        console.warn(`[pb-sync] update WRITE-DENIED ${collectionName}/${id}`);
        throw new RecordWriteDeniedError(id, collectionName);
      }
      await table.put(current);
      console.warn(
        `[pb-sync] update ROLLBACK ${collectionName}/${id}`,
        err.message,
      );
      throw toDomainWriteError(err, "update", collectionName, id);
    }
  }

  // =====================================================================
  // CRUD — REMOVE (OPTIMISTIC WITH ROLLBACK)
  // =====================================================================

  /**
   * Removes a record. Deletes optimistically from Dexie, then from PocketBase.
   * Rolls back on failure.
   *
   * @param id - Record id
   */
  async function remove(id: string): Promise<void> {
    const mandate = captureIdentityMandate();
    const snapshot = await table.get(id);
    if (!snapshot) {
      throw new Error(
        `[pb-sync] Record ${id} not found in Dexie (${collectionName})`,
      );
    }

    try {
      // Optimistic delete
      await table.delete(id);

      // Push to PocketBase
      await pb.collection(collectionName).delete(id);

      if (!isMandateCurrent(mandate)) {
        // La suppression optimiste a déjà été emportée par la purge ; aucun
        // rollback ne doit la réinscrire.
        onPassOutcome?.("abandoned");
        return;
      }
      onPassOutcome?.("complete");
      console.log(`[pb-sync] remove ${collectionName}/${id}`);
    } catch (err: any) {
      if (!isMandateCurrent(mandate)) {
        onPassOutcome?.("abandoned");
        throw toDomainWriteError(err, "remove", collectionName, id);
      }
      if (err?.status === 404) {
        // Already deleted on server — consider it done
        await table.delete(id);
        onPassOutcome?.("complete");
        return;
      }
      // Rollback
      await table.put(snapshot);
      console.warn(
        `[pb-sync] remove ROLLBACK ${collectionName}/${id}`,
        err.message,
      );
      throw toDomainWriteError(err, "remove", collectionName, id);
    }
  }

  // =====================================================================
  // BATCH OPERATIONS
  // =====================================================================

  /**
   * Creates a batch builder for this collection, sent through the shared
   * atomic core: one `pb.createBatch()`, optimistic writes, rollback on
   * failure. Multi-collection callers use `createSyncBatch()`.
   */
  function createBatch(): CollectionBatch<T> {
    const ops: BatchOp[] = [];
    const tableFor = () => table as unknown as Table<PbDoc>;
    const append = appendBatchOps(collectionName, ops);

    const builder: CollectionBatch<T> = {
      create(data) {
        append.create(data);
        return builder;
      },
      upsert(data) {
        append.upsert(data);
        return builder;
      },
      update(id, data) {
        append.update(id, data);
        return builder;
      },
      delete(id) {
        append.delete(id);
        return builder;
      },

      async send(): Promise<BatchResult<T>> {
        const mandate = captureIdentityMandate();
        const records = await sendBatch(pb, ops, tableFor, {
          mandate,
          onPassOutcome,
        });
        return { records: records as T[] };
      },
    };

    return builder;
  }

  /**
   * Runs `send` chunk by chunk, accumulating what each successful chunk
   * confirmed. The first failing chunk throws `PartialBatchError` carrying
   * the previous chunks' confirmations — no compensation, they stay
   * committed server-side and in the Dexie mirror.
   */
  async function chunked<I, R>(
    items: I[],
    options: PbBulkOptions | undefined,
    send: (chunk: I[]) => Promise<R[]>,
  ): Promise<R[]> {
    const out: R[] = [];
    let offset = 0;
    for (const chunk of batchChunks(items, options?.batchSize)) {
      try {
        out.push(...(await send(chunk)));
      } catch (cause) {
        throw new PartialBatchError(out, offset, cause);
      }
      offset += chunk.length;
    }
    return out;
  }

  /**
   * Bulk create multiple records in batched requests. Chunks automatically
   * at `options.batchSize` (default `PB_BATCH_MAX_REQUESTS`). Rollback is
   * per chunk — chunks already sent before a failing one stay committed and
   * are reported through `PartialBatchError.committed`.
   *
   * A client id in an item is preserved (same keepId seam as `create`), so
   * a replayed bulk can carry its intent keys.
   */
  async function bulkCreate(
    items: (Omit<T, "id" | "created" | "updated"> & { id?: string })[],
    options?: PbBulkOptions,
  ): Promise<T[]> {
    return chunked(items, options, async (chunk) => {
      const b = createBatch();
      for (const item of chunk) b.create(item);
      return (await b.send()).records;
    });
  }

  /**
   * Bulk update multiple records in batched requests. Same chunking and
   * partial-commit semantics as `bulkCreate`.
   */
  async function bulkUpdate(
    items: { id: string; data: Partial<T> }[],
    options?: PbBulkOptions,
  ): Promise<T[]> {
    return chunked(items, options, async (chunk) => {
      const b = createBatch();
      for (const item of chunk) b.update(item.id, item.data);
      return (await b.send()).records;
    });
  }

  /**
   * Upserts a single record — sugar for a one-operation batch (the SDK has
   * no single-record upsert on RecordService, everything goes through
   * `pb.createBatch()`). The server updates when the body's id exists,
   * creates otherwise.
   */
  async function upsert(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): Promise<T> {
    const b = createBatch();
    b.upsert(data);
    const { records } = await b.send();
    return records[0];
  }

  /**
   * Bulk upsert multiple records in batched requests. Same chunking and
   * partial-commit semantics as `bulkCreate`.
   */
  async function bulkUpsert(
    items: (Omit<T, "id" | "created" | "updated"> & { id?: string })[],
    options?: PbBulkOptions,
  ): Promise<T[]> {
    return chunked(items, options, async (chunk) => {
      const b = createBatch();
      for (const item of chunk) b.upsert(item);
      return (await b.send()).records;
    });
  }

  /**
   * Bulk delete multiple records in batched requests. Same chunking and
   * partial-commit semantics as `bulkCreate`; on failure `committed` carries
   * the ids of the chunks already deleted.
   */
  async function bulkDelete(
    ids: string[],
    options?: PbBulkOptions,
  ): Promise<void> {
    await chunked(ids, options, async (chunk) => {
      const b = createBatch();
      for (const id of chunk) b.delete(id);
      await b.send();
      return chunk;
    });
  }

  // =====================================================================
  // CONVENIENCE QUERIES
  // =====================================================================

  /**
   * Paginated list from PocketBase (bypasses Dexie — use for admin/debug).
   * Results are NOT cached in Dexie.
   */
  async function list(params?: PbListOptions) {
    const resolvedFilter = resolveFilter(pb, params);
    return pb
      .collection(collectionName)
      .getList(params?.page ?? 1, params?.perPage ?? 30, {
        ...(resolvedFilter ? { filter: resolvedFilter } : {}),
        ...(params?.sort ? { sort: params.sort } : {}),
        ...(params?.fields ? { fields: params.fields } : {}),
        ...(params?.expand ? { expand: params.expand } : {}),
        ...(params?.query ? { query: params.query } : {}),
      });
  }

  /**
   * Fetch a single record by ID from PocketBase (bypasses Dexie).
   */
  async function view(id: string, params?: PbFetchOptions<T>): Promise<T> {
    const raw = await pb.collection(collectionName).getOne(id, {
      ...(params?.fields ? { fields: params.fields } : {}),
      ...(params?.expand ? { expand: params.expand } : {}),
      ...(params?.query ? { query: params.query } : {}),
    });
    return raw as unknown as T;
  }

  // =====================================================================
  // UTILITY
  // =====================================================================

  /** Returns the underlying Dexie table for direct queries / liveQuery. */
  function getTable(): Table<T> {
    return table;
  }

  /**
   * Clears the Dexie table for this collection plus its delta cursors in
   * `syncMeta`: scoped keys (`${name}:${scope}`) by prefix, the unscoped
   * key explicitly. The `:` suffix keeps `materiel` from matching
   * `materiel_loan:*` keys.
   *
   * Used on logout / force reload to prevent stale data from leaking
   * across users or events — the next sync performs a full fetch.
   */
  async function clearLocal(): Promise<void> {
    // SYNCHRONE, avant toute opération Dexie : une transaction d'écriture
    // déjà ouverte par un fetch gagne (sa purge suit), mais toute passe qui
    // ouvre son écriture ensuite voit le mandat révoqué et s'abandonne.
    armIdentityBarrier();
    await db.transaction("rw", [table, db.syncMeta], async () => {
      await table.clear();
      await db.syncMeta
        .where("collectionId")
        .startsWith(`${collectionName}:`)
        .delete();
      await db.syncMeta.delete(syncMetaKey());
    });
    console.log(`[pb-sync] clearLocal ${collectionName}`);
  }

  return {
    // Lifecycle
    initialFetch,
    revalidate,
    subscribe: subscribeToCollection,
    ensureSubscribed,
    unsubscribe,
    unsubscribeAll,
    isRegistered,
    isLive,
    lastError,

    // CRUD
    create,
    update,
    remove,

    // Batch
    createBatch,
    bulkCreate,
    bulkUpdate,
    bulkUpsert,
    bulkDelete,
    upsert,

    // Convenience queries
    list,
    view,

    // Utility
    getTable,
    /** Observateur de passe des chemins qui empruntent la collection (intents). */
    reportPassOutcome: (outcome) => onPassOutcome(outcome),
    get collectionName() {
      return collectionName;
    },
    clearLocal,
    resetCursor,
  };
}
