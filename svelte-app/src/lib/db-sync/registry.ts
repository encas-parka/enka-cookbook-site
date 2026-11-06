/**
 * db-sync — Registre SyncManager (ADR 0005)
 *
 * Chaque participant du cycle de synchronisation déclare UNE FOIS ses
 * capacités de DONNÉES (`loadCache`, `syncInitial`, `syncRevalidate`,
 * `purgeLocal`, `resetCursorAndSync`) et son scope. Les listes codées en dur
 * des orchestrateurs sont mortes : boot, login, resync, purge et reset
 * `team_joined` itèrent des requêtes sur ce registre
 * (`session-orchestrator.ts`).
 *
 * Le temps réel n'appartient pas à ce contrat : les déclarations de session
 * vivent au propriétaire unique `session-realtime.ts` (autour du noyau
 * `realtime-supervisor.ts`, ADR 0011). Un participant qui arme un scope le
 * fait depuis SON chemin de données (`loadCache` / `setupRealtime` /
 * `subscribe`) — le registre ne sert qu'aux phases de session et à la purge.
 *
 * Self-registration : les singletons de stores s'enregistrent à leur
 * instanciation (wrapping des méthodes existantes, idempotent par id), les
 * participants non-collection (caches applicatifs) depuis GlobalState. Pas de
 * DI, pas de câblage central.
 *
 * Le test d'architecture (`__tests__/architecture.test.ts`) garantit la
 * complétude : toute collection instanciée via `createSyncCollection` est
 * couverte par un participant — une collection sans participant rougit le
 * test, pas le prod.
 *
 * @module db-sync/registry
 */

/**
 * Périmètre de sync d'un participant :
 * - `auth-scoped` : données privées, chargées en session authentifiée,
 *   purgées aux transitions d'identité.
 * - `public` : données partagées (catalogue recettes), jamais purgées.
 * - `event-scoped` : données d'un event actif — exclues des phases de
 *   session (boot/login), leur revalidation est no-op hors scope actif.
 */
export type SyncScope = "auth-scoped" | "public" | "event-scoped";

export interface SyncParticipant {
  /** Unique, ex. "events", "materiel_loans", "joinLinks-cache". */
  id: string;
  scope: SyncScope;
  /** Phase 1 : cache local → état réactif (peut être no-op). */
  loadCache?(): Promise<void>;
  /** Phase 2 : fetch de début de session. */
  syncInitial?(): Promise<void>;
  /**
   * Rattrapage intra-session. Chaque appel est mis en file par la lib, par
   * `collection + scopeKey` (ADR 0008 §1) : il exécute sa propre passe dans
   * l'ordre, il ne joint jamais un fetch en vol.
   */
  syncRevalidate?(): Promise<void>;
  /** Purge d'identité. Absent = jamais purgé (ex. recipes public). */
  purgeLocal?(): Promise<void>;
  /** Réparation d'élargissement de grant (ADR 0001). */
  resetCursorAndSync?(): Promise<void>;
}

export class SyncRegistry {
  #participants = new Map<string, SyncParticipant>();

  /** Idempotent par id : ré-enregistrer remplace (singletons réinstanciés). */
  register(p: SyncParticipant): void {
    this.#participants.set(p.id, p);
  }

  /**
   * Tous les participants enregistrés, dans l'ordre d'insertion. Lecture
   * d'introspection (tests d'architecture, inventaire) — aucun tri garanti.
   */
  all(): SyncParticipant[] {
    return [...this.#participants.values()];
  }

  byScope(scope: SyncScope): SyncParticipant[] {
    return [...this.#participants.values()].filter((p) => p.scope === scope);
  }

  withCapability<K extends keyof SyncParticipant>(k: K): SyncParticipant[] {
    return [...this.#participants.values()].filter((p) => p[k] !== undefined);
  }

  get(id: string): SyncParticipant | undefined {
    return this.#participants.get(id);
  }
}

/** Singleton du registre — les stores s'y déclarent à l'instanciation. */
export const syncRegistry = new SyncRegistry();

/**
 * Noms des collections PocketBase instanciées via `createSyncCollection` —
 * déclarées à la création (léger). `teams` n'y figure pas : elle est syncée
 * à la main dans NativeTeamsStore, participant sans collection déclarée.
 */
const declaredCollectionNames = new Set<string>();

/** Appelé par `createSyncCollection` — pas par les stores. */
export function declareSyncedCollection(name: string): void {
  declaredCollectionNames.add(name);
}

export function registeredCollectionNames(): string[] {
  return [...declaredCollectionNames];
}
