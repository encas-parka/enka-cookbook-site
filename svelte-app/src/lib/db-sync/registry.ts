/**
 * db-sync — Registre SyncManager (ADR 0005)
 *
 * Chaque participant du cycle de synchronisation déclare UNE FOIS ses
 * capacités (`loadCache`, `syncInitial`, `syncRevalidate`, `setupRealtime`,
 * `resetRealtime`, `purgeLocal`, `resetCursorAndSync`), son scope et son état
 * `realtime`. Les listes codées en dur des orchestrateurs sont mortes : boot,
 * login, resync, purge et reset `team_joined` itèrent des requêtes sur ce
 * registre (`session-orchestrator.ts`).
 *
 * Self-registration : les singletons de stores s'enregistrent à leur
 * instanciation (wrapping des méthodes existantes, idempotent par id), les
 * participants non-collection (caches applicatifs, topics custom) depuis
 * GlobalState. Pas de DI, pas de câblage central.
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
  /** Phase 3 : SSE. Idempotent. */
  setupRealtime?(): Promise<void>;
  /**
   * État de la **déclaration** realtime, pas celui du transport : `true`
   * quand le participant n'a **rien à armer** — soit une souscription est
   * enregistrée (elle sera soumise au prochain PB_CONNECT), soit le scope
   * courant n'a rien à maintenir (event-scoped hors event, visiteur). Une
   * coupure réseau ne le repasse jamais à `false`. La vivacité (socket haute
   * + soumission acceptée) se lit via `isLive()` de la collection, jamais ici
   * (ADR 0007 § 3). `ensureRealtime` appelle `setupRealtime` pour tout
   * participant à `false`.
   */
  readonly realtimeActive: boolean;
  /**
   * Oublie les déclarations realtime après une remise à zéro du transport
   * (`pb.realtime.unsubscribe()` global) : invalide l'état app-side **sans**
   * appeler les handles SDK (déjà détruits) et **sans** toucher aux données.
   * Requis avec `setupRealtime` (assertion d'architecture) : un participant
   * qui sait armer doit savoir se laisser oublier, sinon la récupération 403
   * le laisse `realtimeActive = true` sur une souscription morte.
   */
  resetRealtime?(): void;
  /**
   * Vivacité du direct (ADR 0007 §3) — getter, lu au moment du verdict de
   * statut. `true` quand ce que le participant a réellement à maintenir est
   * vivant : socket haute et soumissions acceptées. Un participant sans
   * souscription à maintenir (event-scoped hors event ouvert, visiteur) rend
   * `true` — il ne doit pas dégrader le statut de session. Requis dès que
   * `setupRealtime` est déclaré : l'omettre ferait dire « connecté » sans
   * preuve, le test d'architecture le refuse. Absent = participant sans
   * déclaration realtime : le statut l'ignore.
   */
  readonly realtimeLive?: boolean;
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
