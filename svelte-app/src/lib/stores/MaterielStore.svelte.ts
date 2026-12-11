import { liveQuery } from "dexie";
import type { Subscription } from "dexie";
import type { Materiel, MaterielLoan } from "$lib/types/pb";
import type {
  EnrichedMateriel,
  EnrichedMaterielLoan,
  MaterielLoanItem,
  MaterielLoanModification,
  MaterielLoanStatusUnion,
} from "$lib/types/materiel.types";
import {
  enrichMateriel,
  enrichLoanFromDb,
  calculateLoanedQuantityForPeriod,
  parseLoanModificationsFromDb,
} from "$lib/utils/materiel.utils";
import {
  getLoanReferenceIdentity,
  isTerminalLoanStatus,
} from "$lib/utils/loan-lifecycle";
import { materielTypeLabels } from "$lib/utils/share-utils";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { deriveCatalogRef } from "$lib/utils/materiel-search";
import { globalState } from "./GlobalState.svelte";
import { teamsStore } from "./TeamsStore.svelte";
import { eventMaterielStore } from "./EventMaterielStore.svelte";
import {
  createSyncBatch,
  createSyncCollection,
  db,
  mergeByKey,
  mirrorGuarded,
  pb,
  passVerdict,
  RecordConflictError,
  RecordForbiddenError,
  RecordReferencedError,
  RecordValidationError,
  syncRegistry,
  SyncBatchLimitError,
  type PassOutcome,
  type PbSyncBatch,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  reconcileIntent,
  type IntentKey,
} from "$lib/db-sync/intent-key";

/**
 * MaterielStore — Gestion du matériel avec Svelte 5 + aw-sync
 *
 * Architecture :
 * - 1 liveQuery Dexie observe 2 tables (materiels, materielLoans)
 * - #raw ($state) : données brutes synchronisées, écrites par le handler liveQuery
 * - #enrichedMateriels / #enrichedLoans ($derived) : enrichissement pur
 * - Listes filtrées ($derived) : vues dérivées
 *
 * Flux :
 *   liveQuery(2 tables) → #raw ($state) → #enriched ($derived) → filtered ($derived)
 *   CRUD → Appwrite → realtime → Dexie → liveQuery → #raw
 *
 * Note : bridgeToMap n'est PAS utilisé ici car les données enrichies
 * dépendent de 2 tables croisées. Un $state + $derived est plus adapté
 * qu'une SvelteMap qui serait immédiatement détruite par la chaîne $derived.
 */

/**
 * Échec typé d'une écriture de prêt portant aussi sa projection
 * event_materiel. Le lot multi-collections est refusé ou annulé en bloc : ni
 * le prêt, ni la projection n'ont été enregistrés. L'appelant (modal) porte le
 * message métier et peut proposer de réessayer.
 */
export class EventMaterielSyncError extends Error {
  constructor(message: string, options: { cause: unknown }) {
    super(message, options);
    this.name = "EventMaterielSyncError";
  }
}

const LOAN_SYNC_FAILED_MESSAGE =
  "L'opération sur la réservation et la liste du matériel de l'événement a échoué. Aucune modification n'a été appliquée.";
const LOAN_BATCH_TOO_LARGE_MESSAGE =
  "Cette réservation contient trop de matériels pour être enregistrée en une seule transaction. Réduisez le nombre de lignes puis réessayez.";
const LOAN_APPLIED_REPAIR_FAILED_MESSAGE =
  "La réservation a été enregistrée, mais l'affichage local n'a pas pu être rafraîchi. Rechargez la page.";

/** Champs modifiables d'un prêt — partagé par la voie publique et la voie interne. */
interface LoanUpdateInput {
  startDate?: string;
  endDate?: string;
  expectedReturnDate?: string | null;
  materiels?: MaterielLoanItem[];
  status?: MaterielLoanStatusUnion;
  notes?: string;
  returnedAt?: string;
  completedAt?: string;
  completedById?: string | null;
  completedByName?: string | null;
  returnNotes?: string;
  eventId?: string | null;
  eventName?: string | null;
}

/**
 * Un échec de `send()` ne prouve pas que le lot n'a pas committé : seule une
 * réponse serveur 4xx (transaction annulée) ou le refus client de la limite
 * le prouvent. Réseau, timeout, statut absent ou 5xx laissent le doute, et
 * l'appelant doit relire le serveur avant de conclure.
 */
function isDefinitelyNotCommitted(err: unknown): boolean {
  if (err instanceof SyncBatchLimitError) return true;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && status >= 400 && status < 500;
}

/** Erreur métier d'une écriture de prêt, du cas le plus actionnable au générique. */
function toLoanWriteError(err: unknown): EventMaterielSyncError {
  return new EventMaterielSyncError(
    err instanceof SyncBatchLimitError
      ? LOAN_BATCH_TOO_LARGE_MESSAGE
      : LOAN_SYNC_FAILED_MESSAGE,
    { cause: err },
  );
}

const LOAN_DATE_FIELDS = new Set([
  "startDate",
  "endDate",
  "expectedReturnDate",
  "returnedAt",
  "completedAt",
]);

/** Égalité sémantique des lignes d'un prêt (les ids sont la clé). */
function loanItemsMatch(server: unknown, expected: unknown): boolean {
  if (!Array.isArray(server) || !Array.isArray(expected)) return false;
  if (server.length !== expected.length) return false;
  return expected.every((item, index) => {
    const actual = server[index] as MaterielLoanItem | undefined;
    const wanted = item as MaterielLoanItem;
    return (
      actual?.materielId === wanted.materielId &&
      (actual?.materielName ?? "") === (wanted.materielName ?? "") &&
      actual?.quantity === wanted.quantity &&
      (actual?.lostQuantity ?? 0) === (wanted.lostQuantity ?? 0) &&
      (actual?.brokenQuantity ?? 0) === (wanted.brokenQuantity ?? 0)
    );
  });
}

/**
 * Le journal serveur porte-t-il les entrées attendues ? Comparaison
 * sémantique par `entryId` : le hook serveur peut avoir reconstruit les
 * entrées (acteur et horodatage forcés), seul l'identifiant stable généré à
 * la construction du payload prouve que le lot a committé.
 */
