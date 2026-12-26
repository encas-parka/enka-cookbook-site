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
  createSyncBatch,
  createSyncCollection,
  bridgeToMapFiltered,
  db,
  pb,
  hasPassVerdict,
  passVerdict,
  syncRegistry,
  type BridgeResult,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  reconcileIntents,
  type IntentKey,
} from "$lib/db-sync/intent-key";
import { reduceEventLoan } from "$lib/services/pb-event-loan";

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

/** Meilleur header d'accueil pour un nom de matériel, parmi une liste donnée. */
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

  /**
   * Rattache une ligne à un header (besoin). Pour le header auto-créé d'un
   * prêt (`loanId` non vide, `groupId` vide), le geste porte sur ses
   * allocations : chacune est rattachée à la cible (`groupId` seul), puis le
   * header vidé est supprimé (marqueur `loanId`). Une ligne de prêt sans
   * allocation enfant (cas historique) reste un simple rattachement de
   * `groupId`. Le statut n'est jamais écrit sur une ligne de prêt (le statut
   * d'une allocation est dérivé du prêt par le serveur) ; pour une ligne hors
   * prêt, l'invariant « une allocation ne reste pas "to_find" » s'applique.
   */
  async linkToHeader(itemId: string, headerId: string | null): Promise<void> {
    const item = this.#items?.get(itemId);

    // Header auto-créé d'un prêt : déplacer ses allocations puis supprimer le
    // header vidé. Les erreurs des écritures unitaires remontent : pas de
    // succès silencieux.
    if (headerId && item && item.loanId && !item.groupId) {
      const allocations = this.getAllocationsForHeader(itemId);
      if (allocations.length > 0) {
        for (const allocation of allocations) {
          await this.updateItem(allocation.id, { groupId: headerId });
        }
        await this.deleteItem(itemId);
        return;
      }
    }

    const updateData: UpdateEventMaterielData = { groupId: headerId };

    // Invariant : quand on attache à un header, le statut ne peut pas être "to_find"
    // — lignes hors prêt seulement : le statut d'une allocation de prêt est
    // dérivé du prêt par le serveur.
    if (
      headerId &&
      item &&
      !item.loanId &&
      this.resolveStatus(item) === "to_find"
    ) {
      updateData.status = "to_check";
    }

    await this.updateItem(itemId, updateData);
  }

  /**
   * Rattache une allocation à un nouveau header et nettoie l'ancien header
   * s'il se retrouve vide (0 allocations) et qu'il porte le marqueur
   * d'auto-création (`loanId` non vide). Un header manuel vide n'est jamais
   * supprimé implicitement par ce geste.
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
    const oldHeader = this.#items?.get(oldHeaderId);

    // Effectuer le rattachement
    await this.linkToHeader(itemId, newHeaderId);

    // Re-vérifier après le link : une allocation ajoutée entre-temps (realtime)
    // peut encore occuper l'ancien header ; l'allocation déplacée est exclue
    // du décompte (le pont liveQuery n'a pas forcément rejoué sa nouvelle ligne).
    const remainingAllocations = this.#itemsList.filter(
      (i) => i.groupId === oldHeaderId && i.id !== itemId,
    ).length;

    // Nettoyage borné au marqueur d'auto-création (`loanId`)
    if (remainingAllocations === 0 && oldHeader && oldHeader.loanId) {
      await this.deleteItem(oldHeaderId);
      return { orphanDeleted: true, orphanName: oldHeader.name || "Sans nom" };
    }

    return { orphanDeleted: false };
  }

  getAvailableHeadersForLink(excludeItemId?: string): EventMateriel[] {
    return this.headers.filter((h) => h.id !== excludeItemId);
  }

  /**
   * Supprime un item et ses apports. Une ligne liée à un prêt (`loanId` non
   * vide) n'est pas supprimée côté client : le matériel est retiré du JSON
   * du prêt résolu localement, ou par la route `event-loan-reduce` si le prêt
   * n'est pas chargé (étranger) ; la projection (allocation et header vide)
   * est tenue par le serveur. Les lignes manuelles (`loanId` vide) sont
   * supprimées directement. Si l'item est un header (pas de groupId), ses
   * allocations suivent la même règle.
   *
   * Les suppressions manuelles et les mises à jour des prêts locaux partent
   * dans un même lot, envoyé après les appels de route éventuels : un échec de
   * route rejette sans écrire le lot.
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
   * Supprime les lignes manuelles (`loanId` vide), retire les matériels
   * correspondants du JSON des prêts résolus localement (`materielItems` non
   * vide) et route les réservations des prêts non résolus localement
   * (étrangers ou sans items connus) vers `event-loan-reduce` (quantité cible
   * 0, un appel par prêt, séquentiel).
   *
   * Les appels de route partent avant l'envoi du lot manuel : un refus serveur
   * rejette le geste sans écrire la suppression ni la mise à jour locale. Pour
   * les lignes de prêt, aucune écriture `event_materiel` n'est émise par le
   * client : la projection est tenue par le serveur.
   */
  async #removeItemsAndUpdateLoans(items: EventMateriel[]): Promise<void> {
    const batch = createSyncBatch(pb, {
      onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
    });
    let wrote = false;

    const removedByLoan = new Map<
      string,
      { eventId: string; materielIds: Set<string> }
    >();
    for (const item of items) {
      if (item.loanId) {
        if (!item.sourceMaterielId) {
          // Un header auto-créé (sans groupId) reste tenu par le
          // planificateur serveur ; une allocation sans matériel source ne
          // peut donner lieu à aucune écriture : erreur explicite, jamais un
          // succès silencieux.
          if (item.groupId) {
            throw new Error(
              "Allocation de prêt sans matériel source : retrait impossible.",
            );
          }
          continue;
        }
        const entry = removedByLoan.get(item.loanId) ?? {
          eventId: item.eventId || this.#currentEventId || "",
          materielIds: new Set<string>(),
        };
        entry.materielIds.add(item.sourceMaterielId);
        removedByLoan.set(item.loanId, entry);
        continue;
      }
      batch.collection("event_materiel").delete(item.id);
      wrote = true;
    }

    const foreignReductions: Array<{
      loanId: string;
      eventId: string;
      materielIds: string[];
    }> = [];
    for (const [loanId, entry] of removedByLoan) {
      const loan = materielStore.getLoanById(loanId);
      if (!loan || !loan.materielItems || loan.materielItems.length === 0) {
        foreignReductions.push({
          loanId,
          eventId: entry.eventId,
          materielIds: [...entry.materielIds],
        });
        continue;
      }
      const remaining = loan.materielItems.filter(
        (item) => !entry.materielIds.has(item.materielId),
      );
      materielStore.stageLoanUpdate(batch, loanId, { materiels: remaining });
      wrote = true;
    }

    for (const reduction of foreignReductions) {
      await reduceEventLoan({
        eventId: reduction.eventId,
        loanId: reduction.loanId,
        items: reduction.materielIds.map((materielId) => ({
          materielId,
          quantity: 0,
        })),
      });
    }

    if (wrote) await batch.send();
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
