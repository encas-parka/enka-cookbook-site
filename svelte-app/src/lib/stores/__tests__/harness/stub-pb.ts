/**
 * Fake PocketBase SDK — transport-level stub for store/db-sync integration tests.
 *
 * Why mock the `pocketbase` module rather than `createSyncCollection`:
 * the tests then exercise the REAL pb-sync logic (delta fetch with the
 * `updated > {:since}` cursor, Dexie transactions, upsert, optimistic
 * writes, realtime handlers) — the same code path production uses, minus
 * the network. The fake keeps an in-memory record store per collection and
 * evaluates PB filter expressions against it, so delta-sync semantics are
 * faithful.
 *
 * Contract fidelity (PocketBase 0.41 / js-sdk 0.28):
 * - records are plain JSON objects: `PbDoc { id, created, updated }` + fields
 * - dates use the PB format `YYYY-MM-DD HH:mm:ss.SSSZ` (space, no `T` —
 *   never split on "T"); comparisons are LEXICAL (PB stores datetimes as
 *   TEXT in SQLite) — the fake evaluates `>`/`<` as string comparison,
 *   which is exactly what the real server does
 * - `pb.filter()` interpolates `{:var}` placeholders exactly like the real
 *   SDK: single-quoted strings (inner `'` escaped), bare numbers/booleans,
 *   `null` literal, Date → ISO-with-space inside single quotes
 * - `collection().subscribe()` resolves to an async unsubscribe; events are
 *   `{ action, record }` delivered to '*' and matching record-id topics
 * - relation fields declared via `defineRelations()` are validated on every
 *   write (single or batch): a non-empty value referencing no existing record
 *   of the target collection is rejected with 400 `validation_invalid_relation`,
 *   like the real server — undeclared collections accept any value; `seed()`
 *   and `putRecord()` stay raw (no validation, test-state manipulation)
 * - unique column groups declared via `defineUniqueIndexes()` are enforced on
 *   every write (single or batch): duplicating a tuple held by ANOTHER record
 *   is rejected with 400 `validation_not_unique` (field-scoped, last column
 *   of the group), like the real server — SQLite semantics (NULL never
 *   clashes, self excluded on update)
 *
 * Write guarantees (what a test may rely on):
 * - a batch executes every sub-request against shadow copies of the touched
 *   collections and commits only when ALL of them succeed: one failing
 *   sub-request (404, validation, injected) leaves the server untouched —
 *   this is the atomicity the write paths assert
 * - `failNextBatch()` / `failBatchAt()` inject that failure deterministically
 *   (one queued failure consumed per `send()`, zero-based indices) and answer
 *   the real wire envelope: `400 "Batch transaction failed."` with the inner
 *   error under `data.requests.N`
 * - `loseNextBatchResponse()` commits the batch then rejects like a dropped
 *   response (`status: 0`): the client cannot know whether the write landed
 *   and must re-read the server — the seam for lost-response reconciliation
 * - a create carrying an id that already exists is rejected with 400
 *   `validation_not_unique` on `id`: a client id behaves as an idempotency
 *   key, never absorbed as an update (that is what `upsert` is for)
 * - `defineRelations()` / `defineUniqueIndexes()` are opt-in: a collection
 *   with no declaration accepts any value, which is how weak references
 *   (text ids, `event_materiel.sourceMaterielId`) stay writable — the stub
 *   cannot read the real schema, declaring it is the test's job
 * - realtime: `collection().subscribe(topic, cb, { filter })` evaluates the
 *   filter AT EMIT against the record, reusing the lexical evaluator of
 *   `getFullList`/`getList` — an event is delivered only to subscribers whose
 *   filter matches it (and whose topic matches `*` or the record id); without
 *   a filter every event of the topic is delivered
 * - fetch control: `deferFetch(collection)` holds every `getFullList` of that
 *   collection until `release()`, and `fetchCalls(collection)` logs each
 *   departure (filter included) — the seam that proves a fetch queue's order
 *   and the purge ↔ slow-response race
 *
 * Not simulated (do not assert on these in the stub):
 * - network: latency, retries, offline transitions, request cancellation;
 * - SSE lifecycle: connection state (`pb.realtime.isConnected`),
 *   `onDisconnect`, automatic reconnection, the ~30min connection cap — tests
 *   of those mock the realtime modules instead;
 * - API rules and field-type validation beyond the opt-in relations/uniques
 *   (store tests simulate a rule by spying on `collection()`);
 * - the per-request envelope of a NATURAL batch failure: a 404 or validation
 *   error thrown inside a batch surfaces raw (no `data.requests.N` wrapping);
 *   injected failures do use the real envelope;
 * - file uploads, and response shaping (`fields`/`expand` are accepted and
 *   ignored).
 *
 * Usage in a test file:
 * ```ts
 * vi.mock("pocketbase", async () => {
 *   const { FakePocketBase } = await import("./harness/stub-pb");
 *   return { default: FakePocketBase };
 * });
 * import { currentFakePb } from "./harness/stub-pb";
 *
 * const fakePb = currentFakePb(); // instance created by $lib/db-sync/pb
 * fakePb.seed("products", [productRecord]);
 * fakePb.emit("products", "update", bumpedRecord);
 * ```
 *
 * Filter evaluator scope: parens, `&&`/`||`, `= != > >= < <= ~ !~` on a
 * single record. This covers every filter shape pb-sync emits
 * (`(eventId = '...') && updated > '...'`, raw `updated > '...'`).
 */

/** A record as PocketBase returns it: plain JSON with native system fields. */
export type PbRecord = Record<string, unknown> & {
  id: string;
  created: string;
  updated: string;
};

