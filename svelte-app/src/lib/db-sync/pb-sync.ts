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

// Dexie database (PocketBase era: EnkaPB, id PK)
export {
  db,
  cleanupLegacyCaches,
  ensureDbReady,
  type EnkaPB,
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
  RecordWriteDeniedError,
  SyncBatchLimitError,
} from "./pb-collection";

// Barrière d'identité et issue de passe — surface publique actionnée par ses
// jetons (les tests l'arment comme l'app, sans espion interne).
export {
  armIdentityBarrier,
  captureIdentityMandate,
  isIdentityBarrierArmed,
  isMandateCurrent,
  resetIdentityBarrier,
  type IdentityMandate,
} from "./identity-barrier";
export {
  PASS_OUTCOMES,
  passVerdict,
  hasPassVerdict,
  type PassOutcome,
  type PassOutcomeObserver,
  type PassVerdict,
} from "./pass-outcomes";

// Aide barrée d'écriture locale — miroirs et suppressions des stores, sans
// identité applicative dans le noyau (issue et mandat seulement).
export {
  mirrorGuarded,
  deleteGuarded,
  reconcileLocalGuarded,
  clearGuarded,
  type GuardedMirrorTarget,
  type GuardedMirrorOptions,
  type GuardedWriteOptions,
  type GuardedDeleteOptions,
  type GuardedReconcileChanges,
} from "./local-write-barrier";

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
  PbSyncBatchOptions,
  PbSyncBatchResult,
  PbDoc,
} from "./pb-types";