function loanModificationsMatch(server: unknown, expected: unknown): boolean {
  if (!Array.isArray(expected)) return false;
  const entries = parseLoanModificationsFromDb(server);
  const present = new Set(entries.map((entry) => entry.entryId));
  return expected.every((entry) => {
    const entryId = (entry as MaterielLoanModification)?.entryId;
    return typeof entryId === "string" && present.has(entryId);
  });
}

/**
 * Un champ serveur porte-t-il la valeur demandée ? Les champs texte vides et
 * `null` sont équivalents (PocketBase renvoie `""`), les dates sont comparées
 * en instants (le serveur normalise le format ISO).
 */
function loanFieldMatches(
  field: string,
  server: unknown,
  expected: unknown,
): boolean {
  if (field === "materiels") return loanItemsMatch(server, expected);
  if (field === "modifications")
    return loanModificationsMatch(server, expected);
  if (expected == null) return server == null || server === "";
  if (LOAN_DATE_FIELDS.has(field)) {
    if (typeof server !== "string" || typeof expected !== "string") {
      return false;
    }
    const left = Date.parse(server);
    const right = Date.parse(expected);
    return !Number.isNaN(left) && !Number.isNaN(right) && left === right;
  }
  return server === expected;
}

/** Le record serveur reflète-t-il toute la mise à jour demandée ? */
function loanUpdateApplied(
  server: MaterielLoan,
  expected: Record<string, unknown>,
): boolean {
  const record = server as unknown as Record<string, unknown>;
  return Object.entries(expected).every(([field, value]) =>
    loanFieldMatches(field, record[field], value),
  );
}

/**
 * Message métier d'un refus de suppression : le hook serveur est la garantie,
 * l'application seule décide de la formulation (aucun texte serveur affiché).
 */
const REFERENCED_MATERIEL_MESSAGE =
  "Ce matériel est encore prêté : terminez ou annulez l'emprunt en cours avant de le supprimer.";
const FORBIDDEN_MATERIEL_MESSAGE =
  "Vous n'avez pas les droits pour supprimer ce matériel.";

/**
 * Traduit le rejet typé d'une suppression en message utilisateur. Les erreurs
 * non classées retournent `undefined` : l'appelant garde son libellé générique.
 */
export function resolveMaterielDeleteError(err: unknown): string | undefined {
  if (err instanceof RecordReferencedError) return REFERENCED_MATERIEL_MESSAGE;
  if (err instanceof RecordForbiddenError) return FORBIDDEN_MATERIEL_MESSAGE;
  return undefined;
}

const CONFLICT_MATERIEL_MESSAGE =
  "Ce matériel entre en conflit avec un enregistrement existant.";
const VALIDATION_MATERIEL_MESSAGE =
  "Les informations du matériel sont invalides.";
const FORBIDDEN_MATERIEL_WRITE_MESSAGE =
  "Vous n'avez pas les droits pour modifier ce matériel.";

/**
 * Message métier d'un refus d'écriture du matériel. Les erreurs non classées
 * retournent `undefined` : l'appelant choisit son repli (typiquement
 * `describeActionError`), jamais le texto serveur.
 */
export function resolveMaterielWriteError(err: unknown): string | undefined {
  if (err instanceof EventMaterielSyncError) return err.message;
  if (err instanceof RecordConflictError) return CONFLICT_MATERIEL_MESSAGE;
  if (err instanceof RecordValidationError) return VALIDATION_MATERIEL_MESSAGE;
  if (err instanceof RecordForbiddenError) {
    return FORBIDDEN_MATERIEL_WRITE_MESSAGE;
  }
  return undefined;
}

