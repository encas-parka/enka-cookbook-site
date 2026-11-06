# db-sync

Offline-first synchronization layer bridging **PocketBase** (remote) and **Dexie / IndexedDB** (local).

**Reading order.** Start with § Architecture — the layers, the session
lifecycle, and how the app plugs in. Then go to the section that owns the
question you have: transfer and cursors (`pb-collection`), session and identity
(registry + orchestrator), realtime (supervisor + adapter + wiring), or
observability (presence).

- [Architecture](#architecture) — layers, responsibilities, session lifecycle, app integration
- [Deployment prerequisites](#deployment-prerequisites) — the batch API must be enabled server-side
- [Session cursor invariant](#session-cursor-invariant) — full session fetch vs delta
- [Fetch write invariants (ADR 0008 §3-7)](#fetch-write-invariants-adr-0008-3-7) — what a fetch is allowed to write
- [Cache identity invariant](#cache-identity-invariant) — purge, generations, tombstones
- [Sync registry (ADR 0005)](#sync-registry-adr-0005) — who participates, with which data capabilities
- [Session orchestrator (ADR 0005)](#session-orchestrator-adr-0005) — start, resync, suspend, end
- [Create idempotency seam](#create-idempotency-seam) · [Upsert primitive](#upsert-primitive)
- Realtime: [supervisor](#realtime-supervisor-nucleus) · [transport adapter](#realtime-transport-adapter-pocketbase) · [session wiring](#session-realtime-wiring-session-realtimets) · [SDK conformance](#realtime-sdk-conformance-client-only)
- [Flow Diagrams](#flow-diagrams) — the four detailed sequences
- [Modules](#modules) — one line per file, grouped by responsibility
- [API Reference](#api-reference) · [Usage in the Project](#usage-in-the-project) · [Database Schema](#database-schema-aw-dbts) · [Error Handling](#error-handling)

## Architecture

`db-sync` is the single seam between the PocketBase server and the Svelte app.
A component never talks to PocketBase and never to IndexedDB: it **reads** from
a reactive view over Dexie, and **writes** through a sync collection. Everything
the layer promises follows from that split — the local cache is what the UI
renders, and the network only moves it forward.

Three consequences worth stating up front, because they shape every module
below:

1. **The cache is not a mirror of the last request; it is the working set.** A
   read never waits for the network, a write is visible before the server
   answers, and a failed write rolls back. That is why the layer owns cursors,
   tombstones and identity generations rather than leaving them to callers.
2. **Nothing here promises delivery.** PocketBase acknowledges a _batch_ of
   realtime topics (`204` for the whole list), never a single topic, and never
   proves that a server-side filter let an event through. So the realtime
   module publishes a **submission** verdict, not a liveness of each
   subscription (ADR 0011, § Realtime supervisor).
3. **One owner per concern.** Fetch queueing, identity purging, realtime
   declarations and the session lifecycle each live in exactly one module; the
   rest of the code asks that owner. The tests assert the ownership boundaries
   (architecture suite), so a new participant cannot quietly bypass them.

### The layers, and what each one owns

```mermaid
flowchart TD
    subgraph APP["Application — Svelte 5"]
        UI["pages & components"]
        STORES["stores<br/>one sync collection per domain"]
    end
    subgraph LIB["db-sync"]
        ENGINE["fetch engine<br/>createSyncCollection"]
        REG["session registry<br/>participants · scopes · data capabilities"]
        ORC["session orchestrator<br/>startSession · endSession · resync"]
        RT["realtime<br/>supervisor + transport adapter"]
        PRES["presence<br/>derived connectivity"]
    end
    CACHE[("Dexie / IndexedDB<br/>mirrors · tombstones · cursors")]
    PB[("PocketBase")]

    UI -->|"read"| CACHE
    UI -->|"write"| STORES
    STORES --> ENGINE
    ENGINE <-->|"delta fetch · upsert · batch"| PB
    ENGINE <--> CACHE
    RT <-->|"SSE: PB_CONNECT + topics"| PB
    RT -->|"apply records"| CACHE
    ORC --> REG
    ORC --> ENGINE
    ORC --> RT
    ENGINE --> PRES
    RT --> PRES
```

| Responsibility                                        | Lives in                                                                   | The invariant it is accountable for                                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Remote ↔ local transfer, ordering, cursors            | `pb-collection.ts` (`createSyncCollection`)                                | one FIFO queue per collection + scope; a delta never joins or cancels a full fetch; the cursor never goes backwards (ADR 0008 §1, §5) |
| Which cache rows a fetch may touch                    | `pb-collection.ts` + `reconcileFilter`                                     | a differential purge only removes rows the caller authorized (ADR 0008 §4)                                                            |
| Telling identities apart                              | collection generation (`clearLocal`) + orchestrator session generation     | a pass started before a purge writes nothing (ADR 0008 §2, ADR 0007)                                                                  |
| Deletions                                             | `deletions-channel.ts` + the Dexie `deletions` mirror                      | a tombstone is mirrored, then purges its target; replayed once, bounded retries (ADR 0006)                                            |
| What must be synced for the current session           | `registry.ts` + `register-sync-stores.ts`                                  | every participant declares its scopes and data capabilities, never realtime ones (ADR 0005)                                           |
| When a session starts, resyncs and ends               | `session-orchestrator.ts`                                                  | purge → cache → network, and realtime reset before the identity is erased (ADR 0005, ADR 0007)                                        |
| Realtime declarations and their fate                  | `realtime-supervisor.ts` + `realtime-transport.ts` + `session-realtime.ts` | one owner of declarations and calls; a batch is the unit of ack, rejection and cleanup (ADR 0011)                                     |
| What the UI is allowed to say about connectivity      | `presence.ts` (+ `presence-runtime.ts`)                                    | the status is a projection of dated observations, never the last pass's opinion (ADR 0007 §6, ADR 0009)                               |
| What a read or a write costs when the network is down | `read-observations.ts`, the optimistic write path                          | an observed transport failure is datable; a write rolls back instead of lying                                                         |

### The session lifecycle

Everything above is scoped to a session — one identity, one cache, one set of
declarations. The orchestrator runs that lifecycle; the app triggers it.

```mermaid
flowchart TD
    START(["app boot"]) --> AUTH{"valid token?"}
    AUTH -->|"no"| VIS["visitor<br/>public cache only · no SSE"]
    AUTH -->|"yes"| PURGE["purge identity if the marker differs"]
    VIS -->|"login"| PURGE
    PURGE --> CACHE["loadCache — liveQuery bridges + session declarations<br/>navigation cut point: the UI may navigate here"]
    CACHE --> NET["syncInitial — full session fetch (sessionCursor)"]
    NET --> REC["reconcile — one batch; acked or unacked"]
    REC --> LIVE(["live session"])
    LIVE -->|"login as another account"| PURGE
    LIVE -->|"logout"| END["endSession — park signals → withdraw declarations → purge → erase auth"]
    LIVE -->|"identity changed in another tab"| SUSP["suspend — signals and transport closed, cache kept"]
    END --> AUTH
    SUSP --> AUTH
```

Two details that the diagram hides and that bite when changed:

- the **navigation cut point** is `loadCache`, not the network: the UI never
  waits for a fetch to render another identity's cache (see § Usage in the
  Project, “the 3-phase pattern”);
- a **resync** (visibility change, `online`, SSE reconnect, `403` recovery) never
  re-arms declarations: it asks the supervisor to reconcile, and the declarations
  live for the whole session (ADR 0011).

### The three flows of one screen

```mermaid
flowchart LR
    UI["component"]
    DEX[("Dexie")]
    PB[("PocketBase")]
    COL["sync collection"]

    UI -->|"1. read"| DEX
    UI -->|"2. write"| COL
    COL -->|"optimistic + rollback"| DEX
    COL -->|"batch / upsert"| PB
    PB -->|"3. SSE event"| RT["supervisor → handler"]
    RT -->|"apply record"| DEX
    PB -->|"delta fetch"| COL
    COL -->|"upsert + cursor, same transaction"| DEX
```

The detailed sequences (delta fetch, realtime turn, optimistic CRUD, batch
atomicity) are in § Flow Diagrams. Their three shared rules:

- **the write path never trusts the server's answer alone** — the optimistic row
  is rolled back if the batch fails, and the echo that comes back through SSE or
  the next delta is idempotent;
- **the read path never trusts a single source** — a component renders Dexie,
  which is fed by both the fetch engine and the realtime handlers;
- **the realtime path is a hint, not a source of truth** — a missed event is
  caught by the next resync (session full fetch for grant-bound collections),
  never repaired by trusting the SSE alone.

### How the app plugs in

- `stores/register-sync-stores.ts` is imported **first** in `main.ts`: it
  declares every participant (id, scopes, data capabilities) before any session
  starts. A store that imports lazily is invisible to the orchestrator — the
  architecture suite fails on an unregistered collection.
- Each store owns one sync collection and drives it through the three phases
  (`loadCache` → `syncInitial` → `syncRevalidate`); the realtime declaration is
  created by that **data path**, never by a separate “setup realtime” call
  (ADR 0011).
- The app never calls PocketBase for synced data: writes go through the
  collection (optimistic + batch), reads go through the Dexie bridges.
- `GlobalState` owns the identity lifecycle and hands the orchestrator a status
  callback; `main.ts` wires the browser triggers (visibility, `pageshow`,
  `online`, SSE reconnect) to it.

### What this layer deliberately does not do

- **No reconnect logic of its own.** The SDK reconnects the single
  `EventSource` with its own backoff; the layer observes the connection and
  debounces a _stable_ loss (3 s) before showing a degraded status.
- **No per-collection realtime verdict.** One socket, one batch: a failure is
  global by construction.
- **No canary or heartbeat.** A delivery probe would need a server hook and
  would prove nothing an observer can see (ADR 0011, Alternatives).
- **No server settings negotiation.** The batch API must be enabled server-side
  (see § Deployment prerequisites); the client bound is a compile-time constant.

---

## Deployment prerequisites

The write paths run on PocketBase's **batch API** (`POST /api/batch`): one
HTTP request, one server transaction. A deployment must satisfy three settings
(_Dashboard > Settings > Application_, or the equivalent settings import),
otherwise the multi-record surface fails as a whole:

| Setting             | PocketBase default | Requirement                                                                                                                                                                                                                                        |
| ------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch.enabled`     | `false`            | Must be `true`. Disabled, the endpoint answers `403 Batch requests are not allowed.` — group purchases, invoice-group updates, todo series and everything routed through `createSyncBatch()` fail, with **no fallback** to single-record requests. |
| `batch.maxRequests` | `50`               | The client never exceeds `PB_BATCH_MAX_REQUESTS = 50` (`createSyncBatch` refuses a larger operation, `bulk*` split their chunks). A more permissive server is harmless; a server set **below** 50 requires lowering the constant at build time.    |
| `batch.timeout`     | `3` (seconds)      | The whole transaction — every sub-request and every hook it triggers — must finish within it. A timed-out batch rolls back entirely. Keep batches small and avoid slow hooks inside them.                                                          |

`batch.maxBodySize` also applies (≈128 MB fallback when unset); the sync layer
never sends files through a batch. There is no runtime probe: the settings API
is superuser-only, so the request bound is a compile-time constant, not a
negotiation with the server.

---

## Session cursor invariant

Collections whose authorization grant is **dynamic** (`events`, `teamdocs`,
`materiel`, `materiel_loan`) — and the public recipe catalogue, whose
deletions a visitor cannot read — do not let their delta cursor survive
across sessions; the policy lives IN the collection, via the `sessionCursor`
option of `createSyncCollection` (ADR
`docs/adr/0001-delta-sync-cursor-invalidation.md`):

- `initialFetch` (session start — boot, login, `forceRefresh`) always runs
  the full fetch: the persisted cursor is ignored, so everything missed
  while away is caught — mutations **and** authorization widenings (team
  join offline, invitations), which no timestamp can express.
- `revalidate` (intra-session catch-up — SSE gaps, reconnects) stays a pure
  delta while the last session full is fresh, and switches to the full
  fetch past the TTL fallback (`SESSION_FULL_SYNC_TTL_MS` by default;
  `sessionCursor: { ttlMs }` tunes it per collection) or when no full has
  succeeded in this page yet.
- `resetCursor` + `revalidate` (`resetCursorAndSync` on stores) repairs a
  known in-session grant widening (SSE `team_joined`, share-link join).

Every fetch of a collection + scope goes through one FIFO queue (ADR 0008
§1): `initialFetch`, `revalidate` and `resetCursor` of the same
`collection + scopeKey` are serialized, each call doing its own work in
order. A full therefore never joins (and never cancels) an in-flight delta,
and a cursor reset always runs after the pass it was queued behind — an
in-flight cursor write cannot undo it. `revalidate` decides full vs delta
when its turn comes, not when it was queued.

Identity is barred at the write point (ADR 0008 §2): `clearLocal()` bumps a
collection generation synchronously, before its first Dexie operation. A
fetch captures the generation before the network and re-checks it inside
the write transaction; a realtime delivery captures it on entry and
re-checks before writing. A purge in between means the pass writes nothing —
no row, no reconciliation purge, no cursor. This is distinct from the
orchestrator's session generation (ADR 0007), which abandons realtime
protocols of a superseded session before any fetch: the collection
generation is the last line, and it covers the fetches no session owns
(event-scoped initialisation, pages) as well.

The session full fetch of `events` is bounded by `epochFilter`
(`dateEnd >= now - 90 days`, empty dates included) — a bound that never
applies to incremental fetches. Cursor-aligned collections (`ingredients`
public, `products`/`purchases`/`event_materiel` scoped by `eventId`) keep
the plain delta: no `sessionCursor`, no stamp, no TTL — their cursor scope
already matches their grant. `recipes` is the deliberate exception: its
grant is public, its **deletions are not** (the `deletions` channel is
auth-scoped). A visitor therefore never receives a recipe deletion in
realtime; the session full — boot, then the 24 h TTL — is the catch-up. A
deletion that happens during a long visitor session stays in cache until
the TTL expires or the next boot.

---

## Fetch write invariants (ADR 0008 §3-7)

Every write into a mirror goes through the same rules, in the fetch
transaction **and** in the realtime handler:

- **Conditional upsert** — a record strictly older than the local copy is
  skipped (`existing.updated > incoming.updated`). Equality IS written: the
  `updated >= since` boundary replay stays idempotent, so a mutation at the
  exact cursor timestamp is never lost. Exception: a local `_rev` marks an
  optimistic write the server has not confirmed yet — an equal-`updated`
  response keeps the local fields instead of restoring the server ones, while
  the cursor still advances (ADR 0009 §3).
- **Tombstone precedence** — the ids of the local `deletions` mirror
  (`targetCollection === <collection>`) are read at write time and never
  re-inserted: a response captured before a delete cannot resurrect the row.
  A live tombstone is mirrored before its target is purged, so an in-flight
  fetch sees it too; a tombstone committed after the transaction started is
  applied by the drain after the commit (Dexie serialises).
- **Monotone cursor** — `max(stored, capToClientClock(maxUpdated(records)))`,
  computed inside the write transaction with the stored value read there. A
  pass never lowers the cursor; `resetCursor` and `clearLocal` remain
  deletions. Consequence: an inherited cursor above the current clock is no
  longer healed by a fetch. The way out is the collection primitive
  `resetCursor(scopeKey?)`, surfaced through the registry's
  `resetCursorAndSync` capability for `events`, `teamdocs` and `materiel` /
  `materiel_loan` (`teams` runs a full instead); `products`, `purchases`,
  `recipes` and the event-scoped collections have no targeted reset — their
  recovery is an identity purge (`clearLocal`).
- **Reconciliation perimeter** — a differential purge only removes local rows
  absent from the response **and** authorised by the caller's
  `reconcileFilter` (and `scopeKey`/`reconcileExclude`). A bounded fetch must
  declare the same bound as its `epochFilter`: `EventsStore` shares one
  `floor` between both, so an event outside the 90-day window survives a
  session pass.
- **Resync trigger replay** — a trigger arriving during a pass is remembered
  (latest reason, `forceReconnect` OR-ed) and replayed once when the pass
  ends; a trigger arriving during the replay is dropped with a log (two
  passes max, no `PB_CONNECT` loop).

---

## Cache identity invariant

The local cache (private tables + `syncMeta` cursors) belongs to **exactly one
identity**. The owner is recorded in `localStorage` (`enka-cache-owner`, written
by `GlobalState.#purgePrivateCaches` only after a successful purge).

Every identity transition — boot, login, logout, register — runs
`GlobalState.#ensureCacheForIdentity` (serialized, idempotent, driven by the
`onAuthChange` watcher plus explicit boot/login calls): when the observed
identity differs from the marker, private stores are purged via their
`purgeLocal()` when available: each participant closes its delivery path
BEFORE clearing its tables (a delivery already in flight cannot land in the
cache), then clears table + cursors. Session declarations themselves are
withdrawn by `resetSessionRealtime` (see Session realtime wiring); the
liveQuery bridges stay alive — the next `setupRealtime` re-opens the path. `recipes` is public
and never purged. `ProductsStore` exposes only `softReset()` (no
`purgeLocal()`), so it is reset via that path instead.

Why it matters: a cache inherited from another session (tab closed without
logout, expired token) leaves a stale delta cursor — the next `syncInitial`
fetches `updated >= staleCursor` (mute) and the full-fetch fallback is blocked
because `localCount > 0`. Data would never load without a manual reload.
Cursors are per-collection keys in `syncMeta`; only `clearLocal()` removes
them — never treat a cursor as identity-independent.

---

## Sync registry (ADR 0005)

Every sync participant declares **once** — at singleton instantiation — its
**data** capabilities (`loadCache`, `syncInitial`, `syncRevalidate`,
`purgeLocal`, `resetCursorAndSync`) and its scope (`auth-scoped` / `public` /
`event-scoped`). Realtime is NOT part of this contract: the session's
declarations live at their single owner, `session-realtime.ts` around the
`RealtimeSupervisor` nucleus (ADR 0011). A participant that owns a realtime
surface arms it from its own data path (`loadCache` for a session scope,
`setupRealtime`/`subscribe` for a page-opened scope); the registry is queried
for session phases and identity purge only. The registry lives in
`registry.ts`; the barrel exports `syncRegistry`, `registeredCollectionNames()`
and the `SyncParticipant` / `SyncScope` types.

- Stores self-register in their constructor, **wrapping their existing
  methods** — no rewrite. Stores driving two collections register two
  participants sharing the same methods (`materiel` + `materiel_loan`,
  `products` + `purchases`, `ingredients` + `categories`). `register` is
  idempotent by id (re-registering replaces).
- Non-collection participants are declared from `GlobalState`:
  `joinLinks-cache` (purgeLocal only) and `user-topics` (its `loadCache`
  declares the `user_*` topic — the data path of the session, like a
  collection). The lib's `deletions-channel` declares the session topic
  `deletions/*` from its `loadCache`/`setupRealtime`.
- `teams` is a participant WITHOUT a declared collection: it is synced by
  hand in `NativeTeamsStore` (no `createSyncCollection`). Its SSE is a
  session declaration (`teams/*`, see below); the manual full fetch and the
  enriched `nativeTeams` table stay outside the fetch engine (tracked debt).
- `createSyncCollection` declares the collection name to the registry at
  creation (`registeredCollectionNames()`). The architecture tests
  (`__tests__/architecture.test.ts`) enforce completeness — a new collection
  without a store participant fails THERE, not in prod — a participant with
  an incoherent data contract (`syncInitial` without `syncRevalidate`, or no
  data capability at all) fails there too, and the dependency
  rule (no `$lib/stores|services|routes|components` import in `db-sync/**`,
  zero exception since the SSE signal inversion into the adapter). The
  completeness test imports ONLY the app-side bootstrap module
  (`stores/register-sync-stores.ts`) and asserts registry **equality** with
  the expected inventory: a store missing from the bootstrap is as red as a
  collection without participant.

**Bascule landed**: boot, login, resync, identity purge and the
`team_joined` cursor reset all iterate registry queries — no named store
list survives in `App.svelte` / `GlobalState` / `main.ts`. Registration
must happen BEFORE `startSession`: pages lazy-import the stores, so the app
evaluates them eagerly from ONE deterministic entry — the bootstrap module
`stores/register-sync-stores.ts`, imported first by `main.ts` (order
matters: the MaterielStore ⇄ EventMaterielStore import cycle only resolves
from this entry point; a graph that evaluates `GlobalState` first silently
skips both modules).

---

## Session orchestrator (ADR 0005)

`session-orchestrator.ts` drives the session lifecycle from registry
queries — one code path for boot and login. The lib never learns the
identity: `isAuthenticated()`, `isStale` and the auth handlers come from the
wiring (`GlobalState`), the status flows out through `onStatus` (the app
wires display), and `ensureRealtimeSignals` opens the session transport
(`openSessionRealtime`) without the lib importing `$lib/stores`.

The orchestrator also owns the pass verdict: `lastSyncAt` holds the timestamp
of the last COMPLETE network pass and `lastOutcome` its verdict. `onSyncPass`
reports both to the app (`SyncFreshnessStore` → `SyncFreshnessBanner`); an
`incomplete` pass marks the cache stale without replacing content, while
`refused` and `forbidden` leave freshness untouched (the re-auth modal and
the status bar carry those). `endSession` clears both.

The banner itself follows the LAST observation, pass or read: every `runFetch`
outcome crosses `read-observations` (ADR 0009 §6), and `main.ts` subscribes the
freshness store to it — a transport failure lifts the banner, a successful read
(network phase done, local apply included) clears it. The displayed timestamp
stays the last COMPLETE pass; a page read never advances it. The orchestrator
writes its pass verdict after `allSettled`, so that verdict wins over
intermediate read successes; a read observed after the pass describes a newer
screen. The health
probe emits no read observation (it proves reachability, not freshness): the
status badge can go silent while the banner stays up, and that is not a
contradiction.

This section is the lib's API contract. The app-side call order — who purges
and loads the cache before `startSession`, how boot differs from login, the
resync thresholds and the status writers — is documented in
`docs/flux-session.md`.

- `startSession({ userId }, isStale)` — proactive auth preamble
  (`refreshAuthToken` when the token enters the 7-day margin), then
  `ensureRealtimeSignals()` (authenticated sessions only, before any store
  subscription), then network phase (`syncInitial` of every non-event-scoped
  participant; public-only for a visitor). Realtime declarations are created
  by the participants' DATA path (`loadCache`, run before this pass by the
  app-side local phase), **success or failure** of the network phase (C3
  symmetry: the SSE armed after a failed fetch will carry the next resync's
  data). The orchestrator does not arm participants: the transport has ONE
  entry point, `reconcileSessionRealtime()` — the supervisor batches the
  declared set, a pending submission is not a degraded stream. Returns the
  network outcome (`false` = incomplete session, offline mode — not an auth
  error). `isStale` discards a session replaced mid-flight without
  reconciling or writing a status. A server refusal on the refresh or a phase
  fetch aborts the pass and calls `onAuthError` — the app writes `expired`
  and opens the blocking re-auth modal. Classification is per operation
  (ADR 0007 §7): `401` anywhere, `400` only on `authRefresh` (or
  `response.code === 401`); a `400` validation elsewhere yields `incomplete`,
  and `403`/`404` yield `forbidden` — no status, no modal, the declared lot
  still reconciled (background sync never interrupts the user);
  `status === 0` is a network failure, never a refusal.
- `endSession()` — the lifecycle is owned here (ADR 0007 §1, amended):
  `closeSessionRealtime()` (status `null`, `PB_CONNECT` put away) →
  `resetSessionRealtime("logout")` → `purgeIdentity()`. There is no
  `pb.realtime.unsubscribe()`: once the SDK map is empty the SDK closes the
  EventSource itself. Each `purgeLocal`
  unsubscribes BEFORE clearing its tables, so a delivery already in flight
  cannot land in the cache. The session reset withdraws every declaration
  (public/page-scoped ones included); a collection's app-side map prunes
  entries whose declaration no longer exists, so the next session's data
  path re-declares them. Auth erasure stays app-side and runs AFTER
  `endSession`.
- `suspend()` / `isSuspended` — freezes a session when another tab changes
  identity in the same browser profile (ADR 0007 §8): cancels the pending
  resync, closes the SSE signal and withdraws the declarations, WITHOUT
  purging. `startSession`, `performResync`, `#scheduleResync` and the
  recovery listener become no-ops while suspended.
  The guarantee is scoped to what the orchestrator owns: page-triggered and
  already in-flight fetches are covered by the fetch generation barrier of
  ADR 0008 §2, not by this flag. Idempotent; `endSession` lifts it (the next
  login starts clean).
- recovery — a `403` `isSameAuth` is seen by the supervisor as the outcome of
  a batch (the session hub designates it to the orchestrator). The recovery is
  ONE sequence: `reset("auth-mismatch")` — declarations kept, withdrawn from
  the transport — then **socket recycling** (`recycleSocket`: SDK map wiped,
  `disconnect()` clears `clientId`, `PB_CONNECT` re-armed) and the replay.
  Without a fresh `clientId` the server would refuse the replay again (the
  auth is bound to the socket). The
  recovery writes **no status**: a dedicated observation resync
  (`reason: "realtime-recovery"`) writes `connected` or
  `realtime-unavailable`. One recovery per session; a second `403` only logs
  and schedules nothing — no retry loop. Same-identity token refreshes never
  produce a 403 (`isSameAuth` compares `Id` + collection).
- transport failure — the batch promise rejects; declarations stay `submitted`
  (pending is not dead) and the SDK re-submits its map on the next connection,
  where `onConnect` reconciles once. There is no retry loop of its own.
- `resync` — trigger mechanics (`notifyVisibilityChange` /
  `notifyPageShow` / `notifyOnline` / `notifySseReconnect` /
  `notifyAuthSafety` wired in `main.ts`: 500 ms debounce, 30 s threshold)
  and `performResync`: proactive auth preamble, then an idempotent
  `ensureRealtimeSignals()` (a boot/login whose `PB_CONNECT` subscription
  failed is repaired by the first network/visibility trigger), then
  `syncRevalidate` of every participant (visitor: public only), then the
  verdict is read from the supervisor and ONE `reconcile()` replays the
  declared set (no participant is re-armed: declarations live for the
  session). A trigger arriving during a pass is remembered and replayed
  ONCE when the pass ends (latest reason, `forceReconnect` OR-ed); a trigger
  arriving during the replay is dropped with a log — two passes maximum, no
  `PB_CONNECT` loop (ADR 0008 §7).
- `purgeIdentity()` — iterates `withCapability("purgeLocal")`; public
  participants (recipes, catalogs) never declare it and are never purged.

Status contract — the lib reports **observations**, `presence.ts` owns the
display state and `StatusBarStore` only projects it. The orchestrator reports
`unreachable` on a failed resync or session network phase, `realtime-unavailable`
when a network phase succeeds while the supervisor is not live (socket down,
or a declaration refused), and `connected` ONLY on a complete resync AND a
live stream — a declaration submitted or queued during an in-flight batch
counts as pending, not dead; `forbidden` (`403`/`404`) reports nothing. The SSE signals
report the transport itself: `up` on every `PB_CONNECT` (including the first),
`down` after the 3 s loss debounce, `null` when the session closes. `expired` comes from the
app wiring of `onAuthError` (401 anywhere, 400 on `authRefresh`) and from any
401 response.

A **transport failure** on an app read is also an observation: `runFetch`
reports it through the `read-observations` seam (`status 0` or `TypeError`;
never an abort, a bare local error or a 4xx/5xx) and the `main.ts` wiring turns
it into `recordTransportFailure()`. A page read that fails with the server down
therefore lights `unreachable` — and arms the health probe — without waiting
for an orchestrator pass. A successful read (`ok`, emitted after the network
phase and the local apply, when there is one) is not replayed to presence:
`afterSend` already observed the response.

Limit: one-off reads that bypass `runFetch` (`NativeTeamsStore`
`getFullList`/`getOne`, `pb-invitations`, `pb-locks`) emit nothing — their
transport failures stay invisible to the badge.

The derived display status follows `expired > offline > unreachable >
realtime-down`, and "connected" stays silent. A positive proof refutes the
degradation it contradicts: `PB_CONNECT` clears `unreachable` AND
`realtime-down`, a 2xx response clears `unreachable` alone; `403`/`404`,
`5xx` and aborted requests change nothing. While `unreachable`, the app runtime
probes `pb.health.check()` every 15 s (never offline, never without a session,
stopped as soon as an observation refutes it); `realtime-down` is never probed —
SSE reconnection belongs to the SDK. The `online` handoff invalidates the
pre-outage HTTP/SSE evidence: the previous status is not redisplayed, the state
stays silent until the first new observation. `isLive()` treats an in-flight
initial submit as live (pending, not dead); only a rejection removes the entry
from the map and makes the declaration dead.

---

## Create idempotency seam

`create()` passes a client-provided `id` through to PocketBase (`keepId`), and
PocketBase **preserves** it (format: exactly 15 chars of `[a-z0-9]`) and
**rejects a second create carrying the same id** with `400
validation_not_unique` on the `id` field (measured on PB 0.37.5, not re-measured on 0.41.1). A client id
is therefore an idempotency key: after an ambiguous failure (request sent,
response lost), resubmitting with the SAME key can never duplicate — the
record already created is read back under the key (`view()`) and mirrored to
Dexie, while a key the server has never seen proves the failure was real and
the original error is rethrown.

**Shared gesture** (`$lib/db-sync/intent-key`): every create path goes
through `createWithIntent(target, data, key, { accept? })`. It sends the key
as the record id, and on failure reads the record back under the key
(`view`) — returning and mirroring it when it exists, rethrowing the original
error when the server has never seen the key (404). `accept` guards against a
key collision returning a foreign record. Batch paths use `reconcileIntents`
(all keys found or nothing, matching the server transaction).

The key lifecycle belongs to the screen, not the store: `new IntentKey(scope,
{ persist })`, with the target in the scope whenever the screen is bound to an
event, a team or an invoice (`group-purchase:<eventId>`). `key(slot)`
generates on first use and reuses afterwards. A slot means a **line
identity**, never a position: `intentSlot(target, identity)` and
`intentSlots(target, identities)` namespace the key by the target and derive
it from the line's stable identity (product + unit + quantity, task moment +
title), with an occurrence rank only for strictly identical lines. Reordering
or removing other lines therefore keeps the remaining keys, and another event
can never replay a previous event's keys. `persist: true` stores the key in
`sessionStorage` so a costly flow (purchases, loans) survives a reload, while
anodine flows keep it in memory; the in-memory map is also the write-through
fallback when `sessionStorage` is present but a write fails (quota, private
mode). `clear()` wipes the scope on success; `clearPersistedIntentKeys()` runs
on logout to avoid replaying a previous identity's intention. No automatic
replay: the user resubmits.

A replay **pre-filters Dexie with the same `accept` predicate** as the
reconciliation: a cached row whose target does not match is neither counted
as committed nor treated as reusable, and is sent again under its key (a real
foreign record makes that create fail loudly instead of silently dropping the
line).

`newPbId()` from `$lib/utils/pb-id` is re-exported by the intent module.
Reference: `EventsStore.createEventWithTeams(data, teamIds, submissionKey)`.

Why it matters: nothing else protects against duplication on a flaky
connection — there is no offline replay queue (`create` is server-first:
throw on failure, nothing persisted) and no SDK retry; only the user's manual
resubmission after an error toast can duplicate, and this seam closes it.

---

## Upsert primitive

`upsert()` (unit sugar), `bulkUpsert(items)` and `createBatch().upsert(data)`
expose the **PocketBase native upsert** (`PUT /api/collections/{name}/records`,
registered through `pb.createBatch()`): the server executes the request as an
**update when the body carries an id that already exists**, as a **create
otherwise**. Use it when the caller cannot know whether the record is already
on the server — the primitive tranches both ways.

- The SDK has **no single-record upsert on `RecordService`** (0.26.x) —
  everything goes through a batch; the unit sugar is a one-operation batch.
- A client-provided id is preserved (same `keepId` seam as `create`), so an
  upsert replayed after an ambiguous failure can never duplicate.
- `created`/`updated` are stripped from the body (`keepId=true` strip) — the
  server owns the timestamps on both legs.
- Local mirror: rows with an id are written optimistically (patch on an
  existing row, plain put otherwise), bumping their local `_rev` too; the
  confirmed `bulkPut` after `send()` replaces them with the server state.
  Id-less upserts mirror only from the confirmation.
- Rollback on batch failure: snapshots of pre-existing rows are restored, and
  the rows an optimistic upsert **created** (no pre-batch snapshot) are
  deleted — a failed batch leaves no orphan line behind.
- Materializing a **virtual record** (semantic id like `cannelle_qq9ziy9kpw`)
  rides the create leg: since the products/locks id relaxation (min 11-12,
  `^[a-z0-9_-]+$`), a well-formed semantic id is admissible, so the first
  write of a virtual product is an upsert carrying its own id — needs and
  product share the id from birth, the id-equality merge never sees an entry
  disappear. `ProductsStore.#ensureSyncedProduct` is that path; a malformed
  id (too short, bad pattern) still lands 400 on the create leg.

---

## Realtime supervisor (nucleus)

`realtime-supervisor.ts` owns the session's realtime declarations and the
batch submissions to the transport. It knows neither PocketBase nor Svelte nor
Dexie: declarations carry an opaque `topic`, and the only dependency is an
injected **four-member port plus one optional capability** —
`submit(declarations)`, `withdraw(keys)`, `connected` (read),
`onConnect(listener)` (returns a disposer), and `recycle?()` reserved for
`reset("auth-mismatch")` (fresh socket identity). No module-level
state, no singleton: the wiring creates the instance. The architecture test
asserts that purity (`no import`, no module-level state), which keeps the
module extractable as-is.

An individual declaration moves `declared` → `submitted` (in flight) → `acked`
or `unacked`. `reconcile()` submits the WHOLE set as one batch; two concurrent
calls share that batch, and only a `declare()` added or retargetted while it is
in flight marks a second batch, run at the end of the first. Redeclaring the
same target (same `topic` and `filter`) replaces the handler without changing
the state or scheduling a batch. A `reset(reason)` bumps a generation and
discards any still-in-flight outcome: `logout`/`identity` empty the set and
withdraw its keys, `auth-mismatch` keeps the set, rewinds every declaration to
`declared`, withdraws the keys, calls the optional `recycle()` (fresh socket
identity) and replays; any other reason throws.

The outcome semantics are the port's contract, and they are deliberately
distinct:

- `submit` **resolves** `{status:"rejected"}` — the protocol refused the batch
  (e.g. an identity `403`). Its declarations become `unacked` with `lastError`
  set, waiting for an explicit replay (`reset("auth-mismatch")`);
- `submit` **rejects** — the transport failed. Its declarations stay
  `submitted`, never `unacked` ("pending is not dead", ADR 0007 §3), while
  `lastError` still carries the cause for `diagnostics()`. The in-flight slot
  is released, so a later `reconcile()` retries.

`live` is a **submission** verdict, not a delivery promise: socket up AND every
declaration `acked` or `submitted` (an empty set is live as soon as the socket
is up). An accepted batch proves the transport took the set, not that a
server-side filter will let each event through. `onEvent` handlers ride on
declarations but the nucleus never invokes them — delivery belongs to the
adapter. `onConnect` is the only lifecycle signal in the port: a reconnection
triggers `reconcile()`. There is no `onDisconnect`; the adapter reads the SDK's
own property and debounces it.

## Realtime transport adapter (PocketBase)

`realtime-transport.ts` implements the four-member port (plus `recycle()` for
the auth-mismatch socket refresh) over the real SDK. It
is the only file of the pair allowed to import `pocketbase`; the nucleus stays
pure. Conventions that outlive the ticket:

- **Topic translation.** A declaration's `topic` is opaque to the nucleus.
  For collections the caller passes `<collection>/<record|*>` already; the
  adapter appends the SDK's options suffix itself:
  `?options=<encodeURIComponent(JSON.stringify({query: {…query, filter},
headers: undefined}))>`, copied from the SDK encoder. `sdkTopicFor()` is that
  key — the SDK map key, the POST body entry, and the identity used to compare
  two declarations. With no `filter` and no `query`, no suffix is added (the
  historical `pb.collection().subscribe(..., {})` shape adds an empty
  `?options=%7B%22query%22%3A%7B%7D%7D`; both are accepted by the server).
  Passing `filter`/`query` to `realtime.subscribe()` and to
  `collection().subscribe()` yields the same POST body — the collection
  variant only prefixes `collection/`.
- **One listener per declaration, one handle per listener.** `submit` skips a
  declaration whose target (`topic` + `filter` + `query`, key order free) is
  already registered — the SDK would not re-POST and a second `subscribe` would
  stack an orphan listener. `withdraw` removes through the handle returned by
  `subscribe`; for a declaration refused before it got a handle (the SDK keeps
  the listener of a rejected `subscribe` and hands out no unsubscribe), the
  adapter removes the **exact SDK key** (`topic?options=…`) via
  `unsubscribeByPrefix` — never `unsubscribe(topic)`, a prefix-killer that
  would take neighbouring scopes of the same topic.
- **Batch outcome.** `{status, topics}`; `topics` is read from
  `lastSentSubscriptions` (the body written for the send), never recomputed
  from the declarations. An empty batch sends nothing. A refusal is classified
  on the rejected promise's `status` (4xx), not on the socket — a 4xx on the
  first submit closes the socket yet is still a protocol refusal. A rejection
  without a 4xx status is a transport failure: the adapter rethrows, the
  nucleus keeps its declarations `submitted`.
- **Already-registered declarations.** No POST, and `subscribe()` resolves
  without a new ack; `topics` is `[]`. The honest reading: registration only
  survives for a declaration already accepted (a rejection is cleaned out), and
  on reconnect the SDK re-submits the whole map before firing `PB_CONNECT`, so
  `accepted` reconfirms a fact, it does not fabricate one. Per-topic acks do
  not exist: one response covers the batch (ADR 0011).
- **Connection lifecycle.** The adapter owns `PB_CONNECT` (the SDK has no
  `onConnect`) and `RealtimeService.onDisconnect` for the life of the tab:
  it takes the property when the first `onStableDisconnect` listener arrives
  and restores the value it found when the last one leaves. The
  `session-realtime` hub registers its bridge at instance creation, before any
  session declares. A stable disconnect is debounced (3 s) and leaves through
  that extra signal, outside the port; it never becomes a batch outcome. A
  micro-cut healed inside the window emits nothing (the `PB_CONNECT` listener
  clears the timer). `closeSignal()` puts `PB_CONNECT` away at session end
  and `ensureConnectSignal()` re-arms it at the next session open (or at the
  next batch after an external wipe) — the SDK autocloses the socket when the
  map becomes empty.
- `submit` calls are serialized so `lastSentSubscriptions` names exactly one
  batch; the first batch of an idle queue starts synchronously (registering
  SDK listeners is a synchronous effect of `subscribe`), later ones wait.
  `withdraw` is not queued (a reset may happen while a batch is in flight).
  Each batch first repairs an external wipe: a `PB_CONNECT` entry lost from
  the SDK map is re-registered (dead handle dropped, never called), so
  `onConnect` keeps working for the life of the tab. The adapter reaches the
  app through `session-realtime.ts` only — nothing else imports it.

## Session realtime wiring (`session-realtime.ts`)

The nucleus has no module state; the **wiring** owns the one session instance,
so the home is a named module rather than the `pb` singleton:

- `createSessionRealtime(client)` is the test factory (fake SDK, isolated
  instance); `getSessionRealtime()` builds the production instance over the
  `pb` singleton on first use (first declaration, reconcile or getter). The
  nucleus constructor registers `onConnect`, so building the supervisor arms
  the adapter's `PB_CONNECT` immediately — the laziness is on the instance,
  not on the signal;
- `declare(declaration)` declares then reconciles immediately — a scope added
  outside a session loop (event page opened, scope transition) must reach the
  transport without waiting for the next resync. Reconciliation policy lives
  here, not in the collections; the supervisor coalesces;
- `onSettled(listener)` exposes batch outcomes to the wiring only (used by
  `pb-collection` for `ref.established` and `403` classification); declarations
  still read their state from `diagnostics()`, never from parallel
  instrumentation;
- `reconcileSessionRealtime()` / `resetSessionRealtime(reason)` are the entry
  points the orchestrator uses (session open reconciles once; `endSession`
  resets before the identity purge). `reset` drops the settlement listeners for
  `logout`/`identity` and keeps them for `auth-mismatch` (the replay reuses
  the declarations);
- `sessionRealtimeLive()` is the status verdict (supervisor liveness: socket
  high AND every declaration `acked`/`submitted`, no instance = socket only),
  without creating the instance; `sessionRealtimeConnected()` reads the socket
  alone for diagnostics. `onSessionRealtimeAuthMismatch` designates a batch
  `403` to the orchestrator (owner of the identity reset).
- `onSessionRealtimeStatus(listener)` projects the transport state to the app
  (`"up"` on every `PB_CONNECT`, `"down"` after the stable-disconnect debounce,
  `null` on session close); it may be registered before the instance exists
  (GlobalState does so at module load) and the bridge is attached at creation.
  `onSessionRealtimeReconnect(listener)` fires on every connection AFTER the
  first of the session — the resync trigger `main.ts` wires.
  `openSessionRealtime()` / `closeSessionRealtime()` are the session-open and
  session-close signals (`ensureRealtimeSignals` delegates to the former).

A collection declaration's `isLive()` is derived from the supervisor
(`diagnostics()` filtered on the collection's keys + `transport.connected`),
never from a local SDK map. `unsubscribeAll` silences the handlers and clears
the app-side map; the declaration itself lives for the session, so the session
teardown is what withdraws it from the transport.

`peekSessionRealtime()` reads the instance without creating it — a status
read (or any app-side introspection) must not arm the transport as a side
effect.

### Deletions channel (session declaration)

`deletions-channel.ts` is a participant whose SSE target is a **declaration**,
not a handle: key `deletions`, topic `deletions/*`, handler =
mirror-then-purge-the-target. The declaration lives for the session —
`resetSessionRealtime` withdraws it; `purgeLocal` only clears
`processed`/`attempts` and the `deletions` table (the tombstone mirror
survives so an in-flight fetch response cannot resurrect a deleted row).

Two data-path guards keep a late delivery harmless without a per-channel SDK
handle or generation counter: the handler re-checks that the declaration is
still registered (a session reset), and `purgeLocal` closes the delivery path
synchronously (an identity purge). `drain()` still replays the local mirror at
boot/revalidation with the `processed` set and the 3-attempt cap unchanged.

### User topic (session declaration)

`GlobalState.svelte.ts :: #setupUserRealtime` no longer subscribes to the SDK.
It declares `{ key: user_<userId>, topic: user_<userId> }` to the session
supervisor: the key carries the identity, so a re-established identity replaces
the declaration instead of stacking a second one. The `user-topics`
participant exposes that declaration through its `loadCache` (the session's
data path); the state is read from `peekSessionRealtime()` (`has`/`liveFor`),
never creating the session. The declaration belongs to the session —
`endSession`'s `resetSessionRealtime` withdraws it before the auth
store is erased. Late delivery for a closed session is stopped twice: the
supervisor has no declaration left, and the handler re-checks the writable
identity (`#endingSession` or a different `userId` is dropped). The three team
messages keep their exact effects: `team_joined`/`team_left` reset the delta
cursors before resyncing, `team_updated` refreshes the events.

### Teams topic (session declaration)

`NativeTeamsStore.svelte.ts :: setupRealtime` declares
`{ key: teams, topic: teams/* }` instead of subscribing: the store keeps no SDK
handle and no realtime generation counter. The handler is the same manual
refresh as before (`#loadTeams` — a full fetch, relations included), unchanged;
the fetch mechanics (manual full list, enriched cache table, local revalidation
queue) are deliberately **not** migrated here. The `teams` participant declares
from its `loadCache` (session data path); state reads go through
`peekSessionRealtime()` (`has` / `supervisor.liveFor(["teams"])`). The session
reset withdraws the declaration. A delivery already in flight is stopped by the
same two facts as the deletions channel: the declaration is no longer
registered, and the handler re-checks the identity it was declared for.

## Realtime SDK conformance (client-only)

`__tests__/realtime-sdk-conformance.test.ts` pins the CLIENT behaviour of the
real `RealtimeService` (SDK **0.28.1**, `dist/pocketbase.es.mjs`) with no
server: a fresh `Client` (`new PocketBase(url, new BaseAuthStore())`, never the
`pb` singleton whose `afterSend` is wired to presence), a fake `EventSource`
through `vi.stubGlobal` (jsdom/Node have none) and a fake `fetch` injected via
`beforeSend` — the realtime POST accepts no per-request `fetch` option, so
`beforeSend` is the seam. Fake timers drive every connection/backoff timer and
`vi.waitFor` carries the async waits; a request outside `POST /api/realtime`
throws loudly (harness bug, not SDK behaviour).

Facts re-measured on 06-11 against SDK 0.28.1 (the ADR 0011 wording is kept;
nothing moved):

- one `EventSource` per client for every subscription; N `subscribe()` calls in
  the same batch are coalesced into one POST;
- the POST body is exactly `{clientId, subscriptions}`; each entry is the
  subscribed topic, with `?options=<encodeURIComponent(JSON.stringify({query,
headers}))>` appended when options are passed;
- a `204` covers the WHOLE list: the client exposes no per-topic ack, and one
  response settles every subscribe promise of the batch;
- a `4xx` on an ESTABLISHED connection rejects the batch (`status` preserved on
  the `ClientResponseError`) without disconnecting: `isConnected` stays true,
  `onDisconnect` is not called, the socket is not closed, and the refused batch
  is not retried on that connection;
- a reconnection re-submits the ENTIRE map (not just additions) under a new
  `clientId`;
- a rejected `subscribe()` leaves its listener in the SDK map: a naive re-arm
  adds a second listener for the same key and does NOT re-POST (the topic is
  already in the map). Unsubscribing must go through the returned handle
  (`unsubscribeByTopicAndListener`), never `unsubscribe(topic)`, which is a
  prefix-killer;
- `lastSentSubscriptions` (runtime field, `private` in the typings) mirrors the
  body of the last send and is written BEFORE it: the adapter may use it to
  name the batch, but never as an ack — the verdict is the subscribe-promise
  outcome (`resolved` = covered, `rejected` = refused) plus `isConnected`.

Boundary worth knowing for the adapter (measured, not in ADR 0011): a `4xx` on
the FIRST submit — inside the `PB_CONNECT` handler — is not the established
case. The SDK clears `clientId`, rejects the pending connects and closes the
socket (`isConnected` false). The adapter therefore classifies by the rejected
promise's `status` (e.g. `403` → `reset("auth-mismatch")`) rather than by the
socket state, which is already down.

What this suite does NOT prove: the server facts. `204` for the whole list,
`isSameAuth` → `403`, silence on an invalid filter and the topic/length caps
were measured on PocketBase 0.37.5 (ADR 0011) while the runtime is 0.41.1. The
06-11 two-browser click-through ran on 0.41.1 without any observed divergence;
a formal re-measurement of each fact still belongs to the next PocketBase
version bump (ADR 0011, § Consequences).

---

## Flow Diagrams

### 1. Initial Fetch — Delta Sync

`initialFetch()` retrieves only records changed since the persisted cursor of this
collection — scoped by `scopeKey` when the fetch is filtered (ex. per-event), key
`collection:scope` in the `syncMeta` table. Fetches of the same collection + scope
are queued (ADR 0008 §1); the cursor is written in the SAME Dexie transaction as
the upserts, after re-checking the collection generation captured before the
network (ADR 0008 §2). The delta filter is `updated >= since` (boundary records
replay; the by-id upsert makes it idempotent). With no cursor yet (first sync of a
scope), `since` is the epoch — a full fetch of the scope, which also heals caches
left by the old table-derived cursor (Dexie v10 bump).

Inside that transaction the write rules of ADR 0008 apply: tombstoned ids are
collected first and their upserts skipped, a record older than the local copy is
skipped (equality is written), the differential purge only touches rows allowed
by the caller's `reconcileFilter`, and the cursor is `max(stored, observed)` —
read and written in the same transaction, so it never goes backwards.

```mermaid
sequenceDiagram
    participant UI as App
    participant Q as Queue (collection + scope)
    participant SC as Sync
    participant DX as Dexie
    participant PB as PocketBase

    UI->>Q: initialFetch / revalidate ({ scopeKey? })
    Q->>SC: runs when the previous pass of this scope settles
    SC->>DX: syncMeta.get(collection:scope)
    DX-->>SC: since (epoch when absent)

    SC->>PB: getFullList(updated >= since)
    PB-->>SC: fresh records

    alt delta empty + local table empty
        SC->>PB: getFullList() — full fetch
        PB-->>SC: all records (imports without updated)
    end

    SC->>DX: write transaction
    Note over SC,DX: generation captured before the network, re-checked inside the transaction
    alt identity purged meanwhile
        SC-->>UI: abandoned — no row, no cursor
    else generation unchanged
        SC->>DX: read tombstoned ids (deletions mirror)
        SC->>DX: upserts (skip older / tombstoned) + reconcile (reconcileFilter) + syncMeta.put(max(cursor, observed))
    end

    SC-->>UI: done
```

### 2. Realtime Subscription — Server → UI

PocketBase pushes events via SSE. pb-sync mirrors them to Dexie, triggering reactive UI updates.

The set of SDK subscription sites is pinned by `__tests__/architecture.test.ts` (describe "périmètre des souscriptions temps réel"): a classified inventory whose final perimeter is two emitter sites of `realtime-transport.ts` (`#register`, `#armSignal`) plus the `locks` exemption (`exempt`, page-scoped, one topic per edited record). A site is any `realtime.subscribe(` or `collection(...).subscribe(` call **whatever the receiver** (`pb`, `#client`, a local variable); the scan normalizes whitespace first, because a multiline call (`pbClient\n .collection(...)\n .subscribe(`) escapes a line-by-line grep. Each declared site is anchored to its symbol (definition found in the source, subscription call within a context window), so a site moved out of its symbol turns the suite red. Dexie `liveQuery(...).subscribe(` and internal `presence.subscribe(` are not sites; a counter-proof in the suite demonstrates it. The transport's client-side contract (single `EventSource`, POST body, whole-list `204`, non-disconnecting `4xx`, reconnection, rejected-listener) is pinned separately by `__tests__/realtime-sdk-conformance.test.ts` against the real SDK — see § Realtime SDK conformance.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as Component
    participant LQ as liveQuery
    participant DX as Dexie
    participant SC as Sync
    participant PB as Server

    UI->>SC: subscribe()
    SC->>PB: open SSE stream

    Note over PB: remote change occurs

    PB->>SC: event (create/update/delete)

    alt delete
        SC->>DX: mark deleted or remove
    else create / update
        SC->>DX: put(record)
    end

    DX-->>LQ: table changed
    LQ-->>UI: re-render
```

### 3. CRUD Write — Optimistic Update with Rollback

Writes are optimistic: Dexie updates immediately, then PocketBase. On failure, Dexie rolls back.

Offline-first contract: when the record is missing from the local cache,
`update` first tries to **attach** it — `getOne`, mirror to Dexie — then proceeds
with the optimistic write. If the server returns 404 too, `update` throws the
typed `RecordNotFoundError`: the caller decides whether to upsert (e.g.
materialize a virtual record at its stable semantic id in the same write —
see `ProductsStore.#updateWithUpsert`) or surface the error. A 404 on the push
itself (record deleted server-side, or update-rule rejection — PB answers 404
there) throws `RecordDeletedError` after purging the local row (hard delete —
ADR 0006).

**Local revision `_rev`.** `updated` is server truth and is never faked to make
an optimistic write visible. The optimistic write bumps an integer `_rev` stored
beside the record (`{ ...data, _rev: (current._rev ?? 0) + 1 }`) and leaves
`updated` untouched; the rollback restores the whole snapshot, previous revision
included. `_rev` is not a PocketBase field: `stripSystemFields()` removes it from
every outbound payload (`create`, `update`, upsert and batch legs alike — an
unknown field is a 400 server-side). Reactive bridges compare the pair
`(updated, _rev)` and derivation fingerprints (`ProductsStore`) include it, so an
edit and its rollback are visible before the server confirms. On success the
server record REPLACES the optimistic row (`put` for `update`, `bulkPut` for a
batch), so the local `_rev` disappears — it only marks a pending write — and the
new `updated` becomes the visible signal.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as Service
    participant SC as Sync
    participant DX as Dexie
    participant PB as PocketBase

    UI->>SC: update(id, data)
    SC->>DX: snapshot current

    alt record missing from cache
        SC->>PB: getOne(id)
        alt found
            PB-->>SC: server record
            SC->>DX: put (attach)
        else 404
            PB-->>SC: 404
            SC-->>UI: throw RecordNotFoundError
        end
    end

    SC->>DX: update optimistic (+ _rev)

    alt merge strategies
        SC->>PB: getOne(id)
        PB-->>SC: server state
        SC->>SC: merge arrays
    end

    SC->>PB: update(id, merged)

    alt success
        PB-->>SC: confirmed
        SC->>DX: update confirmed (updated advances)
        SC-->>UI: return result
    else failure
        PB-->>SC: error
        SC->>DX: rollback snapshot
        SC-->>UI: throw error
    end
```

### 4. Batch Operations — Atomic Multi-Record

`createBatch()` chains operations on ONE collection; `createSyncBatch(pb)`
spans several. Both run through the same core: one `pb.createBatch()`, hence
one server transaction, optimistic Dexie writes before the call and rollback
on failure. The multi-collection form rolls back **per collection** — each
collection restores its own snapshots, and the rows an optimistic upsert
created are dropped — so a failed operation leaves no orphan line and no
half-applied mirror. Neither form chunks: past `PB_BATCH_MAX_REQUESTS` the
send is refused (`SyncBatchLimitError`). The `bulk*` operations are the
chunking tool, for independent records of a single collection.

**Exemplar — a loan and its event projection.** `MaterielStore` writes a loan
(`materiel_loan`) and its `event_materiel` projection in ONE batch: creation,
update (event change, quantities), return (`materiel` stock updates + status),
refusal/cancellation and deletion (projection removal + status/delete). A
failed leg rolls back every collection, so there is no “loan saved, projection
missing” state; the caller gets `EventMaterielSyncError` (business message
app-side) and nothing was written. Projection rows created by a loan carry a
**derived id** (`derivePbId` in `$lib/utils/pb-id`), stable for a given
`(loan, material, role)`: a replay rewrites the same row instead of adding a
second one, and the auto-created header carries the loan's `loanId` as
provenance. Removal keeps a header that a non-loan allocation still
references, detaching it (`loanId: null`).

**Cold cache.** Before planning a projection, a material with no match in the
Dexie cache triggers a targeted server read of the loan's projections
(`loanId`, best effort) and mirrors them: a row created by an older build
(random id, absent from the cache) is updated instead of duplicated. The same
read fills the removal set when the cache has no row for the loan. A failed
read falls back to the cache and never blocks the write.

**Size ceiling, per operation** (N = loan lines; past the ceiling
`SyncBatchLimitError` is thrown unchanged — never split):

| Operation                              | Sub-requests                                              | Max N |
| -------------------------------------- | --------------------------------------------------------- | ----- |
| create (new projection)                | `1 + 2N`                                                  | 24    |
| update, same event                     | up to `1 + 3N` (updates, creations, removals)             | 16    |
| update, event change                   | up to `1 + 4N` (old-event removals + new-event creations) | 12    |
| return (`materiel` stock + projection) | up to `1 + 2N`                                            | 24    |
| delete / refuse / cancel               | up to `1 + 2N`                                            | 24    |

The app maps the limit to an actionable message (reduce the loan lines); the
loan is refused as a whole, never saved in successive transactions.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as Service
    participant B as Batch
    participant DX as Dexie
    participant PB as PocketBase

    UI->>B: createBatch() / createSyncBatch(pb)
    loop chain
        UI->>B: .create() .upsert() .update() .delete()
    end

    UI->>B: .send()
    B->>DX: snapshot + optimistic apply (+ _rev)
    B->>PB: batch.send()

    alt all succeed
        PB-->>B: results
        B->>DX: bulkPut confirmed
        B-->>UI: {records}
    else any fails
        PB-->>B: error
        B->>DX: restore snapshots + delete new upsert rows
        B-->>UI: throw error
    end
```

---

## Modules

Grouped by the responsibility they answer for (see § Architecture): a module
belongs to exactly one group, and the group names the owner.

**Transfer — remote ↔ local**

| File                       | Purpose                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| `pb.ts`                    | PocketBase client singleton (`new PocketBase(PB_URL)`), HTTP response seam for presence    |
| `pb-collection.ts`         | `createSyncCollection()` — CRUD, batch, upsert, delta fetch, cursors, realtime application |
| `intent-key.ts`            | Client-generated id reused across attempts of one submission (create idempotency)          |
| `aw-db.ts`                 | Dexie schema (`EnkaDB`) + the `syncMeta` cursor table                                      |
| `aw-bridge.ts`             | `bridgeToMap()` / `bridgeToMapFiltered()` — Dexie liveQuery → SvelteMap                    |
| `aw-types.ts`              | Canonical `PbDoc` shape + merge strategies                                                 |
| `pb-types.ts`              | Shared TypeScript types (`PbFetchOptions`, `PbSyncOptions`…)                               |
| `use-live-query.svelte.ts` | Svelte 5 wrapper around Dexie `liveQuery` (one-shot reads)                                 |
| `pb-sync.ts`               | Barrel export — the single entry point for stores                                          |

**Session**

| File                      | Purpose                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| `registry.ts`             | Session registry (ADR 0005) — participants, scopes, **data** capabilities                    |
| `session-orchestrator.ts` | Session lifecycle (ADR 0005/0007) — `startSession` / `endSession` / resync / `purgeIdentity` |
| `deletions-channel.ts`    | Tombstone channel (ADR 0006) — mirrors a deletion then purges its target                     |

**Realtime**

| File                        | Purpose                                                                                                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `realtime-supervisor.ts`    | Declarations + batch submissions — pure nucleus over an injected port (no imports)                              |
| `realtime-transport.ts`     | PocketBase adapter of the port — topic translation, per-declaration removal, `PB_CONNECT`, debounced disconnect |
| `session-realtime.ts`       | Session wiring — one supervisor/transport instance, outcome observation, status projection, open/close/reset    |
| `realtime-auth-mismatch.ts` | `403` classification of a realtime submission (`isSameAuth`) for diagnostics                                    |

**Observability**

| File                   | Purpose                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `presence.ts`          | Derived connectivity — pure reducer over dated observations (no imports, no timers)      |
| `presence-runtime.ts`  | Browser `online`/`offline` wiring + health probe while the server is unreachable         |
| `read-observations.ts` | Read outcomes emitted by `runFetch` (`ok` / `transport-failure`) — pure seam, no imports |

---

## API Reference

### `createSyncCollection<T>(pb, table, collectionName, options?)`

Creates a sync collection that binds a PocketBase collection to a Dexie table with realtime subscriptions and conflict-resolution strategies.

**Parameters:**

| Param            | Type               | Description                        |
| ---------------- | ------------------ | ---------------------------------- |
| `pb`             | `PocketBase`       | PocketBase client instance         |
| `table`          | `Dexie.Table<T>`   | Dexie table to sync with           |
| `collectionName` | `PbCollectionName` | PocketBase collection name         |
| `options`        | `PbSyncOptions<T>` | Optional configuration (see below) |

**Options:**

```ts
interface PbSyncOptions<T> {
  mergeStrategies?: {
    // Per-field merge function: (localValue, remoteValue) => mergedValue
    [K in keyof T]?: (local: T[K], remote: T[K]) => T[K];
  };
  onSubscriptionChange?: (active: boolean) => void;
}
```

**Returns** an object with the following methods:

#### Lifecycle

| Method             | Signature                                                               | Description                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialFetch`     | `(fetchOptions?: PbFetchOptions) => Promise<void>`                      | Session start fetch. With `sessionCursor`: ALWAYS full — the persisted cursor is ignored (catches mutations and grant widenings). Without: classic delta since the persisted cursor (scoped by `scopeKey`). Queued per collection + `scopeKey`; cursor + upserts written in one transaction, after re-checking the collection generation.                                                           |
| `revalidate`       | `(fetchOptions?: PbFetchOptions, forceFull?: boolean) => Promise<void>` | Intra-session catch-up: pure delta while the last session full is fresh; full fetch past the TTL fallback (`sessionCursor.ttlMs`, default `SESSION_FULL_SYNC_TTL_MS`) or when no full succeeded yet. `forceFull` asserts a session start. Freshness is evaluated at execution, not at enqueue. Plain delta without `sessionCursor`. Queued with `initialFetch` and `resetCursor` of the same scope. |
| `subscribe`        | `(subOptions?: PbSubscribeOptions) => PbSubscriptionRef`                | Declares the scope to the session supervisor (key = internal `subId`, target = prefixed topic + resolved filter + query, handler = record application). It no longer calls the SDK. Synchronous, never throws; `ref.established` resolves `true` when a batch containing the declaration is accepted, `false` on rejection or when withdrawn before the outcome.                                    |
| `ensureSubscribed` | `(subOptions?: PbSubscribeOptions) => PbSubscriptionRef \| null`        | Declares a scope only when the `topic + resolved filter + query` triple is not already registered; returns `null` otherwise. This is the store-side scope idempotence — no store reads the registry's filters.                                                                                                                                                                                      |
| `unsubscribe`      | `(subRefOrId: PbSubscriptionRef \| string) => Promise<void>`            | Silences a specific scope (handler + settlement observer, `active = false`) and removes its app-side entry. The declaration stays with the supervisor for the session; `reset("logout"\|"identity")` withdraws it from the transport.                                                                                                                                                               |
| `unsubscribeAll`   | `() => Promise<void>`                                                   | Silences every app-side entry (`active = false` BEFORE any teardown, an already-delivered event no longer writes to Dexie). Declarations remain session-owned (see `unsubscribe`).                                                                                                                                                                                                                  |
| `isRegistered`     | `() => boolean`                                                         | The _registered_ state (ADR 0007 §3): an app-side entry lives in the map **and** its session declaration still exists. Entries whose declaration was withdrawn by a session reset are pruned (`isRegistered` false), so the next data path re-declares the scope. A network drop never makes it false.                                                                                              |
| `isLive`           | `() => boolean`                                                         | The _live_ state, derived from the supervisor: transport connected AND every one of this collection's declarations `acked` or `submitted`. An in-flight submit is **pending, not dead**; a protocol rejection leaves the declaration `unacked` (`isLive()` false, error in `lastError()`), and its replay belongs to the supervisor.                                                                |
| `lastError`        | `() => unknown`                                                         | Last establishment error (`null` after a success). A `403` (`isSameAuth`) is classified as `RealtimeAuthMismatchError` (exported) and signalled to the orchestrator, which owns the bounded identity reset then reconcile.                                                                                                                                                                          |

#### CRUD

| Method   | Signature                                                                         | Description                                                                                                                                                                                                                                                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create` | `(data: Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string }) => Promise<T>` | Creates a record on PocketBase (client id preserved), then mirrors to Dexie.                                                                                                                                                                                                                                                                                                       |
| `update` | `(id: string, data: Partial<T>, options?: { merge?: boolean }) => Promise<T>`     | Optimistic write to Dexie (bumps the local `_rev`, never sent), then PocketBase. On failure, rolls back Dexie to the previous state and revision. Merge strategies apply write-side by default; `{ merge: false }` skips them for a destructive write (removing a keyed entry). Missing from cache: attaches the server record first; `RecordNotFoundError` when absent from both. |
| `remove` | `(id: string) => Promise<void>`                                                   | Hard-deletes from Dexie and PocketBase. Rolls back on failure. A 404 from the server is treated as already-deleted (idempotent). A 400 is classified best-effort as `RecordReferencedError` (the hook is the authoritative guard, the app owns the message).                                                                                                                       |

#### Batch & Upsert

| Method        | Signature                                                                                                         | Description                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `createBatch` | `() => CollectionBatch<T>`                                                                                        | Returns a chainable batch builder for this collection (one transaction).                   |
| `upsert`      | `(data: Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string }) => Promise<T>`                                 | Sugar: one-operation batch upsert (update if the id exists server-side, create otherwise). |
| `bulkCreate`  | `(items: (Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string })[], options?: PbBulkOptions) => Promise<T[]>` | Shorthand: create multiple records (client id preserved).                                  |
| `bulkUpdate`  | `(items: { id, data: Partial<T> }[], options?: PbBulkOptions) => Promise<T[]>`                                    | Shorthand: update multiple records.                                                        |
| `bulkUpsert`  | `(items: (Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string })[], options?: PbBulkOptions) => Promise<T[]>` | Shorthand: upsert multiple records.                                                        |
| `bulkDelete`  | `(ids: string[], options?: PbBulkOptions) => Promise<void>`                                                       | Shorthand: delete multiple records.                                                        |

**Bulk chunking** — the `bulk*` operations split their items into batch-sized
chunks so no request ever exceeds `PB_BATCH_MAX_REQUESTS` (50, PocketBase's
default `batch.maxRequests`; the client is deliberately conservative and does
not follow a more permissive server setting). `options.batchSize` forces a
finer split. Rollback is **per chunk**: a chunk that fails rolls back its own
Dexie mirror, but chunks already sent before it stay committed server-side
and in Dexie. The first failing chunk throws the typed `PartialBatchError`:
`committed` carries what the previous chunks actually wrote (records for
create/update/upsert, ids for delete), `failedAt` is the index of the failing
chunk's first item in the input, `cause` the original PocketBase error. No
compensation is attempted — committed chunks are not re-deleted. A replay
must pre-filter the ids already present **and accepted by the intention's
target predicate** and send only the missing ones
(`ProductsStore.createGroupPurchase`, `EventTodosStore.addTodos`); never re-send
a committed chunk, and never upsert it on replay — the row may have changed
meanwhile. Use `createSyncBatch()` when atomicity across collections matters
more than size (it never splits: it refuses past the limit).

`CollectionBatch<T>` — chainable, terminates with `send(): Promise<{ records: T[] }>`:

```ts
interface CollectionBatch<T> {
  create(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  upsert(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  update(id: string, data: Partial<T>): CollectionBatch<T>;
  delete(id: string): CollectionBatch<T>;
  send(): Promise<BatchResult<T>>;
}
```

#### Read (direct PocketBase)

| Method | Signature                                               | Description                                     |
| ------ | ------------------------------------------------------- | ----------------------------------------------- |
| `list` | `(params?: PbListOptions) => Promise<PaginatedList<T>>` | Paginated query directly to PocketBase.         |
| `view` | `(id: string, params?: PbFetchOptions) => Promise<T>`   | Fetch a single record directly from PocketBase. |

#### Utility

| Method           | Signature                              | Description                                                                                                                                                                                                                 |
| ---------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTable`       | `() => Table<T>`                       | Returns the underlying Dexie table for direct queries.                                                                                                                                                                      |
| `collectionName` | getter                                 | Returns the PocketBase collection name.                                                                                                                                                                                     |
| `clearLocal`     | `() => Promise<void>`                  | Clears the Dexie table + this collection's `syncMeta` cursors (logout / identity). Bumps the identity generation synchronously before touching Dexie: a fetch or realtime delivery started before the purge writes nothing. |
| `resetCursor`    | `(scopeKey?: string) => Promise<void>` | Deletes this scope's delta cursor without touching local rows; the next fetch restarts from the epoch. Queued with the fetches of that scope, so an in-flight pass cannot overwrite it.                                     |

---

### `createSyncBatch(pb: PocketBase)`

One atomic transaction across several collections. Every queued operation is
sent by a single `pb.createBatch()`; if the server rejects any sub-request the
whole batch rolls back — server-side and locally.

```ts
const batch = createSyncBatch(pb);
batch.collection("materiel_loan").create({ ...loan, id: loanId });
batch.collection("event_materiel").create({ ...projection, loanId });
const { records } = await batch.send();
```

- `collection(name)` returns a chainable builder: `create`, `upsert`,
  `update(id, data)`, `delete(id)`. Operations keep their call order.
- Local mirrors are written optimistically before the call, collection by
  collection. On failure each collection restores its snapshots and drops the
  rows an optimistic upsert created — no orphan line anywhere. Collections
  without a Dexie mirror (`teams`, `notifications`) are server-only.
- Payloads are stripped of `id`/`created`/`updated` (create and upsert keep a
  client id) and of the local `_rev`, exactly like the mono-collection batch.
- Over `PB_BATCH_MAX_REQUESTS` (50) operations, `send()` throws
  `SyncBatchLimitError` before any write — never a silent split.
- `send()` returns `{ records }`: the server bodies in operation order, delete
  legs omitted.

---

### `mergeByKey<T>(key: string)`

Factory that creates a merge strategy for array fields. Merges local and remote arrays by a unique key, preferring local values on conflict.

```ts
// Example: merge the materiels lines of a loan by their key
mergeStrategies: {
  materiels: mergeByKey<MaterielLine>("materielId");
}
```

Le merge est **write-side** : il ne tourne que dans `update()`, au moment du
push — `getOne` du record serveur, union par clé, push. Il annule l'effet d'un
cache local périmé (une écriture tierce commitée mais pas encore livrée par SSE
survit) et laisse ouverte la seule course getOne→push. Les upserts entrants
(delta, SSE) écrivent le champ en bloc : aucune fusion côté réception.

Une union par clé ne sait pas exprimer un retrait : toute écriture destructrice
d'un champ stratégique passe `update(id, data, { merge: false })`.

---

### `useLiveQuery<T>(querier, deps?)`

Svelte 5 reactive wrapper. Must be called from a component `<script>` block (requires `$effect` context).

```ts
const query = useLiveQuery(
  () => db.products.get(productId),
  () => [productId], // optional reactive deps
);

// query.current  — latest value
// query.isLoading — boolean
// query.error    — any
```

---

### Query Options

All fetches accept `PbFetchOptions`:

```ts
interface PbFetchOptions<T extends PbDoc = PbDoc> {
  filter?: string | [template: string, vars: Record<string, unknown>];
  epochFilter?: string | [template: string, vars: Record<string, unknown>];
  // applied ONLY when the delta cursor is absent (bounds the initial population)
  scopeKey?: string; // scopes the syncMeta delta cursor (collection:scope) —
  // required whenever `filter` scopes the fetch (ex. per-event)
  reconcileFilter?: (row: T) => boolean;
  // rows eligible for the differential purge — a bounded fetch declares the
  // same bound as its epochFilter (ADR 0008 §6), so out-of-window rows survive
  expand?: string; // e.g. 'author,team'
  fields?: string; // e.g. 'id,title,updated'
  query?: Record<string, string>; // raw query params
}

interface PbSubscribeOptions extends PbFetchOptions {
  record?: string; // specific record ID, or omit for '*'
}

interface PbListOptions extends PbFetchOptions {
  sort?: string;
  page?: number;
  perPage?: number;
}
```

> **Subscription filters are SERVER-side (ADR 0007 §5)** : `filter` is sent to
> PocketBase, which delivers only the matching records — evaluated against the
> subscription's frozen auth, not in the client handler. An event-scoped store
> passes the SAME predicate as its fetch (`['eventId = {:eventId}', { eventId }]`);
> a client-side guard would still receive every event's traffic and duplicate the
> rule per store. On an event switch: `unsubscribeAll()` BEFORE the new
> `subscribe({ filter })`, so the old filter never writes between the two. The
> registration identity is the `topic + resolved filter + query` triple
> (`ensureSubscribed`), so a store re-arms idempotently. `scopeKey`,
> `epochFilter` and `reconcileFilter` are fetch-only (cursor scope,
> initial-window bound, reconciliation perimeter) and are ignored by
> `subscribe`.

> **SSE naming (measured on PB 0.37.5, not re-measured on 0.41.1, probe T05)** : the SSE event is named
> after the SUBSCRIBED pattern (`teamdocs/*` or `teamdocs/<id>`), not the
> concrete record topic — a hand-rolled client must match on its own
> subscription string and `record.id` in the payload. Delivery follows the
> viewRule per record (cross-user delivery probed by
> `scripts_dev/probe-t05-teamdocs-sse.ts`).
>
> **Delivery rule timing (measured on PB 0.37.5, not re-measured on 0.41.1, probe T06)** : for an
> `update` action the viewRule is evaluated on the POST-update record state —
> a write that GRANTS a user visibility (e.g. adding them to `events.guestUsers`)
> delivers that very update to them in real time. Subscribers therefore see a
> record appear without any refetch the moment a rule clause starts covering
> them (probed by `scripts_dev/probe-t06-rsvp-visibility.ts`, `--fixed` mode).

---

## Usage in the Project

### 1. Store Setup — the 3-phase pattern

Stores own one sync collection each and drive it through three phases. The
realtime declaration is created by the DATA path (`loadCache` or the page
scope), never by a separate `setupRealtime` capability:

```ts
await store.loadCache(); // Dexie → SvelteMap via bridgeToMap liveQuery + realtime declaration
await store.syncInitial(); // PocketBase → Dexie — full fetch of the session (sessionCursor)
// resync: store.syncRevalidate() — declarations stay at the supervisor
```

Each store also declares its sync capabilities ONCE to the registry, in its
constructor, by wrapping these existing methods (`syncRegistry.register(...)`
— see « Sync registry » above). The architecture tests fail on a new
`createSyncCollection` without a registered participant, so an unregistered
store cannot slip through.

Logout delegates to the cache-identity path (`purgeLocal()` / `clearLocal()`) —
see « Cache identity invariant » above.

On login, `GlobalState.refreshAuthAfterLogin()` splits the phases in two:
identity purge + `loadCache` are the **navigation cut point** (it resolves
there, so the redirect never shows another identity's cache), while
`syncInitial` / `setupRealtime` keep running behind the navigation. The
network outcome is exposed as `globalState.hydration` (`false` = incomplete
sync, session kept in offline mode).

Store calls are SERIALISED by the lib, never joined (ADR 0008 §1): every
`initialFetch`, `revalidate` and `resetCursor` of the same collection + scope
runs in a FIFO queue, and each caller awaits its own pass. A `syncInitial()`
issued while a revalidation is in flight therefore queues a full pass behind
it instead of sharing the in-flight delta — `forceFull` is never absorbed.
`syncReady` must stand for the store's own call, not for another caller's
pass (`event-scoped-store-join.test.ts` pins the two-pass order).

### 2. CRUD via the collection

Components never call PocketBase directly. Stores go through the sync collection:

```ts
// Create (client id optional — keepId seam)
const product = await productsCollection.create({ eventId, productName, ... });

// Optimistic update with rollback
await productsCollection.update(id, { who: [...] });

// Delete
await productsCollection.remove(id);
```

### 3. Batch and upsert

```ts
// Chain several operations into one atomic request
const batch = productsCollection.createBatch();
for (const p of items) batch.update(p.id, { status: "archived" });
const { records } = await batch.send();

// Create-or-update decided server-side (id exists → update, else create)
const record = await productsCollection.upsert(data);
const many = await productsCollection.bulkUpsert(items);
```

### 4. Component Reactive Reads

Components read from Dexie — via `bridgeToMap()` (SvelteMap-backed) or
`useLiveQuery` — never directly from PocketBase.

---

## Database Schema (`aw-db.ts`)

`EnkaDB` — one table per synced PocketBase collection (`id` primary key, `updated`
index for the delta cursor) plus local-only tables:

```ts
// Synced collections (pb-sync)
(events,
  products,
  purchases,
  recipes,
  materiels,
  materielLoans,
  eventMateriels,
  teamdocs,
  locks,
  eventTodos,
  shareLinks,
  ingredients,
  categories);

// Local-only
(recipeData, catalog); // Hugo static data
productNeeds; // calculated needs (event.meals → recipes → ingredients)
(nativeTeams, joinLinks); // caches
syncMeta; // delta cursors — key `${collection}:${scopeKey}`
```

Svelte 5 `$state` proxies are dereferenced at the pb-sync write boundary
(`toPlain()` in `pb-collection.ts`) — IndexedDB `structuredClone` cannot clone
proxies.

---

## Error Handling

- **CRUD rollback**: `update()` and `remove()` snapshot the local record before sending to PocketBase. On failure, the snapshot is restored.
- **Batch rollback**: `createBatch().send()` snapshots all affected records before the optimistic phase. On failure, snapshots are restored and the rows a _new_ upsert created locally are deleted — no orphan line survives.
- **Typed errors**: `RecordDeletedError` (404 on push — hard-deleted server-side), `RecordNotFoundError` (record absent from cache AND server — the caller may upsert or surface it) and `PartialBatchError` (a `bulk*` chunk failed after earlier chunks committed — `committed`, `failedAt`, `cause`), all exported from the barrel.
- **Domain write errors (best effort)**: `create`, `update` and `remove` classify a rejection from the operation, the HTTP status and the field-error shape — never from the message text: `403` → `RecordForbiddenError`, `409` or a field `validation_not_unique` → `RecordConflictError`, `400` on `remove` → `RecordReferencedError`, other `400`s → `RecordValidationError`. The typed errors keep `status`, `response` and `cause`, so existing field-code mappings still work. A batch failure stays raw (`PartialBatchError.cause`). The server hook remains the authoritative guarantee (see `materiel-delete-guard.pb.js`); the app owns the user message.
- **Unsubscription failures**: swallowed in `unsubscribeAll()` (non-blocking) — teardown never prevents identity transitions.
