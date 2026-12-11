/**
 * EventMaterielStore - Store réactif pour le matériel événement
 *
 * Gère les items de matériel nécessaire pour un événement.
 * Charge les données par eventId (pas en global), comme ProductsStore.
 *
 * Architecture :
 * - Dexie table `eventMateriels` (persistance offline)
 * - aw-sync collection (delta sync + realtime)
 * - bridgeToMapFiltered scoped par eventId (réactivité fine)
 * - CRUD via aw-sync (optimistic writes + rollback)
 */

import type { EventMateriel } from "$lib/types/pb";
import type {
  CreateEventMaterielData,
  UpdateEventMaterielData,
  EventMaterielFilters,
  EventMaterielSort,
  EventMaterielType,
  EventMaterielStatus,
  MaterielGroup,
} from "$lib/types/event-materiel.types";
import type { MaterielLoanItem } from "$lib/types/materiel.types";
import { getMaterielTypeConfig } from "$lib/utils/materiel.utils";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { deriveCatalogRef } from "$lib/utils/materiel-search";
import {
  exportMaterielToCsv,
  formatAllocations,
} from "$lib/utils/materiel-csv-export";
import { globalState } from "./GlobalState.svelte";
import { materielStore } from "./MaterielStore.svelte";
import type { InitVerdict } from "./init-verdict";
import { currentInitPass, startInitPass, type InitPass } from "./init-pass";
import {
  captureIdentityMandate,
  createSyncBatch,
  createSyncCollection,
  bridgeToMapFiltered,
  db,
  pb,
  hasPassVerdict,
  passVerdict,
  reconcileLocalGuarded,
  syncRegistry,
  type BridgeResult,
  type PassOutcome,
  type PbSyncBatch,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  reconcileIntents,
  type IntentKey,
} from "$lib/db-sync/intent-key";
import { derivePbId } from "$lib/utils/pb-id";

/**
 * Formatte un apport inline : "jean x12", "marie (lieu1) x2", "(lieu3) x5"
 */
function formatAllocInline(
  qty: number,
  who?: string | null,
  where?: string | null,
): string {
  const whoStr = who?.trim() || "";
  const whereStr = where?.trim() || "";
  if (whoStr && whereStr) return `${whoStr} (${whereStr}) x${qty}`;
  if (whoStr) return `${whoStr} x${qty}`;
  if (whereStr) return `(${whereStr}) x${qty}`;
  return `x${qty}`;
}

/**
 * Agrège une liste d'apports en une ligne inline.
 * Ex: "jean x12, marie (lieu1) x2"
 */
function formatAllocsInline(allocs: EventMateriel[]): string {
  return allocs
    .map((a) => formatAllocInline(a.quantity ?? 0, a.who, a.where))
    .join(", ");
}

/**
 * Meilleur header d'accueil pour un nom de matériel, parmi une liste donnée.
 * Extrait du bridge pour que les projections de prêt puissent apparier les
 * headers de **leur** event (et les headers planifiés dans le même lot), pas
 * seulement ceux de l'event actuellement ouvert.
 */
function matchHeaderByName(
  name: string,
  headers: EventMateriel[],
): EventMateriel | null {
  const normalizedSearch = name.toLowerCase().trim();
  let bestMatch: EventMateriel | null = null;
  let bestScore = 0;

  for (const header of headers) {
    const headerName = (header.name || "").toLowerCase().trim();
    if (!headerName) continue;

    let score = 0;
    if (headerName === normalizedSearch) {
      score = 100;
    } else if (headerName.includes(normalizedSearch)) {
      score = 80;
    } else if (normalizedSearch.includes(headerName)) {
      score = 70;
    } else {
      const searchWords = normalizedSearch.split(/\s+/);
      const headerWords = headerName.split(/\s+/);
      const overlap = searchWords.filter((w) =>
        headerWords.some((hw) => hw.includes(w) || w.includes(hw)),
      );
      score =
        (overlap.length / Math.max(searchWords.length, headerWords.length)) *
        60;
    }

    if (score > bestScore && score >= 50) {
      bestScore = score;
      bestMatch = header;
    }
  }

  return bestMatch;
}

