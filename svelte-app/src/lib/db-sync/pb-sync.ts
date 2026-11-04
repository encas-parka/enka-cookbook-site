/**
 * pb-sync — Barrel export
 *
 * Single entry point for the PocketBase synchronization layer.
 * Drop-in replacement for `aw-sync.ts` during Phase 1 migration.
 *
 * @example
 * ```ts
 * import { createSyncCollection, bridgeToMap, db, pb } from '$lib/db-sync/pb-sync';
 * ```
 */

// PocketBase client
export { pb } from "./pb";

// Présence dérivée — le statut de connectivité est une projection
// d'observations datées, pas un verdict posé par la dernière passe.
export {
  presence,
  PresenceTracker,
  presenceStatus,
  needsServerProbe,
  INITIAL_PRESENCE,
  type PresenceEvent,
  type PresencePassOutcome,
  type PresenceState,
  type PresenceStatus,
} from "./presence";

// Dexie database (unchanged — same EnkaDB, same id PK)
export {
  db,
  cleanupLegacyCaches,
  ensureDbReady,
  type EnkaDB,
  type RecipeDataRow,
  type CatalogRow,
  type ProductNeedRow,
  type SyncMetaRow,
  type JoinLinkRow,
} from "./aw-db";

// Core sync collection
export {
  createSyncCollection,
  createSyncBatch,
  mergeByKey,
  pbDate,
  PB_BATCH_MAX_REQUESTS,
  PartialBatchError,
  RecordConflictError,
  RecordDeletedError,
  RecordForbiddenError,
  RecordNotFoundError,
  RecordReferencedError,
  RecordValidationError,
  SyncBatchLimitError,
} from "./pb-collection";

// Refus d'auth du transport realtime (403 `isSameAuth`, récupération bornée)
export {
  RealtimeAuthMismatchError,
  isRealtimeAuthMismatch,
} from "./realtime-auth-mismatch";

// Sync registry (ADR 0005 — chaque participant déclare ses capacités une fois)
export {
  syncRegistry,
  registeredCollectionNames,
  type SyncParticipant,
  type SyncScope,
} from "./registry";

// Orchestrateur de session (ADR 0005 — boot = login, resync, purge)
export {
  SessionOrchestrator,
  type OrchestratorStatus,
  type ResyncReason,
  type ResyncTrigger,
  type SessionOrchestratorHandlers,
} from "./session-orchestrator";

// Realtime signals (SSE connect/disconnect → StatusBar + resync orchestrateur)
export {
  initRealtimeSignals,
  onRealtimeReconnect,
  resetRealtimeSignals,
  teardownRealtimeSignals,
  type RealtimeSignalHandlers,
} from "./pb-realtime";

// Bridge (100% backend-agnostic — 0 change)
export {
  bridgeToMap,
  bridgeToMapFiltered,
  type BridgeResult,
} from "./aw-bridge";

// LiveQuery hook (100% backend-agnostic — 0 change)
export { useLiveQuery } from "./use-live-query.svelte";

// PocketBase-specific types
export type {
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
  PbSyncBatchResult,
  PbDoc,
} from "./pb-types";