/** Format a Date (or date string) as a PocketBase datetime: `YYYY-MM-DD HH:mm:ss.SSSZ`. */
export function pbDate(d: Date | string = new Date()): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toISOString().replace("T", " ");
}

// =============================================================================
// FILTER INTERPOLATION — mirror of the js-sdk `pb.filter()`
// =============================================================================

function interpolateValue(value: unknown): string {
  switch (typeof value) {
    case "boolean":
    case "number":
      return String(value);
    case "string":
      return "'" + value.replace(/'/g, "\\'") + "'";
    default:
      if (value === null) return "null";
      if (value === undefined) return "null";
      if (value instanceof Date) {
        return "'" + value.toISOString().replace("T", " ") + "'";
      }
      return "'" + JSON.stringify(value).replace(/'/g, "\\'") + "'";
  }
}

function pbFilter(raw: string, vars?: Record<string, unknown>): string {
  if (!vars) return raw;
  let result = raw;
  for (const key of Object.keys(vars)) {
    result = result.replaceAll("{:" + key + "}", interpolateValue(vars[key]));
  }
  return result;
}

// =============================================================================
// FILTER EVALUATION — minimal PB expression engine over one record
// =============================================================================

type TokenType =
  "LPAREN" | "RPAREN" | "AND" | "OR" | "OP" | "IDENT" | "LITERAL";

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LPAREN", value: ch });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN", value: ch });
      i++;
      continue;
    }
    if (input.startsWith("&&", i)) {
      tokens.push({ type: "AND", value: "&&" });
      i += 2;
      continue;
    }
    if (input.startsWith("||", i)) {
      tokens.push({ type: "OR", value: "||" });
      i += 2;
      continue;
    }
    const twoCharOp = input.slice(i, i + 2);
    if (
      twoCharOp === ">=" ||
      twoCharOp === "<=" ||
      twoCharOp === "!=" ||
      twoCharOp === "!~"
    ) {
      tokens.push({ type: "OP", value: twoCharOp });
      i += 2;
      continue;
    }
    if (ch === "=" || ch === ">" || ch === "<" || ch === "~") {
      tokens.push({ type: "OP", value: ch });
      i++;
      continue;
    }
    if (ch === "'") {
      // Single-quoted string with backslash escapes (SDK interpolation form).
      let value = "";
      i++;
      while (i < input.length && input[i] !== "'") {
        if (input[i] === "\\" && i + 1 < input.length) {
          value += input[i + 1];
          i += 2;
        } else {
          value += input[i];
          i++;
        }
      }
      i++; // closing quote
      tokens.push({ type: "LITERAL", value });
      continue;
    }
    if (/[0-9-]/.test(ch) && /[0-9]/.test(ch)) {
      // Bare number (identifiers can't start with a digit)
      let value = "";
      while (i < input.length && /[0-9.eE+-]/.test(input[i])) {
        value += input[i];
        i++;
      }
      tokens.push({ type: "LITERAL", value });
      continue;
    }
    if (/[a-zA-Z_$@]/.test(ch)) {
      let value = "";
      while (i < input.length && /[a-zA-Z0-9_$.@:\\-]/.test(input[i])) {
        value += input[i];
        i++;
      }
      // pb.filter() writes bare `null` / `true` / `false` for these values
      if (value === "null" || value === "true" || value === "false") {
        tokens.push({ type: "LITERAL", value });
      } else {
        tokens.push({ type: "IDENT", value });
      }
      continue;
    }
    throw new Error(
      `[stub-pb] Unexpected character in filter at ${i}: '${ch}' in "${input}"`,
    );
  }
  return tokens;
}

/**
 * Resolve a field reference against a record. Dotted paths walk nested
 * objects; a missing path resolves to `undefined` (like a PB field that
 * isn't set).
 */
