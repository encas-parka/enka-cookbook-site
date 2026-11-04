import { liveQuery } from "dexie";
import type { Subscription } from "dexie";
import type { Materiel, MaterielLoan } from "$lib/types/pb";
import type {
  EnrichedMateriel,
  EnrichedMaterielLoan,
  MaterielLoanItem,
  MaterielLoanStatusUnion,
} from "$lib/types/materiel.types";
import {
  enrichMateriel,
  enrichLoanFromDb,
  calculateLoanedQuantityForPeriod,
} from "$lib/utils/materiel.utils";
import { materielTypeLabels } from "$lib/utils/share-utils";
import { globalState } from "./GlobalState.svelte";
import { nativeTeamsStore } from "./NativeTeamsStore.svelte";
import { eventMaterielStore } from "./EventMaterielStore.svelte";
import {
  createSyncCollection,
  db,
  pb,
  RecordForbiddenError,
  RecordReferencedError,
  syncRegistry,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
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
 * La mise à jour du prêt est appliquée côté serveur, mais la projection
 * event_materiel (syncFromLoan) a échoué — erreur typée pour que l'appelant
 * (modal) distingue l'échec partiel d'un échec complet : l'état reste cohérent
 * avec le serveur, la projection peut être retentée.
 */
export class EventMaterielSyncError extends Error {
  constructor(message: string, options: { cause: unknown }) {
    super(message, options);
    this.name = "EventMaterielSyncError";
  }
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

export class MaterielStore {
  // aw-sync collections (CRUD + sync Appwrite ↔ Dexie)
  #materielCollection = createSyncCollection<Materiel>(
    pb,
    db.materiels,
    "materiel",
    { sessionCursor: true },
  );

  #loanCollection = createSyncCollection<MaterielLoan>(
    pb,
    db.materielLoans,
    "materiel_loan",
    { sessionCursor: true },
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
        setupRealtime: () => store.setupRealtime(),
        resetRealtime: () => {
          const collection =
            id === "materiel"
              ? store.#materielCollection
              : store.#loanCollection;
          collection.forgetSubscriptions();
        },
        purgeLocal: () => store.purgeLocal(),
        resetCursorAndSync: () => store.resetCursorAndSync(),
        get realtimeActive() {
          return store.isRealtimeActive;
        },
        get realtimeLive() {
          const collection =
            id === "materiel"
              ? store.#materielCollection
              : store.#loanCollection;
          return collection.isLive();
        },
      });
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
   * réutiliser `error`, réservé aux pages non rendables (ADR 0009 §4).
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
    const myTeamIds = nativeTeamsStore.myTeams.map((t) => t.id);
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
  ): Array<EnrichedMateriel & { availableForPeriod: number }> {
    const periodStart = new Date(startDate);
    const periodEnd = new Date(endDate);
    const allLoans = this.#liveLoans;

    return this.#enrichedMateriels
      .filter((m) => m.teamId === teamId)
      .map((materiel) => {
        const loanedQuantity = calculateLoanedQuantityForPeriod(
          materiel.id,
          allLoans,
          periodStart,
          periodEnd,
          excludeLoanId,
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
   * Démarre la souscription liveQuery sur les 2 tables Dexie.
   * Les données sont synchronisées (même transaction Dexie).
   * Idempotent : une souscription vivante n'est pas remplacée — la relance
   * depuis `loadCache` (boot, login) ne doit pas produire de second pont.
   */
  #startObservation() {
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
    if (this.#isInitialized) return;

    this.#loading = true;
    this.#error = null;

    try {
      if (!globalState.userId) {
        this.#isInitialized = true;
        return;
      }

      // Cache-first (ADR 0009 §1) : l'observation démarre ici, après la purge
      // d'identité de l'orchestrateur et avant tout réseau. Le contenu Dexie
      // s'affiche même si la passe réseau échoue.
      this.#startObservation();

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
   * Un changement d'utilisateur en vol (logout) discard le résultat.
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
    this.#error = null;

    try {
      if (!globalState.userId) return;

      const uid = globalState.userId;
      await this.#materielCollection.revalidate(undefined, forceFull);
      // Logout en vol : ne pas livrer les données de l'utilisateur précédent
      // à la cache du suivant.
      if (globalState.userId !== uid) return;
      await this.#loanCollection.revalidate(undefined, forceFull);
      if (globalState.userId !== uid) return;

      this.#error = null;
      this.#syncFailed = false;
      console.log(
        `[MaterielStore] Sync terminé : ${this.#raw.materiels.length} matériels, ${this.#raw.loans.length} emprunts`,
      );
    } catch (err) {
      // Échec de transport : StatusBar / bannière, pas l'état de page.
      this.#syncFailed = true;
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
      if (!globalState.userId) {
        throw new Error("Utilisateur non connecté");
      }

      const loan = await createWithIntent(
        this.#loanCollection,
        {
          startDate: data.startDate,
          endDate: data.endDate,
          responsibleId: data.responsibleId,
          responsibleName: data.responsibleName,
          ownerId: data.ownerId,
          ownerName: data.ownerName,
          materiels: [...data.materiels],
          notes: data.notes || null,
          status: (data.status || "asked") as MaterielLoan["status"],
          completedAt: null,
          returnedAt: null,
          returnNotes: null,
          eventId: data.eventId || null,
          eventName: data.eventName || null,
          borrowerUser: globalState.userId,
          createdBy: globalState.userId,
        } as Omit<MaterielLoan, "id" | "created" | "updated">,
        intent?.key() ?? newPbId(),
        { accept: (record) => record.borrowerUser === globalState.userId },
      );

      const enriched = enrichLoanFromDb(loan);

      // Sync vers EventMateriel si un eventId est lié. Tout ou rien : si la
      // projection échoue, le prêt est compensé — un prêt fantôme compterait
      // dans la disponibilité et « réapparaîtrait créé » après refresh.
      if (data.eventId && data.materiels.length > 0) {
        try {
          await eventMaterielStore.syncFromLoan(
            loan.id,
            data.eventId,
            data.materiels,
            data.responsibleName,
            data.ownerName,
            globalState.userId,
          );
        } catch (syncErr) {
          try {
            await eventMaterielStore.removeByLoan(loan.id);
          } catch {
            // Meilleur effort — ne pas masquer l'échec de sync
          }
          try {
            await this.#loanCollection.remove(loan.id);
          } catch {
            // Meilleur effort — ne pas masquer l'échec de sync
          }
          throw syncErr;
        }
      }

      return enriched;
    } finally {
      // Pas d'écriture de #error ici : l'échec appartient à l'appelant (modal
      // ou action de page) qui l'affiche lui-même — sinon il fuit vers les
      // pages loans/materiel, toutes équipes confondues.
      this.#loading = false;
    }
  }

  async updateLoan(
    loanId: string,
    data: {
      startDate?: string;
      endDate?: string;
      materiels?: MaterielLoanItem[];
      status?: MaterielLoanStatusUnion;
      notes?: string;
      returnedAt?: string;
      returnNotes?: string;
      eventId?: string | null;
      eventName?: string | null;
    },
  ): Promise<void> {
    this.#loading = true;

    try {
      const currentLoan = this.getLoanById(loanId);
      const oldEventId = currentLoan?.eventId || null;
      const newEventId = data.eventId !== undefined ? data.eventId : oldEventId;

      const updateData: Record<string, unknown> = {};
      if (data.startDate !== undefined) updateData.startDate = data.startDate;
      if (data.endDate !== undefined) updateData.endDate = data.endDate;
      if (data.materiels !== undefined)
        updateData.materiels = [...data.materiels];
      if (data.status !== undefined) updateData.status = data.status as string;
      if (data.notes !== undefined) updateData.notes = data.notes;
      if (data.returnedAt !== undefined)
        updateData.returnedAt = data.returnedAt;
      if (data.returnNotes !== undefined)
        updateData.returnNotes = data.returnNotes;
      if (data.eventId !== undefined) updateData.eventId = data.eventId;
      if (data.eventName !== undefined) updateData.eventName = data.eventName;

      await this.#loanCollection.update(
        loanId,
        updateData as Partial<MaterielLoan>,
      );

      // Sync vers EventMateriel si nécessaire. La mise à jour du prêt est
      // déjà appliquée (source de vérité de la disponibilité) : en cas
      // d'échec de projection on ne rollback pas le prêt — on signale un
      // échec partiel typé, la projection reste retentable.
      if (data.eventId !== undefined || data.materiels !== undefined) {
        const materiels = data.materiels || currentLoan?.materielItems || [];

        try {
          if (oldEventId && oldEventId !== newEventId) {
            await eventMaterielStore.removeByLoanAndEvent(loanId, oldEventId);
          }

          if (newEventId && materiels.length > 0) {
            await eventMaterielStore.syncFromLoan(
              loanId,
              newEventId,
              materiels,
              currentLoan?.responsibleName || "",
              currentLoan?.ownerName || "",
              globalState.userId || "",
            );
          } else if (!newEventId && oldEventId) {
            await eventMaterielStore.removeByLoan(loanId);
          }
        } catch (syncErr) {
          throw new EventMaterielSyncError(
            "La réservation est modifiée, mais la liste du matériel de l'événement n'a pas pu être synchronisée",
            { cause: syncErr },
          );
        }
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
    const loan = this.getLoanById(loanId);
    if (loan?.eventId) {
      await eventMaterielStore.removeByLoan(loanId);
    }
    await this.updateLoan(loanId, { status: "refused" });
  }

  async cancelLoan(loanId: string): Promise<void> {
    const loan = this.getLoanById(loanId);
    if (loan?.eventId) {
      await eventMaterielStore.removeByLoan(loanId);
    }
    await this.updateLoan(loanId, { status: "canceled" });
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
    for (const item of data.materiels) {
      const lost = item.lostQuantity || 0;
      const broken = item.brokenQuantity || 0;
      if (lost <= 0 && broken <= 0) continue;

      const current = this.#raw.materiels.find((m) => m.id === item.materielId);
      // Sans l'état courant, la projection absolue serait une corruption —
      // l'item est sauté ; la déclaration reste tracée dans le JSON du prêt
      // complété, d'où elle reste réconciliable.
      if (!current) continue;

      await this.#materielCollection.update(item.materielId, {
        // Borne 0 : une correction manuelle du stock entre création et
        // retour peut rendre le décrément supérieur au stock restant.
        quantity: Math.max(0, (current.quantity ?? 0) - lost),
        repairQuantity: (current.repairQuantity ?? 0) + broken,
      } as Partial<Materiel>);
    }

    await this.updateLoan(loanId, {
      status: "completed",
      returnedAt: new Date().toISOString(),
      returnNotes: data.returnNotes,
      materiels: data.materiels,
    });
  }

  async completeLoan(loanId: string): Promise<void> {
    await this.updateLoan(loanId, {
      status: "completed",
      returnedAt: new Date().toISOString(),
    });
  }

  async deleteLoan(loanId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      const loan = this.getLoanById(loanId);
      if (loan?.eventId) {
        await eventMaterielStore.removeByLoan(loanId);
      }

      await this.#loanCollection.remove(loanId);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de suppression";
      throw err;
    } finally {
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
      this.#startObservation();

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