export class MaterielStore {
  // aw-sync collections (CRUD + sync Appwrite ↔ Dexie)
  #materielCollection = createSyncCollection<Materiel>(
    pb,
    db.materiels,
    "materiel",
    {
      requiresIdentity: true,
      sessionCursor: true,
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    },
  );

  #loanCollection = createSyncCollection<MaterielLoan>(
    pb,
    db.materielLoans,
    "materiel_loan",
    {
      requiresIdentity: true,
      sessionCursor: true,
      // Voie mono : le journal se rejoue par entrée — une passe concurrente
      // ne perd jamais l'entrée d'un autre acteur (le hook serveur fait la
      // même fusion append-only pour la voie en lot, sans merge client).
      mergeStrategies: {
        modifications: mergeByKey<MaterielLoanModification>("entryId"),
      },
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    },
  );

  // Single liveQuery subscription (observes both tables)
  #subscription: Subscription | null = null;

  // Reactive raw data — written by liveQuery, consumed by $derived
  #raw = $state<{ materiels: Materiel[]; loans: MaterielLoan[] }>({
    materiels: [],
    loans: [],
  });

  // État réactif
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);

  constructor() {
    // Déclaration SyncManager (ADR 0005) : 2 participants — le store pilote
    // les deux collections (materiel + materiel_loan) avec les mêmes phases,
    // resetCursorAndSync remet les deux curseurs. Idempotent par id.
    const store = this;
    for (const id of ["materiel", "materiel_loan"] as const) {
      syncRegistry.register({
        id,
        scope: "auth-scoped",
        loadCache: () => store.loadCache(),
        syncInitial: () => store.syncInitial(),
        syncRevalidate: () => store.syncRevalidate(),
        purgeLocal: () => store.purgeLocal(),
        resetCursorAndSync: () => store.resetCursorAndSync(),
      });
    }
  }

  /**
   * Verdict attribué à la passe qui a émis l'issue. Les deux collections
   * partagent le même observateur : chaque passe porte le sien, une abandonnée
   * n'écrasant pas le verdict d'une passe complétée.
   */
  #recordPassOutcome(outcome: PassOutcome): void {
    const verdict = passVerdict(outcome);
    if (verdict === "success") {
      this.#error = null;
      this.#syncFailed = false;
    } else if (verdict === "failure") {
      this.#syncFailed = true;
    }
  }

  // Getters simples
  get loading() {
    return this.#loading;
  }
  get error() {
    return this.#error;
  }
  get isInitialized() {
    return this.#isInitialized;
  }
  /**
   * Verdict de la dernière passe réseau. Distingue « vide » (false) de
   * « non chargé » (true) et de « pas encore de verdict » (null) sans
   * réutiliser `error`, réservé aux pages non rendables (ADR 0009 — canal par information).
   */
  get syncFailed(): boolean | null {
    return this.#syncFailed;
  }
  get isRealtimeActive() {
    return (
      this.#materielCollection.isRegistered() &&
      this.#loanCollection.isRegistered()
    );
  }
  get count() {
    return this.#enrichedMateriels.length;
  }

  // =============================================================================
  // ENRICHED DERIVED DATA
  // =============================================================================

  /** All materiels enriched with loan data (hard delete — plus de flag soft) */
  #enrichedMateriels = $derived.by(() =>
    this.#raw.materiels.map((m) => enrichMateriel(m, this.#liveLoans)),
  );

  /**
   * Prêts vivants. Le hard delete (ADR 0006) supprime la row locale (SSE
   * delete, 404 d'update, remove) : plus de marqueur `deleted` à filtrer.
   * Ne filtre PAS #enrichedLoans : les vues UI voient le prêt complet.
   */
  #liveLoans = $derived(this.#raw.loans);

  /** All loans enriched with parsed materielItems */
  #enrichedLoans = $derived.by(() =>
    this.#raw.loans.map((l) => enrichLoanFromDb(l)),
  );

  // Public reactive lists
  get materiels() {
    return this.#enrichedMateriels;
  }

  get loans() {
    return this.#enrichedLoans;
  }

  // Matériels partageables des autres équipes
  #shareableMaterielsList = $derived.by(() => {
    if (!globalState.userId) return [];
    const myTeamIds = teamsStore.myTeams.map((t) => t.id);
    return this.#enrichedMateriels.filter((m) => {
      const isShareableWithMyTeams = m.shareableWith?.some((teamId) =>
        myTeamIds.includes(teamId),
      );
      return (
        isShareableWithMyTeams && !(m.teamId && myTeamIds.includes(m.teamId))
      );
    });
  });
  get shareableMateriels() {
    return this.#shareableMaterielsList;
  }

  // =============================================================================
  // FILTRAGE PAR OWNER
  // =============================================================================

  getAvailableMaterielsByOwner(teamId: string): EnrichedMateriel[] {
    // La disponibilité calculée décide seule (ADR 0003) : plus aucun filtre
    // de statut — l'enrichissement soustrait déjà les unités en réparation.
    return this.#enrichedMateriels.filter(
      (m) => m.teamId === teamId && m.isAvailable,
    );
  }

  getMaterielsByOwner(teamId: string): EnrichedMateriel[] {
    return this.#enrichedMateriels.filter((m) => m.teamId === teamId);
  }

  getAvailableMaterielsForPeriod(
    teamId: string,
    startDate: string,
    endDate: string,
    excludeLoanId?: string,
    now: Date = new Date(),
  ): Array<EnrichedMateriel & { availableForPeriod: number }> {
    const allLoans = this.#liveLoans;

    return this.#enrichedMateriels
      .filter((m) => m.teamId === teamId)
      .map((materiel) => {
        const loanedQuantity = calculateLoanedQuantityForPeriod(
          materiel.id,
          allLoans,
          startDate,
          endDate,
          excludeLoanId,
          now,
        );
        // Stock inconnu (null) traité comme 0 — conservateur. La réparation
        // se soustrait ici directement, PAS via availableQuantity : celui-ci
        // compte les emprunts ACTIFS à now, pas ceux chevauchant la période.
        const availableForPeriod =
          (materiel.quantity ?? 0) -
          loanedQuantity -
          (materiel.repairQuantity ?? 0);
        return { ...materiel, availableForPeriod };
      })
      .filter((m) => m.availableForPeriod > 0);
  }

  // =============================================================================
  // LIVEQUERY OBSERVATION
  // =============================================================================

  /**
   * Arme l'observation liveQuery sur les 2 tables Dexie (même transaction).
   * Idempotent : une souscription vivante n'est pas remplacée — la relance
   * depuis `loadCache` (boot, login) ne doit pas produire de second pont.
   * Jamais au constructeur : l'observation vivrait avant la purge d'identité
   * du boot (ADR 0009 — observation Dexie avant le réseau).
   */
  #observeCache() {
    if (this.#subscription) return;

    this.#subscription = liveQuery(async () => {
      const [materiels, loans] = await Promise.all([
        db.materiels.toArray(),
        db.materielLoans.toArray(),
      ]);
      return { materiels, loans };
    }).subscribe({
      next: (data) => {
        this.#raw = data;
      },
      error: (err) => {
        console.error("[MaterielStore] liveQuery error:", err);
      },
    });
  }

  // =============================================================================
  // INITIALISATION (3 PHASES)
  // =============================================================================

  async loadCache(): Promise<void> {
    // Cache-first (ADR 0009 — observation Dexie avant le réseau) : l'observation démarre ici, après la purge
    // d'identité de l'orchestrateur et avant tout réseau. Le contenu Dexie
    // s'affiche même si la passe réseau échoue.
    this.#observeCache();
    // Déclaration de session depuis le chemin de données (boot/login).
    await this.setupRealtime().catch((err) =>
      console.error("[MaterielStore] Déclaration realtime échouée:", err),
    );
    if (this.#isInitialized) return;

    this.#loading = true;
    this.#error = null;

    try {
      if (!globalState.userId) {
        this.#isInitialized = true;
        return;
      }

      console.log("[MaterielStore] Cache chargé (Dexie)");
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de chargement du cache";
      console.error("[MaterielStore] LoadCache error:", err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Phase 2 : sync de session (ADR 0001 « curseurs de session ») — les
   * fetchs des deux collections repartent de l'époque (curseurs ignorés par
   * la collection en session) : tout ce qui a été manqué pendant l'absence
   * (mutations ET élargissements de grant) est rattrapé ici, une fois par
   * session. Toggle `this.#loading` autour de la revalidation.
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.syncRevalidate(true));
  }

  /**
   * Revalidation silencieuse (delta sync, sans toggle loading — pas de flash
   * UI skeleton). Les appels concurrents sont sérialisés par la file du
   * moteur (collection + périmètre) : chacun exécute son fetch, dans l'ordre.
   * Rethrow pour laisser l'appelant (orchestrateur de resync) décider du
   * signalement.
   * Un changement d'identité en vol abandonne la passe dans la barrière de la
   * lib : ni données ni verdict ne sont écrits pour l'identité entrante.
   * `forceFull` asserte un début de session : full inconditionnel des deux
   * collections (le filet TTL des sessions longévives vit dans chacune). Un
   * full qui survient pendant un delta part après lui.
   */
  async syncRevalidate(forceFull = false): Promise<void> {
    return this.#runRevalidation(forceFull);
  }

  /**
   * Action « Réessayer » d'une page dont les données n'ont jamais pu être
   * lues : relance la passe initiale et absorbe le rejet. Le verdict
   * `syncFailed` et la console portent l'échec, pas le bouton.
   */
  async retry(): Promise<void> {
    try {
      await this.syncInitial();
    } catch {
      // L'état et le log de la passe documentent l'échec.
    }
  }

  async #runRevalidation(forceFull: boolean): Promise<void> {
    // Hors périmètre (visiteur) : passes `skipped`, sans erreur ni verdict.
    if (!globalState.userId) return;

    this.#error = null;

    try {
      await this.#materielCollection.revalidate(undefined, forceFull);
      await this.#loanCollection.revalidate(undefined, forceFull);
    } catch (err) {
      // Le verdict est porté par l'issue de la passe qui a échoué ; ce catch
      // ne juge pas l'identité courante.
      console.error("[MaterielStore] SyncRevalidate error:", err);
      throw err;
    }
  }

  async #runWithLoading(work: () => Promise<void>): Promise<void> {
    this.#loading = true;
    try {
      return await work();
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Invalide les curseurs delta (materiel + materiel_loan) puis
   * resynchronise, SANS vider les tables locales (pas de fenêtre d'état
   * vide). À appeler quand le périmètre autorisé s'élargit SANS toucher aux
   * records (join d'équipe : `teamId.members`) : leur `updated` antérieur
   * au curseur est invisible au delta comme au SSE.
   */
  async resetCursorAndSync(): Promise<void> {
    await this.#materielCollection.resetCursor();
    await this.#loanCollection.resetCursor();
    await this.syncRevalidate();
  }

  async setupRealtime(): Promise<void> {
    if (!globalState.isAuthenticated) return;
    if (this.isRealtimeActive) {
      console.log("[MaterielStore] Realtime déjà configuré");
      return;
    }

    try {
      // Idempotent par collection : une seule des deux peut avoir échoué.
      if (!this.#materielCollection.isRegistered()) {
        this.#materielCollection.subscribe();
      }
      if (!this.#loanCollection.isRegistered()) {
        this.#loanCollection.subscribe();
      }
      console.log("[MaterielStore] Realtime configuré");
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de configuration realtime";
      console.error("[MaterielStore] SetupRealtime error:", err);
      throw err;
    }
  }

  async initialize(): Promise<void> {
    await this.loadCache();
    await this.syncInitial();
    await this.setupRealtime();
  }

  // =============================================================================
  // API PUBLIQUE - MATERIELS
  // =============================================================================

  getMaterielById(materielId: string): EnrichedMateriel | undefined {
    return this.#enrichedMateriels.find((m) => m.id === materielId);
  }

  getLoanById(loanId: string): EnrichedMaterielLoan | undefined {
    // Hard delete : la row locale n'existe plus quand le prêt est supprimé
    // (SSE delete / remove) — aucune exclusion soft à vérifier.
    return this.#enrichedLoans.find((l) => l.id === loanId);
  }

  async createMateriel(
    data: {
      name: string;
      description?: string;
      type?: string;
      quantity: number;
      location?: string;
      shareableWith?: string[];
      teamId?: string | null;
      /** Slug catalogue explicite ; sinon dérivé du nom exact à la création. */
      catalogRef?: string;
    },
    intent?: IntentKey,
    slot = "default",
  ): Promise<EnrichedMateriel> {
    this.#loading = true;
    this.#error = null;

    try {
      if (!globalState.userId) {
        throw new Error("Utilisateur non connecté");
      }

      const doc = await createWithIntent(
        this.#materielCollection,
        {
          name: data.name,
          description: data.description || null,
          type: data.type || null,
          quantity: data.quantity,
          location: data.location || null,
          shareableWith: data.shareableWith || null,
          teamId: data.teamId || null,
          ownerUser: globalState.userId,
          createdBy: globalState.userId,
          isStorage: false,
          storeIn: null,
          // catalogRef (ADR 0022) : slug du catalogue dérivé du nom exact,
          // "" hors catalogue. Ecrit a la creation seulement (pas de backfill).
          catalogRef:
            data.catalogRef ??
            deriveCatalogRef(data.name, MATERIEL_CATALOG) ??
            "",
        } as Omit<Materiel, "id" | "created" | "updated">,
        intent?.key(slot) ?? newPbId(),
        { accept: (record) => record.createdBy === globalState.userId },
      );

      // Return enriched (will also update via liveQuery)
      return enrichMateriel(doc, this.#liveLoans);
    } catch (err) {
      this.#error = err instanceof Error ? err.message : "Erreur de création";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async updateMateriel(
    materielId: string,
    data: {
      name?: string;
      description?: string;
      type?: string;
      quantity?: number;
      location?: string;
      shareableWith?: string[];
      owner?: string;
      /** Slug catalogue, ou "" pour détacher (ADR 0022). */
      catalogRef?: string;
    },
  ): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      await this.#materielCollection.update(
        materielId,
        data as Partial<Materiel>,
      );
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de mise à jour";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async deleteMateriel(materielId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      // Hard delete (ADR 0006) : le hook tombstone serveur propage le delete
      // aux autres clients ; plus de flag `deleted` soft côté store.
      await this.#materielCollection.remove(materielId);
    } finally {
      // Pas d'écriture de #error ici : l'échec typé appartient à l'appelant
      // (modale), qui décide du message métier — sinon il fuit vers toutes
      // les pages matériel.
      this.#loading = false;
    }
  }

  /**
   * Remise en service : N exemplaires réparés redeviennent empruntables
   * (repairQuantity −= N, quantity inchangée).
   */
  async returnToService(materielId: string, quantity: number): Promise<void> {
    await this.#adjustRepairQuantity(materielId, quantity, false);
  }

  /**
   * Réforme : N exemplaires jugés irréparables deviennent manquants — ils
   * quittent le stock (quantity −= N) autant que la réparation.
   */
  async scrapUnits(materielId: string, quantity: number): Promise<void> {
    await this.#adjustRepairQuantity(materielId, quantity, true);
  }

  /**
   * Geste partagé des deux fermetures de cycle (ADR 0003). La garde
   * 1 ≤ N ≤ repairQuantity est côté client : une violation est un bug
   * d'appel et lève sans aucune écriture. En réforme le stock est borné
   * à 0 — un stock négatif n'a pas de sens physique.
   */
  async #adjustRepairQuantity(
    materielId: string,
    quantity: number,
    scrapFromStock: boolean,
  ): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      const current = this.#raw.materiels.find((m) => m.id === materielId);
      const repairQuantity = current?.repairQuantity ?? 0;
      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > repairQuantity
      ) {
        throw new Error(
          `Quantité invalide : 1 à ${repairQuantity} exemplaire(s) en réparation.`,
        );
      }

      const patch: Partial<Materiel> = {
        repairQuantity: repairQuantity - quantity,
      };
      if (scrapFromStock) {
        patch.quantity = Math.max(0, (current?.quantity ?? 0) - quantity);
      }
      await this.#materielCollection.update(materielId, patch);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de mise à jour";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  // =============================================================================
  // API PUBLIQUE - LOANS
  // =============================================================================

  async createLoan(
    data: {
      startDate: string;
      endDate: string;
      responsibleId: string;
      responsibleName: string;
      ownerId: string;
      ownerName: string;
      materiels: MaterielLoanItem[];
      notes?: string;
      status?: "asked" | "accepted";
      eventId?: string | null;
      eventName?: string | null;
    },
    intent?: IntentKey,
  ): Promise<EnrichedMaterielLoan> {
    this.#loading = true;

    try {
      const userId = globalState.userId;
      if (!userId) {
        throw new Error("Utilisateur non connecté");
      }

      const loanKey = intent?.key() ?? newPbId();
      const eventId = data.eventId ?? null;
      const projectsToEvent = Boolean(eventId && data.materiels.length > 0);

      // Prêt et projection dans UN lot : le serveur les committe ensemble ou
      // pas du tout — plus de compensation ni de prêt fantôme.
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      batch.collection("materiel_loan").create({
        id: loanKey,
        startDate: data.startDate,
        endDate: data.endDate,
        responsibleId: data.responsibleId,
        responsibleName: data.responsibleName,
        ownerId: data.ownerId,
        ownerName: data.ownerName,
        materiels: [...data.materiels],
        notes: data.notes || null,
        status: data.status || "asked",
        completedAt: null,
        completedById: null,
        completedByName: null,
        modifications: [],
        returnedAt: null,
        returnNotes: null,
        eventId,
        eventName: data.eventName || null,
        borrowerUser: userId,
        createdBy: userId,
      });
      if (projectsToEvent) {
        await eventMaterielStore.stageLoanProjection(
          batch,
          {
            loanId: loanKey,
            eventId: eventId!,
            materiels: data.materiels,
            responsibleName: data.responsibleName,
            ownerName: data.ownerName,
            userId,
          },
          // Le prêt n'existe pas encore côté serveur : aucune projection
          // antérieure à relire, la planification reste purement locale.
          { reconcileServer: false },
        );
      }

      try {
        const { records } = await batch.send();
        return enrichLoanFromDb(records[0] as unknown as MaterielLoan);
      } catch (err) {
        if (err instanceof SyncBatchLimitError) {
          // Refus client AVANT tout envoi : rien n'a pu committer.
          if (projectsToEvent) throw toLoanWriteError(err);
          throw err;
        }
        // Réponse perdue : le lot a pu committer (prêt ET projection, même
        // transaction). La clé d'intention retrouve le prêt ; la projection
        // est réparée par relecture serveur, sans réécrire ni dupliquer.
        const reconciled = await reconcileIntent(
          this.#loanCollection,
          loanKey,
          {
            accept: (record) => record.borrowerUser === userId,
          },
        );
        if (!reconciled) {
          if (projectsToEvent) throw toLoanWriteError(err);
          throw err;
        }
        if (projectsToEvent) {
          try {
            await eventMaterielStore.repairLoanProjection(loanKey);
          } catch (repairErr) {
            throw new EventMaterielSyncError(
              LOAN_APPLIED_REPAIR_FAILED_MESSAGE,
              { cause: repairErr },
            );
          }
        }
        return enrichLoanFromDb(reconciled);
      }
    } finally {
      // Pas d'écriture de #error ici : l'échec appartient à l'appelant (modal
      // ou action de page) qui l'affiche lui-même — sinon il fuit vers les
      // pages loans/materiel, toutes équipes confondues.
      this.#loading = false;
    }
  }

  /**
   * Voie interne d'écriture du prêt : enregistre la mise à jour dans `batch`
   * **sans redéclencher la projection** event_materiel. Réservé aux opérations
   * qui portent déjà la projection (ou son retrait) dans le même lot — le
   * public `updateLoan` reste le seul point qui projette.
   */
  stageLoanUpdate(
    batch: PbSyncBatch,
    loanId: string,
    data: Partial<MaterielLoan>,
  ): Record<string, unknown> {
    const enriched = this.#enrichLoanPatch(
      loanId,
      data as unknown as Record<string, unknown>,
    );
    batch.collection("materiel_loan").update(loanId, enriched);
    return enriched;
  }

  /**
   * Enrichissement de traçabilité d'un patch de prêt — invoqué aux deux
   * funnels d'écriture (`stageLoanUpdate` pour toutes les voies en lot,
   * branche mono-collection de `updateLoan`), jamais dans `#stageLoanWrite`
   * : un seul append par payload construit, l'`entryId` généré ici est celui
   * que la réconciliation sur réponse perdue vérifie.
   *
   * Entrée ajoutée seulement si l'acteur courant diffère de l'identité de
   * référence du prêt (`responsibleId ?? borrowerUser ?? createdBy`) et que
   * la transition n'est pas terminale — la clôture est portée par le tampon
   * `completedAt`/`completedBy*`, pas par le journal. Abstention si le prêt
   * local ou son identité de référence est inconnu. `accepted` quand le
   * patch ne porte que le statut déclencheur, sinon `amended`.
   */
  #enrichLoanPatch(
    loanId: string,
    patch: Record<string, unknown>,
  ): Record<string, unknown> {
    if (
      typeof patch.status === "string" &&
      isTerminalLoanStatus(patch.status)
    ) {
      return patch;
    }
    const meaningful = Object.keys(patch).filter(
      (field) => field !== "modifications",
    );
    if (meaningful.length === 0) return patch;

    const current = this.getLoanById(loanId);
    if (!current) return patch;
    const reference = getLoanReferenceIdentity(current);
    if (!reference) return patch;

    const actorId = globalState.userId;
    if (!actorId || actorId === reference) return patch;

    const existing = parseLoanModificationsFromDb(current.modifications);
    const knownIds = new Set(existing.map((entry) => entry.entryId));
    let entryId = newPbId();
    while (knownIds.has(entryId)) entryId = newPbId();

    const entry: MaterielLoanModification = {
      entryId,
      at: new Date().toISOString(),
      actorId,
      actorName: globalState.userName || "",
      action:
        meaningful.length === 1 && patch.status === "accepted"
          ? "accepted"
          : "amended",
    };
    return { ...patch, modifications: [...existing, entry] };
  }

  /**
   * Tampon de clôture pour le miroir optimiste — le hook serveur le re-force
   * depuis la session, le client le pose pour que l'état local reflète la
   * clôture avant la réponse. Rempli systématiquement, responsable inclus :
   * `null`/vide signifie inconnu ou historique, jamais « clos par le
   * responsable » déduit.
   */
  #closureStamp(atIso: string): {
    completedAt: string;
    completedById: string | null;
    completedByName: string | null;
  } {
    return {
      completedAt: atIso,
      completedById: globalState.userId || null,
      completedByName: globalState.userName || null,
    };
  }

  /** Champs de prêt mis à jour — un seul constructeur pour les deux voies. */
  #buildLoanUpdate(data: LoanUpdateInput): Record<string, unknown> {
    const updateData: Record<string, unknown> = {};
    if (data.startDate !== undefined) updateData.startDate = data.startDate;
    if (data.endDate !== undefined) updateData.endDate = data.endDate;
    if (data.expectedReturnDate !== undefined)
      updateData.expectedReturnDate = data.expectedReturnDate;
    if (data.materiels !== undefined)
      updateData.materiels = [...data.materiels];
    if (data.status !== undefined) updateData.status = data.status as string;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.returnedAt !== undefined) updateData.returnedAt = data.returnedAt;
    if (data.completedAt !== undefined)
      updateData.completedAt = data.completedAt;
    if (data.completedById !== undefined)
      updateData.completedById = data.completedById;
    if (data.completedByName !== undefined)
      updateData.completedByName = data.completedByName;
    if (data.returnNotes !== undefined)
      updateData.returnNotes = data.returnNotes;
    if (data.eventId !== undefined) updateData.eventId = data.eventId;
    if (data.eventName !== undefined) updateData.eventName = data.eventName;
    return updateData;
  }

  /**
   * Enregistre dans `batch` la mise à jour du prêt ET les écritures de
   * projection qu'elle implique (retrait de l'ancien event, création/mise à
   * jour/retrait des lignes du nouvel event). Le lot n'est pas envoyé ici :
   * `updateLoan` et `completeLoanWithReturn` y ajoutent leurs propres jambes
   * (stock) avant `send`.
   */
  async #stageLoanWrite(
    batch: PbSyncBatch,
    loanId: string,
    data: LoanUpdateInput,
  ): Promise<Record<string, unknown>> {
    const currentLoan = this.getLoanById(loanId);
    const oldEventId = currentLoan?.eventId || null;
    const newEventId = data.eventId !== undefined ? data.eventId : oldEventId;

    // L'enrichissement de traçabilité vit dans `stageLoanUpdate` seul ; le
    // patch retourné est celui que la réconciliation sur réponse perdue
    // compare au record serveur (même `entryId` que le payload envoyé).
    const enriched = this.stageLoanUpdate(
      batch,
      loanId,
      this.#buildLoanUpdate(data) as Partial<MaterielLoan>,
    );

    if (data.eventId === undefined && data.materiels === undefined) {
      return enriched;
    }

    const materiels = data.materiels || currentLoan?.materielItems || [];
    if (oldEventId && oldEventId !== newEventId) {
      await eventMaterielStore.stageLoanRemoval(batch, loanId, oldEventId);
    }
    if (newEventId && materiels.length > 0) {
      await eventMaterielStore.stageLoanProjection(batch, {
        loanId,
        eventId: newEventId,
        materiels,
        responsibleName: currentLoan?.responsibleName || "",
        ownerName: currentLoan?.ownerName || "",
        userId: globalState.userId || "",
      });
    } else if (newEventId) {
      // Liste de matériels vidée : la projection de l'event n'a plus de ligne.
      await eventMaterielStore.stageLoanRemoval(batch, loanId, newEventId);
    } else if (oldEventId) {
      await eventMaterielStore.stageLoanRemoval(batch, loanId);
    }
    return enriched;
  }

  /**
   * Après un échec de `send()` dont l'issue est inconnue, relit le prêt côté
   * serveur : si le lot a committé, le record porte toute la mise à jour
   * demandée. Le miroir local (prêt + projections) est alors réconcilié et
   * l'appelant peut rendre le succès au lieu de mentir sur un « rien n'a été
   * appliqué ». Retourne `false` quand le serveur ne reflète pas la demande.
   */
  async #reconcileLostLoanUpdate(
    loanId: string,
    expected: Record<string, unknown>,
  ): Promise<boolean> {
    try {
      // Miroir barré : le mandat est capturé avant la relecture serveur et
      // revérifié par la lib juste avant l'écriture locale. Une transition
      // d'identité n'insère pas le prêt de l'identité sortante dans le cache
      // entrant ; l'abandon n'est pas un échec, l'issue seule l'observe.
      const server = await mirrorGuarded(
        {
          view: (id) => this.#loanCollection.view(id),
          table: db.materielLoans,
        },
        loanId,
        { accept: (record) => loanUpdateApplied(record, expected) },
      );
      if (!server) return false;
      await eventMaterielStore.repairLoanProjection(loanId);
      return true;
    } catch (repairErr) {
      // Le serveur a bien la modification : le message doit le dire.
      throw new EventMaterielSyncError(LOAN_APPLIED_REPAIR_FAILED_MESSAGE, {
        cause: repairErr,
      });
    }
  }

  async updateLoan(loanId: string, data: LoanUpdateInput): Promise<void> {
    this.#loading = true;

    try {
      const projects =
        data.eventId !== undefined || data.materiels !== undefined;

      if (!projects) {
        // Modification du prêt seul : la voie unitaire garde les erreurs
        // domaine typées et n'ouvre pas de transaction inutile. L'enrichissement
        // de traçabilité est invoqué ici (second funnel) ; la voie en lot passe
        // par `stageLoanUpdate` seul — jamais les deux sur le même payload.
        const patch = this.#enrichLoanPatch(
          loanId,
          this.#buildLoanUpdate(data),
        );
        await this.#loanCollection.update(
          loanId,
          patch as Partial<MaterielLoan>,
        );
        return;
      }

      // Prêt et projection dans UN lot : plus de prêt « source de vérité »
      // avec une projection divergente. Le patch enrichi retourné par
      // `#stageLoanWrite` est l'attendu exact de la réconciliation.
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      const updateData = await this.#stageLoanWrite(batch, loanId, data);
      try {
        await batch.send();
      } catch (err) {
        // Une réponse perdue n'est pas un échec : seule une réponse 4xx (ou
        // le refus client de la limite) prouve que le lot n'a pas committé.
        if (
          !isDefinitelyNotCommitted(err) &&
          (await this.#reconcileLostLoanUpdate(loanId, updateData))
        ) {
          return;
        }
        throw toLoanWriteError(err);
      }
    } finally {
      // Pas d'écriture de #error ici : voir createLoan.
      this.#loading = false;
    }
  }

  async acceptLoan(loanId: string): Promise<void> {
    await this.updateLoan(loanId, { status: "accepted" });
  }

  async refuseLoan(loanId: string): Promise<void> {
    await this.#closeLoanWithProjectionCleanup(loanId, "refused");
  }

  async cancelLoan(loanId: string): Promise<void> {
    await this.#closeLoanWithProjectionCleanup(loanId, "canceled");
  }

  /**
   * Refus / annulation : le retrait des projections et le changement de
   * statut forment un seul lot — plus de projections orphelines si la mise à
   * jour du prêt échoue. Sans event, la voie unitaire suffit.
   */
  async #closeLoanWithProjectionCleanup(
    loanId: string,
    status: "refused" | "canceled",
  ): Promise<void> {
    const loan = this.getLoanById(loanId);
    // Tampon de clôture posé avant la bifurcation event/sans-event : les deux
    // voies portent le même instant et le même acteur (miroir optimiste ;
    // le hook serveur re-force depuis la session).
    const stamp = this.#closureStamp(new Date().toISOString());
    if (!loan?.eventId) {
      await this.updateLoan(loanId, { status, ...stamp });
      return;
    }

    const batch = createSyncBatch(pb, {
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    });
    await eventMaterielStore.stageLoanRemoval(batch, loanId);
    this.stageLoanUpdate(batch, loanId, {
      status,
      ...stamp,
    } as Partial<MaterielLoan>);
    try {
      await batch.send();
    } catch (err) {
      throw toLoanWriteError(err);
    }
  }

  async completeLoanWithReturn(
    loanId: string,
    data: {
      materiels: MaterielLoanItem[];
      returnNotes?: string;
    },
  ): Promise<void> {
    // Le stock dit la vérité unité par unité (ADR 0003) : les manquants
    // décrémentent définitivement la quantité, les exemplaires à réparer
    // incrémentent le compteur. Aucun statut n'est écrit ; un item sans
    // dommage déclaré ne reçoit AUCUNE écriture — un état saisi à la main
    // (réparation en cours) survit donc aux retours.
    // Hypothèse structurelle : un item unique par materielId et par prêt — un doublon écraserait le premier décrément (update absolu) ; vérifié : aucun doublon dans les données exportées et LoanForm ne peut pas en produire.
    // Stock, prêt et projection dans UN lot : un retour ne peut plus laisser
    // le stock décrémenté d'un prêt resté ouvert (ou l'inverse).
    const batch = createSyncBatch(pb, {
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    });
    for (const item of data.materiels) {
      const lost = item.lostQuantity || 0;
      const broken = item.brokenQuantity || 0;
      if (lost <= 0 && broken <= 0) continue;

      const current = this.#raw.materiels.find((m) => m.id === item.materielId);
      // Sans l'état courant, la projection absolue serait une corruption —
      // l'item est sauté ; la déclaration reste tracée dans le JSON du prêt
      // complété, d'où elle reste réconciliable.
      if (!current) continue;

      batch.collection("materiel").update(item.materielId, {
        // Borne 0 : une correction manuelle du stock entre création et
        // retour peut rendre le décrément supérieur au stock restant.
        quantity: Math.max(0, (current.quantity ?? 0) - lost),
        repairQuantity: (current.repairQuantity ?? 0) + broken,
      });
    }

    // Même instant pour le fait du retour (`returnedAt`) et le tampon de
    // clôture : les deux racontent le même geste, jamais deux horloges.
    const nowIso = new Date().toISOString();
    await this.#stageLoanWrite(batch, loanId, {
      status: "completed",
      returnedAt: nowIso,
      ...this.#closureStamp(nowIso),
      returnNotes: data.returnNotes,
      materiels: data.materiels,
    });

    try {
      await batch.send();
    } catch (err) {
      throw toLoanWriteError(err);
    }
  }

  async completeLoan(loanId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.updateLoan(loanId, {
      status: "completed",
      returnedAt: nowIso,
      ...this.#closureStamp(nowIso),
    });
  }

  async deleteLoan(loanId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      const loan = this.getLoanById(loanId);
      // Les projections sont des références faibles (ADR 0010) : elles
      // n'empêchent pas le delete, mais les retirer dans le même lot évite
      // de laisser des lignes d'événement orphelines en cas d'échec.
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      if (loan?.eventId) {
        await eventMaterielStore.stageLoanRemoval(batch, loanId);
      }
      batch.collection("materiel_loan").delete(loanId);
      try {
        await batch.send();
      } catch (err) {
        throw toLoanWriteError(err);
      }
    } finally {
      // Pas d'écriture de #error ici : l'échec typé appartient à l'appelant
      // (page/modale), comme createLoan et updateLoan — sinon il fuit vers
      // toutes les pages matériel.
      this.#loading = false;
    }
  }

  exportLoanToMarkdown(loanId: string): string {
    const loan = this.getLoanById(loanId);
    if (!loan) return "";

    const lines: string[] = [];

    lines.push("---");
    lines.push("# Réservation de matériel");
    lines.push("");

    lines.push(`- **Responsable** : ${loan.responsibleName ?? ""}`);

    // Dates nullables côté PB : "?" signale une donnée manquante dans l'export
    const formatDate = (d: string | null) =>
      d
        ? new Date(d).toLocaleDateString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
          })
        : "?";
    const start = formatDate(loan.startDate);
    const end = formatDate(loan.endDate);
    lines.push(`- **Période** : ${start} - ${end}`);

    if (loan.eventName) {
      lines.push(`- **Événement** : ${loan.eventName}`);
    }

    if (loan.notes) {
      lines.push(`- **Notes** : ${loan.notes}`);
    }

    lines.push("");

    const items = loan.materielItems;
    const byType = new Map<string, typeof items>();

    for (const item of items) {
      const m = this.#enrichedMateriels.find((em) => em.id === item.materielId);
      const typeLabel = materielTypeLabels[m?.type ?? "other"] ?? "Autre";
      if (!byType.has(typeLabel)) byType.set(typeLabel, []);
      byType.get(typeLabel)!.push(item);
    }

    for (const [typeLabel, typeItems] of byType) {
      lines.push(`## ${typeLabel}`);
      lines.push("");
      for (const item of typeItems) {
        lines.push(`- ${item.materielName} × ${item.quantity}`);
      }
      lines.push("");
    }

    if (loan.status === "completed" && loan.returnNotes) {
      lines.push("## Retour");
      lines.push("");
      for (const item of items) {
        const lost = item.lostQuantity ?? 0;
        const broken = item.brokenQuantity ?? 0;
        if (lost > 0 || broken > 0) {
          lines.push(
            `- ${item.materielName} × ${item.quantity} (manquant: ${lost}, cassé: ${broken})`,
          );
        }
      }
      lines.push("");
      lines.push(loan.returnNotes);
    }

    return lines.join("\n");
  }

  // =============================================================================
  // HARD RESET & CLEANUP
  // =============================================================================

  async hardReset(): Promise<void> {
    console.log("[MaterielStore] 🔄 HARD RESET...");
    this.#loading = true;
    this.#error = null;

    try {
      // Clear Dexie + syncMeta for both collections
      await this.#materielCollection.clearLocal();
      await this.#loanCollection.clearLocal();

      // Re-sync from Appwrite (full sync, no lastSync)
      await this.#materielCollection.initialFetch();
      await this.#loanCollection.initialFetch();

      // Restart liveQuery observation (may have been stopped by destroy())
      this.#observeCache();

      console.log("[MaterielStore] ✓ HARD RESET terminé");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erreur lors du hard reset";
      this.#error = message;
      console.error("[MaterielStore] Erreur hard reset:", err);
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async destroy(): Promise<void> {
    // Unsubscribe liveQuery
    this.#subscription?.unsubscribe();
    this.#subscription = null;

    // Unsubscribe aw-sync realtime
    this.#materielCollection.unsubscribeAll();
    this.#loanCollection.unsubscribeAll();

    // Nettoyer IndexedDB pour éviter les fuites de données entre utilisateurs
    await Promise.all([
      this.#materielCollection.clearLocal(),
      this.#loanCollection.clearLocal(),
    ]);

    // Reset state
    this.#raw = { materiels: [], loans: [] };
    this.#isInitialized = false;
    this.#loading = false;
    this.#error = null;
    this.#syncFailed = null;
    console.log("[MaterielStore] Store détruit");
  }

  /**
   * Purge d'identité (ADR 0007) : désabonne AVANT de vider (un événement
   * déjà délivré n'atterrit pas dans le cache), puis vide tables + curseurs.
   * La liveQuery reste vivante — le prochain `setupRealtime` ré-arme les
   * deux souscriptions.
   */
  async purgeLocal(): Promise<void> {
    await Promise.all([
      this.#materielCollection.unsubscribeAll(),
      this.#loanCollection.unsubscribeAll(),
    ]);
    await Promise.all([
      this.#materielCollection.clearLocal(),
      this.#loanCollection.clearLocal(),
    ]);
    this.#raw = { materiels: [], loans: [] };
    this.#isInitialized = false;
    this.#syncFailed = null;
  }
}

// Singleton
export const materielStore = new MaterielStore();