function resolveField(record: PbRecord, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = record;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function asComparable(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function compareValues(left: unknown, op: string, right: unknown): boolean {
  const l = asComparable(left);
  const r = asComparable(right);
  const bothNumeric =
    (typeof l === "number" || (l !== null && l !== "" && !isNaN(Number(l)))) &&
    (typeof r === "number" || (r !== null && r !== "" && !isNaN(Number(r))));

  switch (op) {
    case "=":
      if (bothNumeric) return Number(l) === Number(r);
      return (
        l === r ||
        (l === null && r === "null") ||
        (r === null && l === "null") ||
        // PB expands `field = ''` to (field = '' OR field IS NULL): an
        // unset field matches the empty-string literal.
        (l === null && r === "")
      );
    case "!=":
      return !compareValues(left, "=", right);
    case ">":
    case ">=":
    case "<":
    case "<=":
      // PB stores datetimes as TEXT — ordering is lexical (SQLite collation).
      if (bothNumeric) {
        const ln = Number(l);
        const rn = Number(r);
        return op === ">"
          ? ln > rn
          : op === ">="
            ? ln >= rn
            : op === "<"
              ? ln < rn
              : ln <= rn;
      }
      {
        const ls = l ?? "";
        const rs = r ?? "";
        return op === ">"
          ? ls > rs
          : op === ">="
            ? ls >= rs
            : op === "<"
              ? ls < rs
              : ls <= rs;
      }
    case "~":
    case "!~": {
      // PB `~` = case-insensitive LIKE (substring match)
      const ls = String(l ?? "");
      const rs = String(r ?? "");
      const contains = ls.toLowerCase().includes(rs.toLowerCase());
      return op === "~" ? contains : !contains;
    }
    default:
      throw new Error(`[stub-pb] Unknown operator: ${op}`);
  }
}

function evaluateFilter(filter: string, record: PbRecord): boolean {
  const tokens = tokenize(filter);
  let pos = 0;

  function parseOr(): boolean {
    let result = parseAnd();
    while (pos < tokens.length && tokens[pos].type === "OR") {
      pos++;
      result = parseAnd() || result;
    }
    return result;
  }

  function parseAnd(): boolean {
    let result = parseAtom();
    while (pos < tokens.length && tokens[pos].type === "AND") {
      pos++;
      result = parseAtom() && result;
    }
    return result;
  }

  function parseAtom(): boolean {
    if (tokens[pos].type === "LPAREN") {
      pos++;
      const result = parseOr();
      if (tokens[pos]?.type !== "RPAREN") {
        throw new Error(`[stub-pb] Missing ')' in filter: ${filter}`);
      }
      pos++;
      return result;
    }
    // comparison: operand op operand
    const leftTok = tokens[pos];
    const opTok = tokens[pos + 1];
    const rightTok = tokens[pos + 2];
    if (!leftTok || !opTok || opTok.type !== "OP" || !rightTok) {
      throw new Error(`[stub-pb] Malformed comparison in filter: ${filter}`);
    }
    pos += 3;
    const left =
      leftTok.type === "IDENT"
        ? resolveField(record, leftTok.value)
        : parseLiteral(leftTok);
    const right =
      rightTok.type === "IDENT"
        ? resolveField(record, rightTok.value)
        : parseLiteral(rightTok);
    return compareValues(left, opTok.value, right);
  }

  function parseLiteral(token: Token): unknown {
    if (token.value === "null") return null;
    if (token.value === "true") return true;
    if (token.value === "false") return false;
    if (!isNaN(Number(token.value)) && token.value.trim() !== "")
      return Number(token.value);
    return token.value;
  }

  const result = parseOr();
  if (pos !== tokens.length) {
    throw new Error(`[stub-pb] Trailing tokens in filter: ${filter}`);
  }
  return result;
}

function sortRecords(records: PbRecord[], sort: string): PbRecord[] {
  const fields = sort.split(",").map((f) => f.trim());
  return [...records].sort((a, b) => {
    for (const field of fields) {
      const desc = field.startsWith("-");
      const key = desc ? field.slice(1) : field;
      const av = asComparable(a[key]) ?? "";
      const bv = asComparable(b[key]) ?? "";
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      if (cmp !== 0) return desc ? -cmp : cmp;
    }
    return 0;
  });
}

// =============================================================================
// FAKE POCKETBASE CLIENT
// =============================================================================

interface FakeRequestError extends Error {
  status: number;
  response?: Record<string, unknown>;
}

function notFoundError(id: string): FakeRequestError {
  const err = new Error(
    `The requested resource wasn't found. id=${id}`,
  ) as FakeRequestError;
  err.status = 404;
  return err;
}

/** PB wire contract (measured, `scripts_dev/probe-t10-event-idempotency.ts`):
 * a create carrying an id that
 * already exists is rejected with 400 + a field error on `id` — this is what
 * makes a client-provided id usable as an idempotency key. */
function duplicateIdError(id: string): FakeRequestError {
  const err = new Error(
    `Failed to create record. id=${id}`,
  ) as FakeRequestError;
  err.status = 400;
  err.response = {
    code: 400,
    message: "Failed to create record.",
    data: {
      id: { code: "validation_not_unique", message: "Value must be unique." },
    },
  };
  return err;
}

// =============================================================================
// RECORD OPERATIONS — single semantic source for collection() and batch
// =============================================================================

/**
 * Résout le tableau de records d'une collection : le store vivant pour les
 * requêtes unitaires, l'ombre transactionnelle pour les ops d'un batch —
 * la validation relationnelle d'une op voit alors les ops antérieures du
 * même lot, comme chaque sous-requête du serveur voit l'état de sa
 * transaction.
 */
type RecordsView = (name: string) => PbRecord[];

interface WriteGuard {
  relations: Map<string, Map<string, string>>;
  uniques: Map<string, string[][]>;
  view: RecordsView;
}

function opCreate(
  guard: WriteGuard,
  name: string,
  data: Record<string, unknown>,
): PbRecord {
  validateWriteRelations(guard.relations, guard.view, name, data, "create");
  validateWriteUniques(
    guard.uniques,
    guard.view,
    name,
    data,
    undefined,
    "create",
  );
  const records = guard.view(name);
  if (data.id !== undefined && records.some((r) => r.id === data.id)) {
    throw duplicateIdError(data.id as string);
  }
  const now = pbDate();
  const record = {
    ...data,
    id: (data.id as string) ?? makeFakeId(),
    created: now,
    updated: now,
  } as PbRecord;
  records.push(record);
  return { ...record };
}

function opUpdate(
  guard: WriteGuard,
  name: string,
  id: string,
  data: Record<string, unknown>,
): PbRecord {
  validateWriteRelations(guard.relations, guard.view, name, data, "update");
  const records = guard.view(name);
  const idx = records.findIndex((r) => r.id === id);
  if (idx === -1) throw notFoundError(id);
  const updated = {
    ...records[idx],
    ...data,
    id,
    updated: pbDate(),
  } as PbRecord;
  validateWriteUniques(guard.uniques, guard.view, name, updated, id, "update");
  records[idx] = updated;
  return { ...updated };
}

function opDelete(records: PbRecord[], id: string): boolean {
  const idx = records.findIndex((r) => r.id === id);
  if (idx === -1) throw notFoundError(id);
  records.splice(idx, 1);
  return true;
}

/** PB batch upsert (wire contract: `PUT /records`) — executed as an update
 * when the body carries an id that already exists, as a create otherwise
 * (a client-provided id is preserved on the create leg). */
function opUpsert(
  guard: WriteGuard,
  name: string,
  data: Record<string, unknown>,
): PbRecord {
  if (data.id !== undefined && guard.view(name).some((r) => r.id === data.id)) {
    return opUpdate(guard, name, data.id as string, data);
  }
  return opCreate(guard, name, data);
}

/**
 * Valide les champs relation déclarés pour la collection (defineRelations) :
 * une valeur non vide qui ne référence aucun record existant de la collection
 * cible est rejetée — un patch sans le champ, ou qui le pose à null/"",
 * reste valide (clear de relation).
 */
function validateWriteRelations(
  relations: Map<string, Map<string, string>>,
  view: RecordsView,
  name: string,
  data: Record<string, unknown>,
  verb: "create" | "update",
): void {
  const fields = relations.get(name);
  if (!fields) return;
  for (const [field, targetCollection] of fields) {
    const value = data[field];
    if (value === null || value === undefined || value === "") continue;
    const targets = view(targetCollection);
    const known = (candidate: unknown) =>
      typeof candidate === "string" && targets.some((r) => r.id === candidate);
    const dangling = Array.isArray(value)
      ? value.some((v) => !known(v))
      : !known(value);
    if (dangling) throw invalidRelationError(field, verb);
  }
}

/** PB relation validation — a write carrying a value that references no
 * existing record of the target collection is rejected (400), which is what
 * makes a relation field unusable as a free-form pointer. */
function invalidRelationError(field: string, verb: string): FakeRequestError {
  const err = new Error(`Failed to ${verb} record.`) as FakeRequestError;
  err.status = 400;
  err.response = {
    code: 400,
    message: `Failed to ${verb} record.`,
    data: {
      [field]: {
        code: "validation_invalid_relation",
        message: "Invalid or missing relation.",
      },
    },
  };
  return err;
}

/**
 * Valide les index uniques déclarés pour la collection (defineUniqueIndexes) :
 * un tuple déjà porté par un AUTRE record est rejeté — sémantique SQLite
 * (NULL jamais en collision, "" collationne), self exclu sur update. L'erreur
 * est rapportée sur TOUTES les colonnes du groupe (shape mesuré 13-10 sur
 * instance réelle : un conflit (eventId, productName) porte
 * `validation_not_unique` sur eventId ET productName).
 */
function validateWriteUniques(
  uniques: Map<string, string[][]>,
  view: RecordsView,
  name: string,
  data: Record<string, unknown>,
  selfId: string | undefined,
  verb: "create" | "update",
): void {
  const groups = uniques.get(name);
  if (!groups) return;
  const tupleOf = (r: Record<string, unknown>, cols: string[]) =>
    cols.map((c) => r[c]);
  const hasNull = (tuple: unknown[]) =>
    tuple.some((v) => v === null || v === undefined);
  for (const cols of groups) {
    const tuple = tupleOf(data, cols);
    if (hasNull(tuple)) continue;
    const clash = view(name).some((r) => {
      if (selfId !== undefined && r.id === selfId) return false;
      const other = tupleOf(r, cols);
      return !hasNull(other) && other.every((v, i) => v === tuple[i]);
    });
    if (clash) throw notUniqueError(cols, verb);
  }
}

/**
 * PB unique index validation — a write duplicating a tuple held by another
 * record is rejected with 400 carrying `validation_not_unique` on EVERY
 * column of the group (measured wire shape, probe-t07 verdict C). The client
 * maps any non-`id` field error to its DuplicateProductNameError.
 */
function notUniqueError(fields: string[], verb: string): FakeRequestError {
  const err = new Error(`Failed to ${verb} record.`) as FakeRequestError;
  const data: Record<string, { code: string; message: string }> = {};
  for (const field of fields) {
    data[field] = {
      code: "validation_not_unique",
      message: "Value must be unique.",
    };
  }
  err.status = 400;
  err.response = {
    code: 400,
    message: `Failed to ${verb} record.`,
    data,
  };
  return err;
}

/** Resolve an injected failure to the index of the sub-request it must
 * abort; a spec that matches nothing is a test bug and throws loudly. */
function resolveBatchFailureIndex(
  requests: BatchOp[],
  target: FakeBatchFailureTarget,
): number {
  if ("at" in target) {
    if (target.at < 0 || target.at >= requests.length) {
      throw new Error(
        `[stub-pb] failNextBatch: { at: ${target.at} } is out of range (batch has ${requests.length} sub-request(s))`,
      );
    }
    return target.at;
  }
  const indexes = requests.flatMap((req, index) =>
    req.name === target.collection ? [index] : [],
  );
  if (target.index < 0 || target.index >= indexes.length) {
    throw new Error(
      `[stub-pb] failNextBatch: "${target.collection}" has no sub-request ${target.index} (${indexes.length} queued)`,
    );
  }
  return indexes[target.index];
}

/**
 * Batch failure envelope, as documented by the PB batch API: the outer request
 * answers 400 and the failing sub-request's error nests under `data.requests.N`
 * (keys are the zero-based request indices).
 */
function batchFailureError(
  index: number,
  options: FakeBatchFailureOptions,
): FakeRequestError {
  const status = options.status ?? 400;
  const message = options.message ?? "Failed to process request.";
  const err = new Error("Batch transaction failed.") as FakeRequestError;
  err.status = 400;
  err.response = {
    code: 400,
    message: "Batch transaction failed.",
    data: {
      requests: {
        [String(index)]: {
          code: "batch_request_failed",
          message: "Batch request failed.",
          response: { status, message, data: {} },
        },
      },
    },
  };
  return err;
}

/** Realtime payload, as delivered by the PB SSE channel. */
export interface FakeRealtimeEvent {
  action: "create" | "update" | "delete";
  record: PbRecord;
}

/** Options accepted by `collection().subscribe()` — `filter` is honored at
 * emit time, the response-shaping options are accepted and ignored. */
export interface FakeSubscribeOptions {
  filter?: string;
  expand?: string;
  fields?: string;
  query?: Record<string, string>;
}

type SubscribeCallback = (data: FakeRealtimeEvent) => void | Promise<void>;

interface Subscription {
  topic: string;
  cb: SubscribeCallback;
  filter?: string;
  /** Clé SDK (topic + suffixe d'options), forme lue par `unsubscribeByPrefix`. */
  key: string;
}

/** Encodage de clé du SDK, reproduit pour le retrait exact d'un lot refusé. */
function sdkSubscriptionKey(
  topic: string,
  options?: FakeSubscribeOptions,
): string {
  if (!options) return topic;
  const query: Record<string, string> = { ...(options.query ?? {}) };
  if (options.filter !== undefined) query.filter = options.filter;
  if (Object.keys(query).length === 0) return topic;
  return (
    topic +
    "?options=" +
    encodeURIComponent(JSON.stringify({ query, headers: undefined }))
  );
}

/**
 * Target of an injected batch failure, zero-based:
 * `{ at }` counts every queued sub-request, `{ collection, index }` counts
 * only the sub-requests sent to that collection.
 */
export type FakeBatchFailureTarget =
  { at: number } | { collection: string; index: number };

export interface FakeBatchFailureOptions {
  /** Inner per-request status (the outer batch envelope stays 400). */
  status?: number;
  /** Inner per-request message. */
  message?: string;
}

type BatchOp =
  | { kind: "create"; name: string; data: Record<string, unknown> }
  | {
      kind: "update";
      name: string;
      id: string;
      data: Record<string, unknown>;
    }
  | { kind: "upsert"; name: string; data: Record<string, unknown> }
  | { kind: "delete"; name: string; id: string };

export class FakePocketBase {
  baseUrl: string;
  /**
   * Miroir du réglage SDK `autoClearAuthStore` (défaut vrai côté SDK 0.29) :
   * `db-sync/pb` le désactive à la création du client. Les tests qui veulent
   * simuler le clear sur 401 lisent ce champ.
   */
  enableAutoClearAuthStore = true;
  #store = new Map<string, PbRecord[]>();
  #subs = new Map<string, Set<Subscription>>();
  #topicSubs = new Map<string, Set<(e: unknown) => void>>();
  #batchFailures: Array<{
    target: FakeBatchFailureTarget;
    options: FakeBatchFailureOptions;
  }> = [];
  /**
   * Lots dont la réponse doit être « perdue » : le lot committe côté serveur
   * puis `send()` rejette, comme une coupure réseau après le commit.
   */
  #lostBatchResponses = 0;
  /**
   * Barrières de fetch (`deferFetch`) : une entrée bloque tous les
   * `getFullList` de la collection jusqu'à `release()`. Sert à prouver
   * l'ordre d'une file de fetch et la course purge ↔ réponse lente.
   */
  #fetchGates = new Map<
    string,
    { promise: Promise<void>; release: () => void }
  >();
  /**
   * Pannes de fetch armées (`failNextFetch`) : chaque entrée rejette le
   * prochain `getFullList` de sa collection, dans l'ordre d'armement.
   */
  #fetchFailures = new Map<string, unknown[]>();
  /** Journal des `getFullList` servis, dans l'ordre d'appel (filtre inclus). */
  #fetchCalls = new Map<string, Array<{ filter?: string }>>();
  /** Compteur des `getOne` servis, par collection (seam de lecture ciblée). */
  #getOneCalls = new Map<string, number>();
  /**
   * Journal des appels `pb.send()` (routes custom), dans l'ordre d'appel.
   * Les tests y lisent le corps expédié ; la réponse du stub reste neutre.
   */
  readonly sendCalls: Array<{
    path: string;
    options?: { method?: string; body?: unknown };
  }> = [];

  // ===========================================================================
  // CUSTOM-TOPIC REALTIME — `pb.realtime.subscribe(topic, cb)` : topics hors
  // collections (ex. `user_${id}`), où les hooks JSVM poussent des payloads
  // libres. Le vrai SDK expose ce namespace sur le client lui-même ; le
  // callback reçoit le payload tel quel (objet ou chaîne JSON).
  // ===========================================================================
  realtime = {
    /** Le SDK tient l'état de la socket ; le stub la considère haute. */
    isConnected: true,
    onDisconnect: undefined as
      ((activeSubscriptions: string[]) => void) | undefined,
    subscribe: (
      topic: string,
      cb: (e: unknown) => void,
      options?: FakeSubscribeOptions,
    ): Promise<() => Promise<void>> => {
      // Topics de collection (`events/*`, `events/<id>`) : le vrai SDK les
      // normalise vers `realtime.subscribe` ; le stub les range dans la même
      // map que `collection(name).subscribe` pour que `emit()` les délivre.
      const slash = topic.indexOf("/");
      if (slash > 0) {
        const name = topic.slice(0, slash);
        const recordTopic = topic.slice(slash + 1).split("?")[0]!;
        // Délègue à la porte `collection(name).subscribe` : les tests qui
        // instrumentent cette porte (filtre, rejet, différé) voient aussi les
        // envois du superviseur, chemin réel du SDK.
        return this.collection(name).subscribe(
          recordTopic,
          cb as SubscribeCallback,
          options,
        );
      }
      let subs = this.#topicSubs.get(topic);
      if (!subs) {
        subs = new Set();
        this.#topicSubs.set(topic, subs);
      }
      subs.add(cb);
      return Promise.resolve(async () => {
        this.#topicSubs.get(topic)?.delete(cb);
      });
    },
    unsubscribeByPrefix: async (keyPrefix: string): Promise<void> => {
      for (const set of this.#subs.values()) {
        for (const entry of [...set]) {
          if (
            typeof entry.key === "string" &&
            entry.key.startsWith(keyPrefix)
          ) {
            set.delete(entry);
          }
        }
      }
      for (const topic of [...this.#topicSubs.keys()]) {
        if (topic.startsWith(keyPrefix)) this.#topicSubs.delete(topic);
      }
    },
  };

  /** Push a payload on a custom topic, like a JSVM hook would. */
  emitToTopic(topic: string, payload: unknown): void {
    const subs = this.#topicSubs.get(topic);
    if (!subs) return;
    for (const cb of [...subs]) cb(structuredClone(payload));
  }

  /**
   * Route custom : aucune réponse serveur simulée au-delà de l'enveloppe
   * neutre. Un envoi non intercepté reste visible dans `sendCalls` — il ne
   * passe pas silencieusement. L'enveloppe reprend les destinataires du body
   * en succès pour ne pas fabriquer un échec que le code prendrait au sérieux.
   */
  async send(
    path: string,
    options?: { method?: string; body?: unknown },
  ): Promise<{ success: true; results: Array<{ ok: true }> }> {
    this.sendCalls.push({ path, options });
    const body = options?.body as { recipients?: unknown[] } | undefined;
    const results = Array.isArray(body?.recipients)
      ? body.recipients.map(() => ({ ok: true as const }))
      : [];
    return { success: true, results };
  }

  /**
   * Fragment de schéma relationnel (defineRelations) : collection → champ →
   * collection cible. Survit à reset() — le schéma n'est pas des données.
   */
  relations = new Map<string, Map<string, string>>();
  /**
   * Fragment de schéma d'unicité (defineUniqueIndexes) : collection →
   * groupes de colonnes uniques. Survit à reset().
   */
  uniques = new Map<string, string[][]>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl ?? "http://localhost:8090";
    // The app ($lib/db-sync/pb) creates the client once at module load —
    // keep a handle so tests can reach the instance through currentFakePb().
    currentInstance = this;
  }

  /**
   * Déclare des champs relation : les écritures qui les portent valident la
   * cible comme le vrai serveur (400 `validation_invalid_relation` quand la
   * valeur ne référence aucun record existant de la collection cible). Une
   * collection sans déclaration accepte toute valeur ; idempotent.
   */
  defineRelations(spec: Record<string, Record<string, string>>): void {
    for (const [collectionName, fields] of Object.entries(spec)) {
      const map =
        this.relations.get(collectionName) ?? new Map<string, string>();
      for (const [field, target] of Object.entries(fields)) {
        map.set(field, target);
      }
      this.relations.set(collectionName, map);
    }
  }

  /**
   * Déclare des index uniques (groupes de colonnes) : les écritures qui
   * dupliquent un tuple porté par un autre record sont rejetées comme le
   * serveur (400 `validation_not_unique` sur la dernière colonne du groupe).
   * Une collection sans déclaration n'impose aucune unicité ; idempotent.
   */
  defineUniqueIndexes(spec: Record<string, string[][]>): void {
    for (const [collectionName, groups] of Object.entries(spec)) {
      const list = this.uniques.get(collectionName) ?? [];
      for (const group of groups) {
        if (!list.some((g) => g.join(",") === group.join(",")))
          list.push(group);
      }
      this.uniques.set(collectionName, list);
    }
  }

  /**
   * Session PB du client — miroir minimal de `authStore` (token/record/
   * isValid) : le préambule de refresh de l'orchestrateur lit le token, et
   * les tests peuvent piloter une expiration en écrivant `authStore.token`.
   * Vide par défaut (aucune session) ; les tests qui mockent `pb-auth`
   * n'ont pas besoin de le remplir.
   */
  authStore = {
    token: "",
    record: null as PbRecord | null,
    isValid: false,
    // Le SDK réel notifie `onChange` sur save/clear et sur l'event `storage`
    // cross-tab. Le miroir minimal expose maintenant ces trois méthodes pour
    // que les stores apps qui s'y abonnent (FavoritesStore) puissent être
    // importés par n'importe quel test sans plantage au chargement du module.
    save: (token: string, record: PbRecord | null) => {
      this.authStore.token = token;
      this.authStore.record = record;
      this.authStore.isValid = Boolean(token);
      for (const cb of [...this.#authListeners]) cb(token, record);
    },
    clear: () => {
      this.authStore.save("", null);
    },
    onChange: (cb: (token: string, record: PbRecord | null) => void) => {
      this.#authListeners.add(cb);
      return () => {
        this.#authListeners.delete(cb);
      };
    },
  };
  #authListeners = new Set<(token: string, record: PbRecord | null) => void>();

  /** Garde d'écriture : validation + vue sur le store (ou l'ombre d'un batch). */
  #writeGuard(shadow?: Map<string, PbRecord[]>): WriteGuard {
    return {
      relations: this.relations,
      uniques: this.uniques,
      view: (name) => shadow?.get(name) ?? this.records(name),
    };
  }

  /** Mirrors the real SDK filter interpolation. */
  filter(raw: string, vars?: Record<string, unknown>): string {
    return pbFilter(raw, vars);
  }

  /** Miroir de l'API SDK (0.29+) : opt-out du clear d'authStore sur 401. */
  autoClearAuthStore(enabled: boolean): this {
    this.enableAutoClearAuthStore = Boolean(enabled);
    return this;
  }

  collection(name: string) {
    const store = this;
    return {
      async getFullList(options?: {
        filter?: string;
        sort?: string;
        fields?: string;
        expand?: string;
        query?: Record<string, string>;
      }): Promise<PbRecord[]> {
        const calls = store.#fetchCalls.get(name) ?? [];
        calls.push({ filter: options?.filter });
        store.#fetchCalls.set(name, calls);
        const failures = store.#fetchFailures.get(name);
        if (failures && failures.length > 0) {
          throw failures.shift();
        }
        const gate = store.#fetchGates.get(name);
        if (gate) await gate.promise;
        let records = store.records(name);
        if (options?.filter) {
          records = records.filter((r) => evaluateFilter(options.filter!, r));
        }
        if (options?.sort) records = sortRecords(records, options.sort);
        // Return copies — like the JSON.parse of a real HTTP response.
        return records.map((r) => ({ ...r }));
      },

      async getOne(id: string): Promise<PbRecord> {
        store.#getOneCalls.set(name, (store.#getOneCalls.get(name) ?? 0) + 1);
        const record = store.records(name).find((r) => r.id === id);
        if (!record) throw notFoundError(id);
        return { ...record };
      },

      async getList(
        page = 1,
        perPage = 30,
        options?: { filter?: string; sort?: string },
      ): Promise<{
        page: number;
        perPage: number;
        totalItems: number;
        totalPages: number;
        items: PbRecord[];
      }> {
        let records = store.records(name);
        if (options?.filter) {
          records = records.filter((r) => evaluateFilter(options.filter!, r));
        }
        if (options?.sort) records = sortRecords(records, options.sort);
        const start = (page - 1) * perPage;
        const items = records
          .slice(start, start + perPage)
          .map((r) => ({ ...r }));
        return {
          page,
          perPage,
          totalItems: records.length,
          totalPages: Math.max(1, Math.ceil(records.length / perPage)),
          items,
        };
      },

      async create(data: Record<string, unknown>): Promise<PbRecord> {
        return opCreate(store.#writeGuard(), name, data);
      },

      async update(
        id: string,
        data: Record<string, unknown>,
      ): Promise<PbRecord> {
        return opUpdate(store.#writeGuard(), name, id, data);
      },

      async delete(id: string): Promise<boolean> {
        return opDelete(store.records(name), id);
      },

      async subscribe(
        topic: string,
        cb: SubscribeCallback,
        options?: FakeSubscribeOptions,
      ): Promise<() => Promise<void>> {
        return store.#subscribe(name, topic, cb, options);
      },
    };
  }

  /**
   * Enregistre un écouteur de collection, quelle que soit la porte d'entrée
   * (`collection(name).subscribe` ou `realtime.subscribe("name/topic")`).
   * La clé SDK permet le retrait exact d'un lot refusé.
   */
  #subscribe(
    name: string,
    topic: string,
    cb: SubscribeCallback,
    options?: FakeSubscribeOptions,
  ): Promise<() => Promise<void>> {
    const entry: Subscription = {
      topic,
      cb,
      filter: options?.filter,
      key: sdkSubscriptionKey(topic, options),
    };
    if (!this.#subs.has(name)) this.#subs.set(name, new Set());
    this.#subs.get(name)!.add(entry);
    return Promise.resolve(async () => {
      this.#subs.get(name)?.delete(entry);
    });
  }

  /**
   * Batch request builder — mirrors the real SDK `pb.createBatch()`:
   * requests are queued per collection (SubBatchService shape) and executed
   * in ONE transaction on send(). A failing sub-request aborts the whole
   * batch with nothing applied (the server wraps batch execution in a
   * transaction); send() resolves with the per-request results
   * (`{ status, body }`) or throws the failing request's error.
   */
  createBatch() {
    const store = this;
    const requests: BatchOp[] = [];

    return {
      collection(name: string) {
        return {
          create(data: Record<string, unknown> = {}): void {
            requests.push({ kind: "create", name, data });
          },
          update(id: string, data: Record<string, unknown> = {}): void {
            requests.push({ kind: "update", name, id, data });
          },
          upsert(data: Record<string, unknown> = {}): void {
            requests.push({ kind: "upsert", name, data });
          },
          delete(id: string): void {
            requests.push({ kind: "delete", name, id });
          },
        };
      },

      async send(): Promise<Array<{ status: number; body: unknown }>> {
        if (requests.length === 0) return [];
        // Transactional semantics: execute on shadow copies of every touched
        // collection, commit only if ALL sub-requests succeeded.
        const names = new Set(requests.map((r) => r.name));
        const shadow = new Map<string, PbRecord[]>();
        for (const batchName of names) {
          shadow.set(
            batchName,
            store.records(batchName).map((r) => ({ ...r })),
          );
        }
        const injected = store.#batchFailures.shift();
        const failureIndex = injected
          ? resolveBatchFailureIndex(requests, injected.target)
          : -1;
        const results: Array<{ status: number; body: unknown }> = [];
        const guard = store.#writeGuard(shadow);
        for (let index = 0; index < requests.length; index++) {
          if (index === failureIndex) {
            throw batchFailureError(index, injected!.options);
          }
          const req = requests[index];
          switch (req.kind) {
            case "create":
              results.push({
                status: 200,
                body: opCreate(guard, req.name, req.data),
              });
              break;
            case "update":
              results.push({
                status: 200,
                body: opUpdate(guard, req.name, req.id, req.data),
              });
              break;
            case "upsert":
              results.push({
                status: 200,
                body: opUpsert(guard, req.name, req.data),
              });
              break;
            case "delete":
              opDelete(guard.view(req.name), req.id);
              // PB delete answers 204 No Content
              results.push({ status: 204, body: null });
              break;
          }
        }
        // Commit (seed() deep-copies — live arrays swap atomically per collection)
        for (const [batchName, arr] of shadow) store.seed(batchName, arr);
        if (store.#lostBatchResponses > 0) {
          store.#lostBatchResponses--;
          const err = new Error(
            "Failed to connect to the PocketBase server.",
          ) as FakeRequestError;
          err.status = 0;
          err.response = { code: 0, message: err.message };
          throw err;
        }
        return results;
      },
    };
  }

  // ===========================================================================
  // TEST-FACING API — server state manipulation
  // ===========================================================================

  /** Raw (mutable) in-memory records of a collection. Handle with care. */
  records(name: string): PbRecord[] {
    if (!this.#store.has(name)) this.#store.set(name, []);
    return this.#store.get(name)!;
  }

  /** Replace the server-side records of a collection (deep-copied in).
   * Accepts app-level record types (Products, Purchases…) — PB records are
   * plain JSON objects, the harness only guarantees the PbDoc system fields
   * on what it hands back (see records()/getFullList). */
  seed(name: string, records: object[]): void {
    this.#store.set(
      name,
      records.map((r) => structuredClone(r) as PbRecord),
    );
  }

  /** Upsert a single record server-side (tests can pass an explicit `updated`). */
  putRecord(name: string, record: object): PbRecord {
    const records = this.records(name);
    const copy = structuredClone(record) as PbRecord;
    const idx = records.findIndex((r) => r.id === copy.id);
    if (idx === -1) records.push(copy);
    else records[idx] = copy;
    return copy;
  }

  /**
   * Deliver a realtime event, like the PB SSE channel would: only subscribers
   * whose topic matches (`*` or the record id) AND whose server-side filter
   * matches the record receive it.
   */
  emit(
    name: string,
    action: FakeRealtimeEvent["action"],
    record: object,
  ): void {
    const pbRecord = record as PbRecord;
    const payload: FakeRealtimeEvent = { action, record: { ...pbRecord } };
    const subs = this.#subs.get(name);
    if (!subs) return;
    for (const entry of [...subs]) {
      if (entry.topic !== "*" && entry.topic !== pbRecord.id) continue;
      if (entry.filter && !evaluateFilter(entry.filter, pbRecord)) continue;
      void entry.cb(payload);
    }
  }

  /**
   * Makes the NEXT `createBatch().send()` fail on one sub-request: the whole
   * batch is rolled back (nothing committed), like a failed server
   * transaction. One queued failure is consumed per `send()`; an out-of-range
   * target throws a harness error at send time rather than passing silently.
   *
   * Reachable from every test through `currentFakePb()` — store and component
   * tests use the same injection as the lib tests.
   */
  failNextBatch(
    target: FakeBatchFailureTarget,
    options: FakeBatchFailureOptions = {},
  ): void {
    this.#batchFailures.push({ target, options });
  }

  /** Sugar for `failNextBatch({ collection, index })`. */
  failBatchAt(
    collection: string,
    index: number,
    options: FakeBatchFailureOptions = {},
  ): void {
    this.failNextBatch({ collection, index }, options);
  }

  /**
   * Le prochain `createBatch().send()` **committe** toutes ses sous-requêtes
   * puis rejette comme une réponse perdue (coupure après le commit serveur).
   * Le client ignore donc si l'écriture a eu lieu et doit relire le serveur.
   * Une perte est consommée par `send()`.
   */
  loseNextBatchResponse(): void {
    this.#lostBatchResponses++;
  }

  /**
   * Arme un rejet du prochain `getFullList` de la collection : panne de
   * transport, requête annulée ou réponse d'erreur du SDK. Une entrée est
   * consommée par appel, dans l'ordre d'armement.
   */
  failNextFetch(collection: string, error: unknown): void {
    const queue = this.#fetchFailures.get(collection) ?? [];
    queue.push(error);
    this.#fetchFailures.set(collection, queue);
  }

  /**
   * Bloque les `getFullList` d'une collection jusqu'à `release()`. Le journal
   * des appels (`fetchCalls`) permet de prouver qu'une seconde requête n'est
   * pas partie pendant que la première était en vol.
   */
  deferFetch(collection: string): { release: () => void } {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#fetchGates.set(collection, { promise, release });
    return {
      release: () => {
        this.#fetchGates.delete(collection);
        release();
      },
    };
  }

  /** `getFullList` réellement partis pour cette collection, dans l'ordre. */
  fetchCalls(collection: string): ReadonlyArray<{ filter?: string }> {
    return [...(this.#fetchCalls.get(collection) ?? [])];
  }

  /** `getOne` servis pour cette collection. */
  getOneCalls(collection: string): number {
    return this.#getOneCalls.get(collection) ?? 0;
  }

  /** Wipe all server state, subscriptions and pending batch failures. */
  reset(): void {
    this.#store.clear();
    this.#subs.clear();
    this.#topicSubs.clear();
    this.#batchFailures = [];
    this.#lostBatchResponses = 0;
    this.#fetchFailures.clear();
    for (const gate of this.#fetchGates.values()) gate.release();
    this.#fetchGates.clear();
    this.#fetchCalls.clear();
    this.#getOneCalls.clear();
    this.sendCalls.length = 0;
    this.authStore.token = "";
    this.authStore.record = null;
    this.authStore.isValid = false;
  }
}

// PB random ids are 15 chars — same length keeps realistic cursors/sorting.
function makeFakeId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 15; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

let currentInstance: FakePocketBase | null = null;

/**
 * The FakePocketBase instance created by `$lib/db-sync/pb` (the app creates
 * it once at module load via `new PocketBase(PB_URL)`).
 */
export function currentFakePb(): FakePocketBase {
  if (!currentInstance) {
    throw new Error(
      "[stub-pb] No FakePocketBase instance yet — import the store under test (or `$lib/db-sync/pb`) before calling currentFakePb().",
    );
  }
  return currentInstance;
}