export class EventMaterielStore {
  // pb-sync collection (CRUD + sync)
  #collection = createSyncCollection<EventMateriel>(
    pb,
    db.eventMateriels,
    "event_materiel",
    {
      requiresIdentity: true,
      scopeField: "eventId",
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    },
  );

  // Bridge scoped dynamiquement par eventId
  #bridge: BridgeResult<EventMateriel> | null = null;
  #items = $state<Map<string, EventMateriel>>(new Map());

  // État réactif
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /**
   * Dernier verdict du périmètre courant (ADR 0009 — init d'une page event) : rendu tel quel quand
   * l'initialisation est redemandée pour le même event.
   */
  #lastVerdict: InitVerdict | null = null;
  #currentEventId: string | null = null;
  /**
   * Transitions de scope en vol (`initializeForEvent`) : compteur ré-entrant.
   * la déclaration du scope est no-op tant qu'au moins une transition court — un
   * booléen laissait deux initialisations entrelacées se libérer la garde
   * mutuellement (resync sur l'ancien filtre).
   */
  #scopeTransitions = 0;
  /**
   * Dernière transition demandée : une initialisation dépassée abandonne ses
   * écritures (état, bridge, souscription) au lieu de ré-armer l'ancien
   * event après le fetch.
   */
  #scopeEpoch = 0;
  /**
   * Issue de la passe d'initialisation en cours. Posée par `onPassOutcome`,
   * elle décide du verdict : un abandon ou un skip n'écrivent ni état ni
   * erreur (ADR 0009 — issue locale distincte du verdict réseau).
   */
  #initPass: InitPass | null = null;

  constructor() {
    // Déclaration SyncManager (ADR 0005) : participant event-scoped —
    // exclu des phases de session (boot/login), revalidation no-op hors
    // event actif. Le realtime est armé par initializeForEvent (chemin de
    // données du scope), hors contrat du registre.
    const store = this;
    syncRegistry.register({
      id: "event_materiel",
      scope: "event-scoped",
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.purgeLocal(),
    });
  }

  /**
   * Une seule issue par passe : `complete` efface l'erreur, `failed` est porté
   * par le verdict d'init (le message vient du catch), `abandoned` et `skipped`
   * n'écrivent rien. L'epoch garde l'issue de la passe courante : une init
   * dépassée par une purge ne peut pas poser son verdict sur le nouveau scope.
   */
  #recordPassOutcome(outcome: PassOutcome): void {
    const initPass = currentInitPass(this.#initPass, this.#scopeEpoch);
    if (initPass) initPass.outcome = outcome;
    if (passVerdict(outcome) === "success") this.#error = null;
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
  get isRealtimeActive() {
    // « Rien à armer » hors session ou hors event ouvert (ADR 0011 — superviseur unique).
    if (!globalState.isAuthenticated || this.#currentEventId === null) {
      return true;
    }
    return this.#collection.isRegistered();
  }
  get count() {
    return this.#items.size;
  }

  // Propriétés réactives ($derived)
  #itemsList = $derived(Array.from(this.#items.values()));
  get items() {
    return this.#itemsList;
  }

  // =============================================================================
  // VALEURS UNIQUES POUR LES FILTRES
  // =============================================================================

  getUniqueWhereValues(): string[] {
    const values = new Set<string>();
    this.#itemsList.forEach((item) => {
      if (item.where && item.where.trim()) {
        values.add(item.where.trim());
      }
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b, "fr"));
  }

  getUniqueWhoValues(): string[] {
    const values = new Set<string>();
    this.#itemsList.forEach((item) => {
      if (item.who && item.who.trim()) {
        values.add(item.who.trim());
      }
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b, "fr"));
  }

  getUniqueTeamValues(): string[] {
    const values = new Set<string>();
    this.#itemsList.forEach((item) => {
      if (item.fromTeamName && item.fromTeamName.trim()) {
        values.add(item.fromTeamName.trim());
      }
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b, "fr"));
  }

  // =============================================================================
  // INITIALISATION PAR EVENT
  // =============================================================================

  async initializeForEvent(eventId: string): Promise<InitVerdict> {
    // Si déjà chargé pour le même event, ne pas recharger
    if (this.#currentEventId === eventId && this.#isInitialized) {
      console.log(`[EventMaterielStore] Déjà initialisé pour event ${eventId}`);
      return this.#lastVerdict ?? "ready";
    }

    // Transition de scope : la déclaration du scope devient no-op jusqu'à la fin,
    // et une initialisation dépassée par une plus récente abandonne ses
    // écritures au prochain point d'attente.
    const epoch = ++this.#scopeEpoch;
    this.#scopeTransitions++;
    const initPass = startInitPass(epoch);
    this.#initPass = initPass;

    try {
      // Changement de périmètre (ADR 0007 — filtrage serveur des souscriptions event-scoped) : la souscription en place
      // porte le filtre de l'event quitté. La fermer AVANT d'en ouvrir une
      // nouvelle — sinon elle continue d'écrire les mutations de l'ancien
      // event dans le cache pendant que la page affiche le nouveau.
      await this.#collection.unsubscribeAll();
      if (epoch !== this.#scopeEpoch) return "stale";

      // Si on change d'event, détruire le bridge précédent
      if (this.#bridge) {
        this.#bridge.subscription.unsubscribe();
        this.#bridge = null;
        this.#items = new Map();
      }

      this.#loading = true;
      this.#error = null;
      this.#currentEventId = eventId;
      this.#lastVerdict = null;

      // Phase 1+2: Bridge + Sync via aw-sync
      const bridge = bridgeToMapFiltered(db.eventMateriels, (t) =>
        t.where("eventId").equals(eventId).toArray(),
      );
      this.#bridge = bridge;
      this.#items = bridge.map;

      await this.#collection.initialFetch({
        filter: ["eventId = {:eventId}", { eventId }],
        scopeKey: eventId,
      });
      if (epoch !== this.#scopeEpoch) {
        // Un autre event a pris la main : ne pas ré-armer son périmètre
        // avec le filtre de celui-ci.
        bridge.subscription.unsubscribe();
        return "stale";
      }
      // Une passe abandonnée/skipée rend `stale` sans poser de verdict :
      // l'issue de passe, pas une comparaison d'identité, décide ici.
      if (initPass.outcome !== null && !hasPassVerdict(initPass.outcome)) {
        bridge.subscription.unsubscribe();
        return "stale";
      }

      // Phase 3: Realtime — même prédicat serveur que `initialFetch`
      // (ADR 0007 — filtrage serveur des souscriptions event-scoped) : le serveur ne délivre que les mutations de cet event,
      // celles des autres n'entrent jamais dans le cache. L'idempotence
      // (topic + filtre résolu) reste interne à la collection.
      if (globalState.isAuthenticated) {
        this.#collection.ensureSubscribed({
          filter: this.#eventFilter(eventId),
        });
      }

      this.#isInitialized = true;
      this.#lastVerdict = "ready";
      console.log(
        `[EventMaterielStore] Initialisé pour event ${eventId}: ${this.#items.size} items`,
      );
      return "ready";
    } catch (err) {
      if (epoch !== this.#scopeEpoch) return "stale";
      // Un abandon n'est pas une panne réseau : aucun verdict, aucune erreur.
      if (initPass.outcome !== null && !hasPassVerdict(initPass.outcome)) {
        return "stale";
      }

      // Le pont est déjà ouvert : du cache présent rend le périmètre affichable
      // (`stale`) ; sans cache ni réseau, la page doit proposer « Réessayer ».
      const hasCache = await this.#hasCache(eventId);
      if (epoch !== this.#scopeEpoch) return "stale";

      this.#error =
        err instanceof Error ? err.message : "Erreur d'initialisation";
      console.error("[EventMaterielStore] InitializeForEvent error:", err);
      const verdict: InitVerdict = hasCache ? "stale" : "failed";
      this.#lastVerdict = verdict;
      return verdict;
    } finally {
      if (this.#initPass === initPass) this.#initPass = null;
      this.#scopeTransitions--;
      if (epoch === this.#scopeEpoch) this.#loading = false;
    }
  }

  /**
   * Action « Réessayer » d'une page (ADR 0009 — init d'une page event) : relance l'initialisation
   * du périmètre. Le cache déjà présent reste rendu par le pont ; une reprise
   * réussie rend `ready` et arme la souscription.
   */
  async retry(eventId: string): Promise<InitVerdict> {
    return this.initializeForEvent(eventId);
  }

  /** Une row au moins pour cet event dans le cache Dexie. */
  async #hasCache(eventId: string): Promise<boolean> {
    const count = await db.eventMateriels
      .where("eventId")
      .equals(eventId)
      .count();
    return count > 0;
  }

  /** Même prédicat serveur que le fetch scoppé (ADR 0007 — filtrage serveur des souscriptions event-scoped). */
  #eventFilter(eventId: string): [string, Record<string, unknown>] {
    return ["eventId = {:eventId}", { eventId }];
  }

  // =============================================================================
  // REVALIDATION (resync orchestrateur)
  // =============================================================================

  /**
   * Révalidation du scope courant (retour réseau, reconnexion SSE) : delta
   * pur honorant le curseur scopé de l'event actif — rattrape sans reload
   * les rows manquées pendant la coupure. No-op silencieux sans event actif :
   * le resync est app-level et l'absence d'event ouvert est l'état normal,
   * rien à rattraper. Les appels concurrents sont sérialisés par la file du
   * moteur (collection + scope) : chacun exécute son fetch, dans l'ordre.
   * Rethrow pour laisser l'orchestrateur décider du signalement.
   */
  async syncRevalidate(): Promise<void> {
    if (!this.#currentEventId) return;
    return this.#runRevalidate();
  }

  async #runRevalidate(): Promise<void> {
    this.#error = null;
    // Figé avant le fetch : purgeLocal (logout) peut annuler le champ en vol.
    const eventId = this.#currentEventId;
    if (!eventId) return;
    try {
      await this.#collection.revalidate({
        filter: ["eventId = {:eventId}", { eventId }],
        scopeKey: eventId,
      });
      this.#error = null;
    } catch (err) {
      // Échec de transport : StatusBar / bannière, pas l'état de page.
      console.error("[EventMaterielStore] syncRevalidate error:", err);
      throw err;
    }
  }

  // =============================================================================
  // API PUBLIQUE - CRUD
  // =============================================================================

  async addItem(
    data: CreateEventMaterielData,
    userId: string,
    intent?: IntentKey,
    slot = "default",
  ): Promise<EventMateriel> {
    this.#loading = true;
    this.#error = null;

    try {
      // Invariant : une allocation (avec groupId) ne peut pas avoir le statut "to_find"
      const status: EventMaterielStatus =
        data.groupId && data.status === "to_find"
          ? "to_check"
          : (data.status as EventMaterielStatus) || "to_find";

      const item = await createWithIntent(
        this.#collection,
        {
          eventId: data.eventId,
          name: data.name,
          quantity: data.quantity,
          type: data.type || "other",
          who: data.who || null,
          where: data.where || null,
          fromTeamName: data.fromTeamName || null,
          sourceMaterielId: data.sourceMaterielId || null,
          loanId: data.loanId || null,
          status,
          groupId: data.groupId || null,
          notes: data.notes || null,
          // catalogRef (ADR 0022) : slug dérivé du nom exact quand il n'est
          // pas fourni (ligne catalogue), "" hors catalogue.
          catalogRef:
            data.catalogRef ||
            deriveCatalogRef(data.name, MATERIEL_CATALOG) ||
            "",
          createdBy: userId,
        } as Omit<EventMateriel, "id" | "created" | "updated">,
        intent?.key(slot) ?? newPbId(),
        {
          accept: (record) =>
            record.eventId === data.eventId && record.createdBy === userId,
        },
      );

      return item;
    } catch (err) {
      this.#error = err instanceof Error ? err.message : "Erreur de création";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async addHeaderWithAllocation(
    headerData: {
      eventId: string;
      name: string;
      quantity: number;
      type: EventMaterielType;
      notes?: string | null;
    },
    allocationData: {
      status: EventMaterielStatus;
      who?: string | null;
      where?: string | null;
      fromTeamName?: string | null;
      sourceMaterielId?: string | null;
      loanId?: string | null;
      notes?: string | null;
    },
    userId: string,
    intent?: IntentKey,
  ): Promise<{ header: EventMateriel; allocation: EventMateriel }> {
    this.#loading = true;
    this.#error = null;

    const headerId = intent?.key("header") ?? newPbId();
    const allocationId = intent?.key("allocation") ?? newPbId();
    // Invariant : une allocation (avec groupId) ne peut pas rester "to_find".
    const allocationStatus: EventMaterielStatus =
      allocationData.status === "to_find" ? "to_check" : allocationData.status;

    const headerPayload = {
      id: headerId,
      eventId: headerData.eventId,
      name: headerData.name,
      quantity: headerData.quantity,
      type: headerData.type,
      status: "to_find",
      groupId: null,
      specs: null,
      deleted: false,
      who: null,
      where: null,
      sourceMaterielId: null,
      loanId: null,
      notes: headerData.notes || null,
      createdBy: userId,
      fromTeamName: null,
    } satisfies Omit<EventMateriel, "created" | "updated">;

    const allocationPayload = {
      id: allocationId,
      eventId: headerData.eventId,
      name: headerData.name,
      quantity: headerData.quantity,
      type: headerData.type,
      status: allocationStatus,
      groupId: headerId,
      specs: null,
      deleted: false,
      who: allocationData.who || null,
      where: allocationData.where || null,
      fromTeamName: allocationData.fromTeamName || null,
      sourceMaterielId: allocationData.sourceMaterielId || null,
      loanId: allocationData.loanId || null,
      notes: allocationData.notes || null,
      createdBy: userId,
    } satisfies Omit<EventMateriel, "created" | "updated">;

    try {
      // Besoin + apport dans le même lot : un échec n'en laisse aucun.
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      batch
        .collection("event_materiel")
        .create(headerPayload as unknown as Record<string, unknown>);
      batch
        .collection("event_materiel")
        .create(allocationPayload as unknown as Record<string, unknown>);
      const { records } = await batch.send();
      return {
        header: records[0] as unknown as EventMateriel,
        allocation: records[1] as unknown as EventMateriel,
      };
    } catch (err) {
      // Réponse perdue : les deux clés d'intention retrouvent les deux lignes
      // ensemble (un lot est transactionnel).
      const reconciled = await reconcileIntents(
        this.#collection,
        [headerId, allocationId],
        {
          accept: (record) =>
            record.eventId === headerData.eventId &&
            record.createdBy === userId,
        },
      );
      if (reconciled) {
        return { header: reconciled[0], allocation: reconciled[1] };
      }
      this.#error = err instanceof Error ? err.message : "Erreur de création";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async updateItem(
    itemId: string,
    data: UpdateEventMaterielData,
  ): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.update(itemId, data as Partial<EventMateriel>);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de mise à jour";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  async deleteItem(itemId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      await this.#collection.remove(itemId);
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de suppression";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  // =============================================================================
  // UTILITAIRE STATUS
  // =============================================================================

  resolveStatus(item: EventMateriel): EventMaterielStatus {
    const s = item.status as string;
    if (s === "to_find" || s === "to_check" || s === "confirmed") {
      return s as EventMaterielStatus;
    }
    // Migration : anciens items sans status → déduit de where
    return item.where && item.where.trim().length > 0 ? "confirmed" : "to_find";
  }

  // =============================================================================
  // FILTRAGE ET TRI
  // =============================================================================

  /**
   * Vérifie si un item individuel matche les filtres donnés.
   * Utilisé pour le filtrage au niveau groupe.
   */
  #itemMatchesFilters(
    item: EventMateriel,
    filters: EventMaterielFilters,
  ): boolean {
    // Filtre par types
    if (filters.types?.length) {
      if (!filters.types.includes(item.type as EventMaterielType)) return false;
    }

    // Filtre par statuts
    if (filters.statuses?.length) {
      if (!filters.statuses.includes(this.resolveStatus(item))) return false;
    }

    // Filtre par qui (who)
    if (filters.who?.length) {
      const matchesWho =
        (filters.who.includes("__none__") && !item.who) ||
        filters.who.some((w) => w !== "__none__" && item.who === w);
      if (!matchesWho) return false;
    }

    // Filtre par où (where)
    if (filters.where?.length) {
      const matchesWhere =
        (filters.where.includes("__none__") && !item.where) ||
        filters.where.some((w) => w !== "__none__" && item.where === w);
      if (!matchesWhere) return false;
    }

    // Filtre par équipe d'origine : seul un apport issu d'une réservation
    // porte `fromTeamName`. Un besoin (header) ou un apport manuel sans
    // équipe ne matche donc jamais cette facette : sous filtre équipe actif,
    // un groupe n'est retenu que par un apport d'une équipe sélectionnée.
    // Pas de valeur sentinelle « sans équipe », contrairement à who/where.
    if (filters.teams?.length) {
      const teamName = item.fromTeamName?.trim();
      if (!teamName || !filters.teams.includes(teamName)) return false;
    }

    // Recherche globale
    if (filters.search) {
      const search = filters.search.toLowerCase();
      const matchesSearch =
        (item.name || "").toLowerCase().includes(search) ||
        item.who?.toLowerCase().includes(search) ||
        item.where?.toLowerCase().includes(search) ||
        item.notes?.toLowerCase().includes(search);
      if (!matchesSearch) return false;
    }

    return true;
  }

  /**
   * Vérifie si des filtres sont actifs (au moins un critère renseigné).
   */
  #hasActiveFilters(filters: EventMaterielFilters): boolean {
    return (
      (filters.types?.length ?? 0) > 0 ||
      (filters.statuses?.length ?? 0) > 0 ||
      (filters.who?.length ?? 0) > 0 ||
      (filters.where?.length ?? 0) > 0 ||
      (filters.teams?.length ?? 0) > 0 ||
      !!filters.search
    );
  }

  // =============================================================================
  // STATS
  // =============================================================================

  getItemsByType(): Record<string, number> {
    const counts: Record<string, number> = {};
    this.#itemsList.forEach((item) => {
      const typeKey = item.type ?? "autres";
      counts[typeKey] = (counts[typeKey] || 0) + 1;
    });
    return counts;
  }

  // =============================================================================
  // REGROUPEMENT (BESOIN + ALLOCATIONS)
  // =============================================================================

  get headers(): EventMateriel[] {
    return this.#itemsList.filter((item) => !item.groupId);
  }

  getAllocationsForHeader(headerId: string): EventMateriel[] {
    return this.#itemsList.filter((item) => item.groupId === headerId);
  }

  getRemainingQuantity(headerId: string): number {
    const header = this.#items?.get(headerId);
    if (!header) return 0;
    const allocated = this.getAllocationsForHeader(headerId).reduce(
      (sum, a) => sum + (a.quantity || 0),
      0,
    );
    return (header.quantity || 0) - allocated;
  }

  getAllocationSummary(headerId: string): {
    confirmedQty: number;
    toCheckQty: number;
  } {
    const allocations = this.getAllocationsForHeader(headerId);
    const sumByStatus = (status: "confirmed" | "to_check") =>
      allocations
        .filter((a) => this.resolveStatus(a) === status)
        .reduce((sum, a) => sum + (a.quantity || 0), 0);
    return {
      confirmedQty: sumByStatus("confirmed"),
      toCheckQty: sumByStatus("to_check"),
    };
  }

  getGroupedItems(
    filters: EventMaterielFilters,
    sort: EventMaterielSort,
  ): MaterielGroup[] {
    const allItems = this.#itemsList;
    const hasFilters = this.#hasActiveFilters(filters);

    // Étape 1 : Classification binaire — tout item est soit header, soit allocation
    // Header : groupId === null (indépendamment du statut)
    // Allocation : groupId !== null
    const headerMap = new Map<string, EventMateriel>();
    const allocationsByHeader = new Map<string, EventMateriel[]>();

    for (const item of allItems) {
      if (item.groupId) {
        // Allocation : item lié à un header
        if (!allocationsByHeader.has(item.groupId)) {
          allocationsByHeader.set(item.groupId, []);
        }
        allocationsByHeader.get(item.groupId)!.push(item);
      } else {
        // Header : tout item sans groupId
        headerMap.set(item.id, item);
      }
    }

    const allGroups: MaterielGroup[] = [];

    for (const [headerId, header] of headerMap) {
      const allocations = allocationsByHeader.get(headerId) || [];
      const totalAllocated = allocations.reduce(
        (sum, a) => sum + (a.quantity || 0),
        0,
      );
      allGroups.push({
        header,
        allocations,
        remainingQty: (header.quantity || 0) - totalAllocated,
        totalAllocated,
      });
    }

    // Allocations orphelines : groupId pointe vers un header introuvable
    // (ex: header supprimé) → on les ignore dans le regroupement
    // Elles resteront visibles dans les filtres si elles matchent

    // Étape 2 : Filtrer au niveau groupe
    // Un groupe est affiché si son header OU au moins une allocation matche les filtres
    let filteredGroups = allGroups;
    if (hasFilters) {
      filteredGroups = allGroups.filter((group) => {
        if (this.#itemMatchesFilters(group.header, filters)) return true;
        return group.allocations.some((a) =>
          this.#itemMatchesFilters(a, filters),
        );
      });
    }

    // Étape 3 : Trier les groupes
    filteredGroups.sort((a, b) => {
      let cmp = 0;
      switch (sort.field) {
        case "name":
          cmp = (a.header.name || "").localeCompare(b.header.name || "");
          break;
        case "type":
          cmp = (a.header.type ?? "").localeCompare(b.header.type ?? "");
          if (cmp === 0) {
            cmp = (a.header.name || "").localeCompare(b.header.name || "");
          }
          break;
        case "status":
          cmp = this.resolveStatus(a.header).localeCompare(
            this.resolveStatus(b.header),
          );
          break;
        case "who":
          cmp = (a.header.who || "").localeCompare(b.header.who || "");
          break;
      }
      return sort.direction === "desc" ? -cmp : cmp;
    });

    return filteredGroups;
  }

  findMatchingHeader(name: string): EventMateriel | null {
    return matchHeaderByName(name, this.headers);
  }

  getUniqueStatusValues(): EventMaterielStatus[] {
    const values = new Set<EventMaterielStatus>();
    this.#itemsList.forEach((item) => {
      values.add(this.resolveStatus(item));
    });
    return Array.from(values).sort();
  }

  async linkToHeader(itemId: string, headerId: string | null): Promise<void> {
    const updateData: UpdateEventMaterielData = { groupId: headerId };

    // Invariant : quand on attache à un header, le statut ne peut pas être "to_find"
    if (headerId) {
      const item = this.#items?.get(itemId);
      if (item && this.resolveStatus(item) === "to_find") {
        updateData.status = "to_check";
      }
    }

    await this.updateItem(itemId, updateData);
  }

  /**
   * Rattache une allocation à un nouveau header et nettoie l'ancien header
   * s'il se retrouve vide (0 allocations) et que sa quantité correspond
   * à celle de l'allocation déplacée (→ header probablement auto-créé par syncFromLoan).
   */
  async reattachAndCleanup(
    itemId: string,
    newHeaderId: string,
  ): Promise<
    { orphanDeleted: false } | { orphanDeleted: true; orphanName: string }
  > {
    // Capturer l'état avant le déplacement
    const item = this.#items?.get(itemId);
    if (!item || !item.groupId) {
      // Pas une allocation ou item introuvable → link simple
      await this.linkToHeader(itemId, newHeaderId);
      return { orphanDeleted: false };
    }

    const oldHeaderId = item.groupId;
    const allocationQty = item.quantity ?? 0;
    const oldHeader = this.#items?.get(oldHeaderId);

    // Effectuer le rattachement
    await this.linkToHeader(itemId, newHeaderId);

    // Re-vérifier après le link : un événement realtime a pu ajouter une allocation
    // au vieux header entre le moment où on a capturé l'état et maintenant
    const remainingAllocations = this.#itemsList.filter(
      (i) => i.groupId === oldHeaderId,
    ).length;

    // Nettoyage : header vide + quantités identiques → suppression automatique
    if (
      remainingAllocations === 0 &&
      oldHeader &&
      (oldHeader.quantity ?? 0) === allocationQty
    ) {
      await this.deleteItem(oldHeaderId);
      return { orphanDeleted: true, orphanName: oldHeader.name || "Sans nom" };
    }

    return { orphanDeleted: false };
  }

  getAvailableHeadersForLink(excludeItemId?: string): EventMateriel[] {
    return this.headers.filter((h) => h.id !== excludeItemId);
  }

  // =============================================================================
  // SYNC DEPUIS LOAN (MatérielLoan → EventMateriel)
  // =============================================================================

  /**
   * Enregistre dans `batch` les créations, mises à jour et retraits de la
   * projection d'un prêt — sans rien envoyer : l'appelant porte le lot complet
   * (prêt + projection) et le committe en une transaction.
   *
   * Appariement stable par `sourceMaterielId`, lu dans Dexie pour le **seul**
   * event cible (pas dans le bridge de l'event ouvert). Si un matériel demandé
   * n'a pas de correspondance locale, les projections du prêt sont relues
   * côté serveur (best effort) et miroitées avant la planification : une ligne
   * créée par une version antérieure (id aléatoire, absente du cache) est
   * mise à jour, jamais dupliquée. Les lignes créées reçoivent un id dérivé de
   * `(prêt, matériel)` : un rejeu réécrit la même ligne (`upsert`).
   *
   * @returns Nombre d'écritures enregistrées (0 = rien à faire).
   */
  async stageLoanProjection(
    batch: PbSyncBatch,
    input: {
      loanId: string;
      eventId: string;
      materiels: MaterielLoanItem[];
      responsibleName: string;
      ownerName: string;
      userId: string;
    },
    options: { reconcileServer?: boolean } = {},
  ): Promise<number> {
    let rows = await this.#projectionRows(input.eventId);
    let state = this.#projectionState(rows, input.loanId);

    const unmatched = input.materiels.some(
      (materiel) => !state.existingByMaterielId.has(materiel.materielId),
    );
    if (options.reconcileServer !== false && unmatched) {
      if (await this.#hydrateLoanProjection(input.loanId)) {
        rows = await this.#projectionRows(input.eventId);
        state = this.#projectionState(rows, input.loanId);
      }
    }

    const { existingItems, existingByMaterielId } = state;
    const headers = rows.filter((row) => !row.groupId);
    const plannedHeaders = new Map<string, EventMateriel>();
    const usedHeaderIds = new Set<string>();
    const processed = new Set<string>();
    let written = 0;

    for (const loanItem of input.materiels) {
      processed.add(loanItem.materielId);
      const existing = existingByMaterielId.get(loanItem.materielId);

      if (existing) {
        if (existing.groupId) usedHeaderIds.add(existing.groupId);
        if (existing.quantity !== loanItem.quantity) {
          batch.collection("event_materiel").update(existing.id, {
            quantity: loanItem.quantity,
          });
          written++;
        }
        continue;
      }

      const sourceMateriel = materielStore.getMaterielById(loanItem.materielId);
      const type = (sourceMateriel?.type || "other") as EventMaterielType;
      const location = sourceMateriel?.location || null;
      const normalizedName = loanItem.materielName.toLowerCase().trim();

      let header =
        plannedHeaders.get(normalizedName) ??
        matchHeaderByName(loanItem.materielName, [
          ...headers,
          ...plannedHeaders.values(),
        ]);

      if (!header) {
        header = {
          id: derivePbId(`loan-header:${input.loanId}:${normalizedName}`),
          eventId: input.eventId,
          name: loanItem.materielName,
          quantity: loanItem.quantity,
          type,
          status: "to_find",
          groupId: null,
          specs: null,
          deleted: false,
          who: null,
          where: null,
          sourceMaterielId: null,
          notes: null,
          createdBy: input.userId,
          fromTeamName: null,
          loanId: input.loanId,
        } as EventMateriel;
        batch
          .collection("event_materiel")
          .upsert(header as unknown as Record<string, unknown>);
        plannedHeaders.set(normalizedName, header);
        written++;
      }
      usedHeaderIds.add(header.id);

      batch.collection("event_materiel").upsert({
        id: derivePbId(
          `loan-allocation:${input.loanId}:${loanItem.materielId}`,
        ),
        eventId: input.eventId,
        name: loanItem.materielName,
        quantity: loanItem.quantity,
        type,
        status: "confirmed",
        groupId: header.id,
        specs: null,
        deleted: false,
        who: input.responsibleName,
        where: location,
        fromTeamName: input.ownerName,
        sourceMaterielId: loanItem.materielId,
        loanId: input.loanId,
        notes: null,
        createdBy: input.userId,
      });
      written++;
    }

    for (const [materielId, existing] of existingByMaterielId) {
      if (!processed.has(materielId)) {
        batch.collection("event_materiel").delete(existing.id);
        written++;
      }
    }

    // Headers auto-créés pour ce prêt, devenus vides : ils sont ses
    // projections, pas des besoins partagés. Un header encore référencé par
    // un apport d'un autre prêt survit.
    for (const item of existingItems) {
      if (item.groupId || usedHeaderIds.has(item.id)) continue;
      const referenced = rows.some(
        (row) => row.groupId === item.id && row.loanId !== input.loanId,
      );
      if (referenced) continue;
      batch.collection("event_materiel").delete(item.id);
      written++;
    }

    return written;
  }

  /**
   * Enregistre dans `batch` le retrait des projections d'un prêt, borné à un
   * event quand il est connu (changement d'event) ou à tous les events sinon
   * (refus, annulation, suppression).
   *
   * @returns Nombre de lignes retirées.
   */
  async stageLoanRemoval(
    batch: PbSyncBatch,
    loanId: string,
    eventId?: string,
  ): Promise<number> {
    let rows = await this.#projectionRows(eventId);
    let toDelete = rows.filter((row) => row.loanId === loanId);
    if (toDelete.length === 0) {
      // Cache froid : le prêt peut avoir des projections côté serveur.
      // Relecture ciblée best effort, puis état local reconstruit.
      if (await this.#hydrateLoanProjection(loanId)) {
        rows = await this.#projectionRows(eventId);
        toDelete = rows.filter((row) => row.loanId === loanId);
      }
    }
    const deletedIds = new Set(toDelete.map((row) => row.id));
    let written = 0;
    for (const row of toDelete) {
      if (!row.groupId) {
        // Header auto-créé : il ne part que si plus aucun apport ne le
        // référence. Sinon le besoin reste (apport manuel), détaché du prêt.
        const referenced = rows.some(
          (other) => other.groupId === row.id && !deletedIds.has(other.id),
        );
        if (referenced) {
          batch.collection("event_materiel").update(row.id, { loanId: null });
          written++;
          continue;
        }
      }
      batch.collection("event_materiel").delete(row.id);
      written++;
    }
    return written;
  }

  /** Lignes d'un event lues dans Dexie (pas dans le bridge de l'event ouvert). */
  async #projectionRows(eventId?: string): Promise<EventMateriel[]> {
    const table = this.#collection.getTable();
    return eventId
      ? table.where("eventId").equals(eventId).toArray()
      : table.toArray();
  }

  /**
   * État d'appariement d'un prêt dans un jeu de lignes. Les headers
   * auto-créés portent `loanId` (provenance) mais n'apparient aucun matériel :
   * le matching des allocations se fait sur `sourceMaterielId`.
   */
  #projectionState(
    rows: EventMateriel[],
    loanId: string,
  ): {
    existingItems: EventMateriel[];
    existingByMaterielId: Map<string, EventMateriel>;
  } {
    const existingItems = rows.filter((row) => row.loanId === loanId);
    const existingByMaterielId = new Map<string, EventMateriel>();
    for (const item of existingItems) {
      if (item.sourceMaterielId) {
        existingByMaterielId.set(item.sourceMaterielId, item);
      }
    }
    return { existingItems, existingByMaterielId };
  }

  /**
   * Relit côté serveur les lignes d'un prêt (allocations + leurs headers),
   * sans toucher au miroir. Les headers partagés ne portent pas `loanId` :
   * ils sont retrouvés via le `groupId` des allocations.
   */
  async #fetchLoanProjection(loanId: string): Promise<EventMateriel[]> {
    const result = await this.#collection.list({
      filter: ["loanId = {:loanId}", { loanId }],
      perPage: 200,
    });
    const rows = result.items as unknown as EventMateriel[];
    const allocations = rows.filter((row) => row.groupId);
    const headers: EventMateriel[] = rows.filter((row) => !row.groupId);
    for (const headerId of new Set(
      allocations
        .map((row) => row.groupId)
        .filter((id): id is string => Boolean(id)),
    )) {
      if (headers.some((header) => header.id === headerId)) continue;
      try {
        headers.push(await this.#collection.view(headerId));
      } catch {
        // Header supprimé entre-temps : la référence faible reste légitime.
      }
    }
    return [...headers, ...allocations];
  }

  /**
   * Miroir additif **best effort** des projections serveur d'un prêt. Sert à
   * apparier une projection absente du cache ; un échec réseau laisse la
   * planification sur le cache (les écritures sont de toute façon refusées
   * hors ligne) et ne bloque jamais l'opération.
   *
   * @returns `true` quand la lecture serveur a abouti.
   */
  async #hydrateLoanProjection(loanId: string): Promise<boolean> {
    // Mandat capturé AVANT la relecture serveur : le miroir ne doit pas
    // réinsérer les projections d'une identité sortante après sa purge.
    const mandate = captureIdentityMandate();
    try {
      const rows = await this.#fetchLoanProjection(loanId);
      if (rows.length === 0) return true;
      const applied = await reconcileLocalGuarded(
        this.#collection.getTable(),
        { put: rows },
        {
          mandate,
          onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
        },
      );
      return applied;
    } catch (err) {
      console.debug("[EventMaterielStore] hydrate projection failed:", err);
      return false;
    }
  }

  /**
   * Réconcilie le miroir local avec les projections **serveur** d'un prêt :
   * les lignes serveur sont miroitées et les lignes locales du prêt absentes
   * du serveur sont purgées. Utilisé après une réponse perdue, où le lot a pu
   * committer (les suppressions serveur doivent aussi disparaître du cache).
   */
  async repairLoanProjection(loanId: string): Promise<void> {
    // Une purge entre la relecture serveur et la réconciliation abandonne
    // les deux lots : ni résurrection de lignes supprimées, ni miroir du
    // prêt d'une identité sortante (ADR 0008 — garde au point d'écriture).
    const mandate = captureIdentityMandate();
    const rows = await this.#fetchLoanProjection(loanId);
    const serverIds = new Set(rows.map((row) => row.id));
    const table = this.#collection.getTable();
    const staleIds = (
      await table.filter((row) => row.loanId === loanId).toArray()
    )
      .filter((row) => !serverIds.has(row.id))
      .map((row) => row.id);
    await reconcileLocalGuarded(
      table,
      { delete: staleIds, put: rows },
      {
        mandate,
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      },
    );
  }

  async syncFromLoan(
    loanId: string,
    eventId: string,
    materiels: MaterielLoanItem[],
    responsibleName: string,
    ownerName: string,
    userId: string,
  ): Promise<void> {
    try {
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      const written = await this.stageLoanProjection(batch, {
        loanId,
        eventId,
        materiels,
        responsibleName,
        ownerName,
        userId,
      });
      if (written === 0) return;
      await batch.send();

      console.log(
        `[EventMaterielStore] syncFromLoan: ${loanId} → event ${eventId}, ${materiels.length} items`,
      );
    } catch (err) {
      console.error("[EventMaterielStore] syncFromLoan error:", err);
      throw err;
    }
  }

  async removeByLoan(loanId: string): Promise<void> {
    try {
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      const written = await this.stageLoanRemoval(batch, loanId);
      if (written > 0) await batch.send();

      console.log(
        `[EventMaterielStore] removeByLoan: ${loanId}, ${written} items supprimés`,
      );
    } catch (err) {
      console.error("[EventMaterielStore] removeByLoan error:", err);
      throw err;
    }
  }

  async removeByLoanAndEvent(loanId: string, eventId: string): Promise<void> {
    try {
      const batch = createSyncBatch(pb, {
        onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
      });
      const written = await this.stageLoanRemoval(batch, loanId, eventId);
      if (written > 0) await batch.send();

      console.log(
        `[EventMaterielStore] removeByLoanAndEvent: loan ${loanId}, event ${eventId}, ${written} items supprimés`,
      );
    } catch (err) {
      console.error("[EventMaterielStore] removeByLoanAndEvent error:", err);
      throw err;
    }
  }

  /**
   * Supprime un item et, si lié à un loan, retire la ligne correspondante du loan.
   * Si l'item est un header (pas de groupId), cascade-supprime toutes ses allocations
   * (chacune avec mise à jour du loan si nécessaire).
   *
   * Les retraits et la mise à jour du prêt partent dans le **même lot** : un
   * échec ne laisse ni ligne d'événement retirée sans prêt mis à jour, ni
   * l'inverse.
   */
  async deleteItemAndRemoveFromLoan(itemId: string): Promise<void> {
    this.#loading = true;
    this.#error = null;

    try {
      const item = this.#items?.get(itemId);
      if (!item) {
        throw new Error("Item introuvable");
      }

      const toRemove = [item];
      let allocationCount = 0;
      if (!item.groupId) {
        const allocations = this.#itemsList.filter((i) => i.groupId === itemId);
        allocationCount = allocations.length;
        toRemove.push(...allocations);
      }

      await this.#removeItemsAndUpdateLoans(toRemove);

      console.log(
        `[EventMaterielStore] deleteItemAndRemoveFromLoan: ${itemId}${allocationCount > 0 ? ` + ${allocationCount} allocations` : ""}${item.loanId ? ` (loan ${item.loanId} updated)` : ""}`,
      );
    } catch (err) {
      this.#error =
        err instanceof Error ? err.message : "Erreur de suppression";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Retraits de lignes d'événement + retrait des matériels correspondants du
   * JSON du prêt, en un seul lot. Les ids de matériel retirés sont groupés
   * par prêt pour n'émettre qu'une mise à jour par prêt — la voie
   * `MaterielStore.stageLoanUpdate` écrit le prêt sans redéclencher la
   * projection (sinon boucle et double écriture dans le même lot).
   */
  async #removeItemsAndUpdateLoans(items: EventMateriel[]): Promise<void> {
    const batch = createSyncBatch(pb, {
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    });
    for (const item of items) {
      batch.collection("event_materiel").delete(item.id);
    }

    const removedByLoan = new Map<string, Set<string>>();
    for (const item of items) {
      if (!item.loanId || !item.sourceMaterielId) continue;
      const removed = removedByLoan.get(item.loanId) ?? new Set<string>();
      removed.add(item.sourceMaterielId);
      removedByLoan.set(item.loanId, removed);
    }

    for (const [loanId, removedMaterielIds] of removedByLoan) {
      const loan = materielStore.getLoanById(loanId);
      if (!loan || loan.materielItems.length === 0) continue;
      const remaining = loan.materielItems.filter(
        (item) => !removedMaterielIds.has(item.materielId),
      );
      materielStore.stageLoanUpdate(batch, loanId, { materiels: remaining });
    }

    await batch.send();
  }

  /**
   * Export Markdown indenté : groupes par type, chaque besoin avec ses apports.
   * Format :
   * ## Type
   * - Nom : besoin
   *   -- ok : jean x12, marie (lieu1) x2
   *   -- à vérifier : vanessa (lieu2) x4, lieu3 x5
   *   > notes
   */
  exportToMarkdown(eventName: string, groups: MaterielGroup[]): string {
    if (groups.length === 0) return "";

    const lines: string[] = [];
    lines.push("# Matériel : " + eventName);
    lines.push("");

    // Grouper par type du header
    const byType = new Map<string, MaterielGroup[]>();
    for (const group of groups) {
      const label = getMaterielTypeConfig(group.header.type).label;
      if (!byType.has(label)) byType.set(label, []);
      byType.get(label)!.push(group);
    }

    for (const [typeLabel, typeGroups] of byType) {
      lines.push("## " + typeLabel);
      lines.push("");

      for (const group of typeGroups) {
        const header = group.header;
        const confirmedAllocs = group.allocations.filter(
          (a) => this.resolveStatus(a) === "confirmed",
        );
        const toCheckAllocs = group.allocations.filter(
          (a) => this.resolveStatus(a) === "to_check",
        );

        // Ligne principale : nom + besoin
        lines.push(
          "- " + (header.name || "Sans nom") + " : " + (header.quantity ?? 0),
        );

        // Ok (toujours affiché, inline)
        if (confirmedAllocs.length > 0) {
          lines.push("  -- ok : " + formatAllocsInline(confirmedAllocs));
        } else {
          lines.push("  -- ok : 0");
        }

        // À vérifier (si > 0, inline)
        if (toCheckAllocs.length > 0) {
          lines.push("  -- à vérifier : " + formatAllocsInline(toCheckAllocs));
        }

        // Notes (blockquotes)
        if (header.notes) {
          for (const noteLine of header.notes.split("\n")) {
            lines.push("  > " + noteLine);
          }
        }
      }

      lines.push("");
    }

    return lines.join("\n");
  }

  /**
   * Export CSV groupé par besoin : colonnes Nom, Type, Besoin, Trouvé, À vérifier, Notes.
   */
  exportToCsv(groups: MaterielGroup[]): string {
    if (groups.length === 0) return "";

    const rows = groups.map((group) => {
      const header = group.header;
      const confirmedAllocs = group.allocations.filter(
        (a) => this.resolveStatus(a) === "confirmed",
      );
      const toCheckAllocs = group.allocations.filter(
        (a) => this.resolveStatus(a) === "to_check",
      );

      return {
        name: header.name || "",
        type: getMaterielTypeConfig(header.type).label,
        besoin: header.quantity ?? 0,
        trouve: formatAllocations(
          confirmedAllocs.map((a) => ({
            qty: a.quantity ?? 0,
            who: a.who || "",
            where: a.where || "",
          })),
        ),
        aVerifier: formatAllocations(
          toCheckAllocs.map((a) => ({
            qty: a.quantity ?? 0,
            who: a.who || "",
            where: a.where || "",
          })),
        ),
        notes: header.notes || "",
      };
    });

    return exportMaterielToCsv(rows);
  }

  // =============================================================================
  // CLEANUP
  // =============================================================================

  async destroy(): Promise<void> {
    // Invalide toute initialisation en vol avant le premier await : elle ne
    // doit pas ré-armer le scope ni sa souscription après la destruction.
    ++this.#scopeEpoch;
    this.#collection.unsubscribeAll();
    if (this.#bridge) {
      this.#bridge.subscription.unsubscribe();
      this.#bridge = null;
    }
    // Nettoyer IndexedDB pour éviter les fuites de données entre utilisateurs
    await this.#collection.clearLocal();
    this.#items = new Map();
    this.#currentEventId = null;
    this.#isInitialized = false;
    this.#lastVerdict = null;
    this.#loading = false;
    this.#error = null;
    console.log("[EventMaterielStore] Store détruit");
  }

  /**
   * Purge d'identité (ADR 0007) : désabonne AVANT de vider, puis vide table
   * et curseurs scopés. Le store reste utilisable — le prochain
   * `initializeForEvent` ré-arme la souscription.
   */
  async purgeLocal(): Promise<void> {
    // L'epoch est avancée SYNCHRÔNEMENT : une initialisation en vol revérifie
    // après chacun de ses awaits et abandonne au lieu de ré-armer l'event
    // précédent et sa souscription sur une base déjà purgée (ADR 0008).
    ++this.#scopeEpoch;
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
    this.#items = new Map();
    this.#currentEventId = null;
    this.#isInitialized = false;
    this.#lastVerdict = null;
    this.#loading = false;
    this.#error = null;
  }
}

// Singleton
export const eventMaterielStore = new EventMaterielStore();
