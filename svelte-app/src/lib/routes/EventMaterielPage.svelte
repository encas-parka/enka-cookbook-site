<script lang="ts">
  import {
    Plus,
    LoaderCircle,
    Package,
    Download,
    ClipboardCopy,
    ChevronDown,
    Check,
    Funnel,
    Printer,
    X,
    CircleAlert,
  } from "@lucide/svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { getTeamEventReservationLoan } from "$lib/utils/loan-lifecycle";
  import { isEventEditClosed } from "$lib/utils/events.utils";
  import {
    deriveHeaderTeamAvailabilities,
    loanTeamFilterKey,
    type HeaderTeamAvailability,
    type MaterielNeedsSegment,
  } from "$lib/utils/materiel-needs-lines";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { route } from "$lib/router";
  import EventMaterielGroupCard from "$lib/components/eventMateriel/EventMaterielGroupCard.svelte";
  import EventMaterielAllocationForm from "$lib/components/eventMateriel/EventMaterielAllocationForm.svelte";
  import EventMaterielFilters, {
    type EventMaterielFiltersState,
  } from "$lib/components/eventMateriel/EventMaterielFilters.svelte";
  import EventMaterielModal from "$lib/components/eventMateriel/EventMaterielModal.svelte";
  import AddMaterielNeedsModal from "$lib/components/eventMateriel/AddMaterielNeedsModal.svelte";
  import EventMaterielDockActions from "$lib/components/eventMateriel/EventMaterielDockActions.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import BadgeEventStatus from "$lib/components/ui/BadgeEventStatus.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import EventDocumentsBloc from "$lib/components/documents/EventDocumentsBloc.svelte";
  import DocumentsPanel from "$lib/components/documents/DocumentsPanel.svelte";
  import ResizableSidePanel from "$lib/components/ui/ResizableSidePanel.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import PrintButton from "$lib/components/ui/PrintButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import HelpAction from "$lib/components/ui/HelpAction.svelte";
  import InfoCollapse from "$lib/components/ui/InfoCollapse.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import ListActionBar from "$lib/components/ui/ListActionBar.svelte";
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import ActionList from "$lib/components/ui/ActionList.svelte";
  import ActionRow from "$lib/components/ui/ActionRow.svelte";
  import type { ActiveFilter } from "$lib/components/ui/ActiveFilterChips.svelte";
  import type {
    SortDirection,
    SortOption,
  } from "$lib/components/ui/SortMenu.svelte";
  import type {
    CreateEventMaterielData,
    EventMaterielFilters as EventMaterielFilterOptions,
    EventMaterielSort,
    EventMaterielStatus,
    MaterielGroup,
  } from "$lib/types/event-materiel.types";
  import { online } from "svelte/reactivity/window";
  import {
    shareOrDownload,
    downloadFile,
    toSlug,
  } from "$lib/utils/share-utils";
  import { createScopedInit } from "$lib/utils/scoped-init.svelte";
  import {
    addCalendarDays,
    formatDateRange,
    toInputDate,
  } from "$lib/utils/date-helpers";
  import {
    getMaterielTypeConfig,
    getEventMaterielStatusConfig,
  } from "$lib/utils/materiel.utils";

  // Route params
  let eventId = $derived(route.params.id ?? "");
  const currentEvent = $derived(
    eventId ? eventsStore.getEventById(eventId) : null,
  );
  const materielCount = $derived(eventMaterielStore.count);

  // Permissions — un événement clôturé (surlendemain de dateEnd, jour local)
  // passe en lecture seule : la liste du matériel ne se modifie plus.
  const editClosed = $derived(
    currentEvent ? isEventEditClosed(currentEvent) : false,
  );
  const canEdit = $derived(
    online.current &&
      eventsStore.canUserEditEvent(eventId || "", globalState.userId || "") &&
      currentEvent?.status !== "canceled" &&
      !editClosed,
  );

  // UI State
  let materielModalOpen = $state(false);
  let materielModalId = $state<string | null>(null);
  let needsModalOpen = $state(false);
  /** Preset d'ouverture de la modale unifiée (lien « Voir la réservation »), jamais transmis aux ouvertures normales. */
  let needsPresetTeamId = $state("");
  let needsPresetSegment = $state<MaterielNeedsSegment>("");
  let needsPresetSearch = $state("");
  let editLoanId = $state<string | null>(null);
  let importLoanModalOpen = $state(false);
  let importTeamId = $state<string | null>(null);
  let allocatingForHeaderId = $state<string | null>(null);
  let allocationPresetStatus = $state<EventMaterielStatus | undefined>(
    undefined,
  );

  /** Slots par header : une allocation resoumise garde son id. */
  const allocationIntent = new IntentKey("event-materiel:page");

  // Allocation modal form state
  let allocFormRef: any = $state(null);

  // Lazy-loaded CreateLoanModal component
  let CreateLoanModal:
    | typeof import("$lib/components/teamMatos/CreateLoanModal.svelte").default
    | null = $state(null);

  const myTeams = $derived(teamsStore.myTeams);

  /**
   * Sources d'équipes du header en allocation manuelle, pour les badges du
   * formulaire : disponibilité sur la période de l'événement (±1 jour, prêt
   * d'événement de chaque équipe exclu) et baseline des apports de prêt déjà
   * sur ce header. Même convention que la modale unifiée ; le formulaire ne
   * recalcule rien.
   */
  const allocTeamAvailabilities = $derived.by((): HeaderTeamAvailability[] => {
    if (!allocatingForHeaderId) return [];
    const header = eventMaterielStore.items.find(
      (i) => i.id === allocatingForHeaderId,
    );
    if (!header) return [];
    const periodStart = currentEvent
      ? addCalendarDays(toInputDate(currentEvent.dateStart), -1)
      : "";
    const periodEnd = currentEvent
      ? addCalendarDays(toInputDate(currentEvent.dateEnd), 1)
      : "";
    const loanAllocations = eventMaterielStore
      .getAllocationsForHeader(allocatingForHeaderId)
      .filter((a) => a.loanId)
      .map((a) => ({
        teamId: a.loanId
          ? (materielStore.getLoanById(a.loanId)?.ownerId ?? null)
          : null,
        materielId: a.sourceMaterielId || null,
        quantity: a.quantity || 0,
      }));
    return deriveHeaderTeamAvailabilities({
      headerName: header.name,
      loanAllocations,
      teams: myTeams.map((team) => {
        const existingLoan = getTeamEventReservationLoan(
          materielStore.loans,
          team.id,
          eventId,
        );
        const byId = new Map(
          materielStore.getMaterielsByOwner(team.id).map((m) => [m.id, m]),
        );
        return {
          teamId: team.id,
          teamName: team.name,
          availableMateriels:
            periodStart && periodEnd
              ? materielStore
                  .getAvailableMaterielsForPeriod(
                    team.id,
                    periodStart,
                    periodEnd,
                    existingLoan?.id,
                  )
                  .map((available) => ({
                    materielId: available.id,
                    materielName: available.name,
                    totalQty:
                      byId.get(available.id)?.quantity ??
                      available.quantity ??
                      0,
                    availableForPeriod: available.availableForPeriod,
                  }))
              : [],
          loanItems: (existingLoan?.materielItems ?? []).map((item) => ({
            materielId: item.materielId,
            materielName: item.materielName,
            quantity: item.quantity,
            totalQty: byId.get(item.materielId)?.quantity ?? item.quantity,
          })),
        };
      }),
    });
  });

  /** L'équipe a déjà une réservation active sur cet événement (annulés exclus). */
  function hasTeamLoan(teamId: string): boolean {
    return (
      getTeamEventReservationLoan(materielStore.loans, teamId, eventId) !== null
    );
  }

  /** Équipes importables dans l'overflow de la barre, avec leur mention. */
  const dockTeams = $derived(
    myTeams.map((team) => ({
      id: team.id,
      name: team.name,
      hasReservation: hasTeamLoan(team.id),
    })),
  );

  const userAccessibleLoanIds = $derived.by(() => {
    const myTeamIds = new Set(myTeams.map((t) => t.id));
    const loanIds = new Set<string>();
    for (const item of eventMaterielStore.items) {
      if (item.loanId) {
        const loan = materielStore.getLoanById(item.loanId);
        if (loan && loan.ownerId !== null && myTeamIds.has(loan.ownerId)) {
          loanIds.add(item.loanId);
        }
      }
    }
    return loanIds;
  });

  async function loadCreateLoanModal() {
    if (!CreateLoanModal) {
      const mod =
        await import("$lib/components/teamMatos/CreateLoanModal.svelte");
      CreateLoanModal = mod.default;
    }
  }

  // Filtres
  let filters = $state<EventMaterielFiltersState>({
    types: [],
    statuses: [],
    who: [],
    where: [],
    teams: [],
    search: "",
  });

  // Tri (défaut : par type) — asc pour les deux critères texte.
  let currentSort = $state<EventMaterielSort>({
    field: "type",
    direction: "asc",
  });

  const sortOptions: SortOption[] = [
    { id: "type", label: "Type" },
    { id: "name", label: "Nom" },
  ];

  const availableTypes = [
    "electronic",
    "manual",
    "other",
    "tools",
    "dish",
    "cooking",
    "gaz",
    "hygiene",
  ];

  const availableWho = $derived(eventMaterielStore.getUniqueWhoValues());
  const availableWhere = $derived(eventMaterielStore.getUniqueWhereValues());
  const availableTeams = $derived(eventMaterielStore.getUniqueTeamValues());
  const availableStatuses = $derived(
    eventMaterielStore.getUniqueStatusValues(),
  );

  const groupedItems = $derived(
    eventMaterielStore.getGroupedItems(
      {
        types: filters.types as EventMaterielFilterOptions["types"],
        statuses: filters.statuses as EventMaterielFilterOptions["statuses"],
        who: filters.who,
        where: filters.where,
        teams: filters.teams,
        search: filters.search,
      },
      currentSort,
    ),
  );

  const groupedByType = $derived.by(() => {
    const map = new Map<string, MaterielGroup[]>();
    for (const group of groupedItems) {
      const typeLabel = getMaterielTypeConfig(group.header.type).label;
      if (!map.has(typeLabel)) map.set(typeLabel, []);
      map.get(typeLabel)!.push(group);
    }
    return Array.from(map.entries());
  });

  // Filtres actifs de la barre : les anciens badges deviennent des chips
  // supprimables, avec le même couple (facet, valeur) comme clé stable.
  const activeFilters = $derived.by<ActiveFilter[]>(() => {
    const chips: ActiveFilter[] = [];

    filters.types.forEach((type) => {
      chips.push({
        id: `type:${type}`,
        facet: "type",
        value: type,
        label: getMaterielTypeConfig(type).label,
        color: "badge-secondary",
      });
    });

    filters.statuses.forEach((status) => {
      chips.push({
        id: `status:${status}`,
        facet: "status",
        value: status,
        label: getEventMaterielStatusConfig(status).label,
        color: "badge-accent",
      });
    });

    filters.who.forEach((who) => {
      chips.push({
        id: `who:${who}`,
        facet: "who",
        value: who,
        label: who === "__none__" ? "Personne" : who,
        color: "badge-info",
      });
    });

    filters.where.forEach((where) => {
      chips.push({
        id: `where:${where}`,
        facet: "where",
        value: where,
        label: where === "__none__" ? "À trouver" : where,
        color: "badge-warning",
      });
    });

    filters.teams.forEach((team) => {
      chips.push({
        id: `team:${team}`,
        facet: "team",
        value: team,
        label: team,
        color: "badge-success",
      });
    });

    return chips;
  });

  // Décision produit post-prototype : la recherche à partir de 2 caractères
  // masque les chips sans toucher à l'état des filtres ; ils réapparaissent
  // tels quels quand la recherche repasse sous le seuil.
  const searchHidesChips = $derived(filters.search.length >= 2);
  const visibleFilters = $derived(searchHidesChips ? [] : activeFilters);

  function removeFilter(id: string) {
    const chip = activeFilters.find((item) => item.id === id);
    if (!chip) return;
    switch (chip.facet) {
      case "type":
        filters.types = filters.types.filter((t) => t !== chip.value);
        break;
      case "status":
        filters.statuses = filters.statuses.filter((s) => s !== chip.value);
        break;
      case "who":
        filters.who = filters.who.filter((w) => w !== chip.value);
        break;
      case "where":
        filters.where = filters.where.filter((w) => w !== chip.value);
        break;
      case "team":
        filters.teams = filters.teams.filter((t) => t !== chip.value);
        break;
    }
  }

  function setSortField(field: string) {
    currentSort = {
      field: field as EventMaterielSort["field"],
      direction: "asc",
    };
  }

  function toggleSortDirection() {
    const direction: SortDirection =
      currentSort.direction === "asc" ? "desc" : "asc";
    currentSort = { ...currentSort, direction };
  }

  // Navbar
  $effect(() => {
    if (currentEvent) {
      navBarStore.setConfig({
        actions: navActions,
        // Barre mobile : la page compose son overflow ; la barre fournit le
        // déclencheur de panneau et la recherche intégrée.
        dockActions,
        // La recherche mobile lit le même état `filters.search` que la barre
        // d'actions du contenu : une seule source, aucun état dupliqué.
        dockSearch: {
          placeholder: "Rechercher du matériel…",
          ariaLabel: "Rechercher dans le matériel",
          value: () => filters.search,
          onInput: (value) => (filters.search = value),
        },
      });
    }
  });

  function resetFilters() {
    filters = {
      types: [],
      statuses: [],
      who: [],
      where: [],
      teams: [],
      search: "",
    };
  }

  // =========================================================================
  // EXPORT MARKDOWN, CSV & PRINT
  // =========================================================================

  let printModalOpen = $state(false);

  function getExportSlug(): string {
    return toSlug(currentEvent?.name ?? "") || "materiel";
  }

  function handleExportMarkdown() {
    const name = currentEvent?.name ?? "materiel";
    const markdown = eventMaterielStore.exportToMarkdown(name, groupedItems);
    if (!markdown) return;
    shareOrDownload(markdown, `${getExportSlug()}-materiel.md`);
  }

  function handleExportCsv() {
    const csv = eventMaterielStore.exportToCsv(groupedItems);
    if (!csv) return;
    downloadFile(
      csv,
      `${getExportSlug()}-materiel.csv`,
      "text/csv;charset=utf-8",
    );
  }

  // Menu d'export du header : libellés courts, l'accent reste au bouton.
  const headerExportEntries: ExportEntry[] = [
    {
      id: "markdown",
      label: "Texte (Markdown)",
      icon: Download,
      onSelect: handleExportMarkdown,
    },
    {
      id: "csv",
      label: "CSV (Excel)",
      icon: Download,
      onSelect: handleExportCsv,
    },
  ];

  function openNeedsModal() {
    needsPresetTeamId = "";
    needsPresetSegment = "";
    needsPresetSearch = "";
    needsModalOpen = true;
  }

  function closeNeedsModal() {
    needsModalOpen = false;
    needsPresetTeamId = "";
    needsPresetSegment = "";
    needsPresetSearch = "";
  }

  function openEditForm(itemId: string) {
    materielModalId = itemId;
    materielModalOpen = true;
  }

  function closeMaterielModal() {
    materielModalOpen = false;
    materielModalId = null;
  }

  async function handleAllocation(allocationData: {
    quantity: number;
    status: EventMaterielStatus;
    who: string;
    where: string;
    notes?: string;
  }) {
    if (!allowWrite()) return;
    if (!allocatingForHeaderId) return;
    const header = eventMaterielStore.items.find(
      (i) => i.id === allocatingForHeaderId,
    );
    if (!header) return;

    try {
      const data: CreateEventMaterielData = {
        eventId,
        name: header.name || "",
        type: header.type as CreateEventMaterielData["type"],
        quantity: allocationData.quantity,
        status: allocationData.status,
        groupId: allocatingForHeaderId,
        who: allocationData.who || null,
        where: allocationData.where || null,
        notes: allocationData.notes || null,
      };
      // Slot par header : rejouer la même allocation réutilise son id.
      await eventMaterielStore.addItem(
        data,
        globalState.userId || "",
        allocationIntent,
        `allocation:${allocatingForHeaderId}`,
      );
      allocationIntent.clear();
      toastService.success("Allocation ajoutée");
    } catch (err) {
      reportActionError(err, { context: "EventMaterielPage.allocate" });
    }
    allocatingForHeaderId = null;
    allocationPresetStatus = undefined;
  }

  function closeAllocationModal() {
    allocatingForHeaderId = null;
    allocationPresetStatus = undefined;
  }

  /**
   * « Réserver chez {team} » du formulaire d'allocation manuelle : la saisie
   * manuelle en cours est abandonnée (comme une annulation) et la modale
   * unifiée s'ouvre préfiltrée sur l'équipe, le segment déclaré et le nom du
   * header — presets d'ouverture seulement, retirés à la fermeture.
   */
  function handleReserveTeam(teamId: string) {
    const header = allocatingForHeaderId
      ? eventMaterielStore.items.find((i) => i.id === allocatingForHeaderId)
      : null;
    closeAllocationModal();
    needsPresetTeamId = teamId;
    needsPresetSegment = "declared";
    needsPresetSearch = header?.name?.trim() || "";
    needsModalOpen = true;
  }

  function handleAllocFormFooterSubmit() {
    if (allocFormRef) {
      const formEl = allocFormRef.querySelector(
        "form",
      ) as HTMLFormElement | null;
      if (formEl) {
        formEl.requestSubmit();
      }
    }
  }

  /**
   * « Voir la réservation » (formulaire legacy) : toujours la modale unifiée
   * préfiltrée sur l'équipe du prêt, segment « Besoins Déclarés » — la
   * sienne comme celle d'une équipe réservante étrangère (le select de la
   * modale propose les deux). L'équipe se résout par l'id réel du prêt
   * chargé, sinon par le snapshot de ses allocations. Le chemin legacy ne
   * reste qu'en dernier recours, quand aucune source ne nomme l'équipe.
   */
  async function handleEditLoan(loanId: string) {
    const loan = materielStore.getLoanById(loanId);
    const allocation = eventMaterielStore.items.find(
      (item) => item.loanId === loanId,
    );
    const presetTeamId = loanTeamFilterKey({
      ownerId: loan?.ownerId ?? null,
      ownerName: loan?.ownerName ?? null,
      fromTeamName: allocation?.fromTeamName ?? null,
    });
    if (presetTeamId) {
      needsPresetTeamId = presetTeamId;
      needsPresetSegment = "declared";
      needsPresetSearch = "";
      needsModalOpen = true;
      return;
    }
    await loadCreateLoanModal();
    editLoanId = loanId;
  }

  function handleCloseLoanModal() {
    editLoanId = null;
    importLoanModalOpen = false;
    importTeamId = null;
  }

  async function openImportModal(teamId?: string) {
    if (myTeams.length === 1 || teamId) {
      importTeamId = teamId || myTeams[0]?.id || null;
      if (!importTeamId) return;
      await loadCreateLoanModal();

      const existingLoan = getTeamEventReservationLoan(
        materielStore.loans,
        importTeamId,
        eventId,
      );

      if (existingLoan) {
        editLoanId = existingLoan.id;
      } else {
        importLoanModalOpen = true;
      }
    }
  }

  function getImportTeamName(): string {
    const team = myTeams.find((t) => t.id === importTeamId);
    return team?.name || "";
  }

  // Init keyée sur l'id — « init par id, jamais par montage » : sv-router
  // réutilise le composant entre /event/A et /event/B. Le verdict décide du
  // marquage : ready/stale seulement ; failed ouvre « Réessayer » sans
  // marquer (ADR 0009 — init d'une page event).
  const eventInit = createScopedInit({
    key: () => (eventId && currentEvent ? eventId : null),
    init: (id) => eventMaterielStore.initializeForEvent(id),
    retry: (id) => eventMaterielStore.retry(id),
    onError: (error) =>
      console.error(
        "[EventMaterielPage] Erreur lors de l'initialisation:",
        error,
      ),
  });
</script>

{#snippet navActions()}
  <div class="flex items-center gap-2">
    <ExportMenu iconOnly menuClass="w-48" entries={headerExportEntries} />
    <PrintButton
      label="Imprimer la liste"
      onclick={() => (printModalOpen = true)}
    />
  </div>
{/snippet}

{#snippet dockActions()}
  <EventMaterielDockActions
    teams={dockTeams}
    canEdit={canEdit === true}
    onExportText={handleExportMarkdown}
    onExportExcel={handleExportCsv}
    onPrint={() => (printModalOpen = true)}
    onAddItem={openNeedsModal}
    onImportTeam={openImportModal}
  />
{/snippet}

{#snippet emptyAction(_compact: boolean)}{/snippet}

<ActiveFiltersIndicator
  filters={visibleFilters.map((filter) => filter.label)}
  onReset={resetFilters}
/>

<ResizableSidePanel
  open={documentsAccess.isOpen &&
    documentsAccess.active &&
    !globalState.isMobile}
  persistKey="event-docs-panel-width"
  sideLabel="Documents"
  resizerLabel="Redimensionner les documents"
  sideHeight="fill"
>
  {#snippet main()}
    <div class="overflow-x-clip print:hidden">
      <div class="flex">
        <div class="shrink-0 print:hidden">
          <LeftPanel sticky={true}>
            <EventMaterielFilters
              bind:filters
              {availableTypes}
              {availableWho}
              {availableWhere}
              {availableStatuses}
              {availableTeams}
              onReset={resetFilters}
              disabled={eventMaterielStore.loading}
            />
          </LeftPanel>
        </div>

        <div class="min-w-0 flex-1">
          <PageContent>
            <!-- Header -->
            <PageHeader
              title={currentEvent?.name ?? "Matériel"}
              dateRange={formatDateRange(
                currentEvent?.dateStart,
                currentEvent?.dateEnd,
              )}
            >
              {#snippet badge()}
                {#if currentEvent}
                  <BadgeEventStatus status={currentEvent.status} />
                {/if}
              {/snippet}

              {#snippet meta()}
                {#if currentEvent}
                  <span class="text-sm">
                    {materielCount} élément{materielCount > 1 ? "s" : ""}
                  </span>
                {/if}
              {/snippet}
            </PageHeader>

            {#if editClosed}
              <div
                class="alert alert-soft alert-warning max-sm:alert-vertical mt-4"
                id="info-closed-event"
              >
                <CircleAlert class="size-5 shrink-0" />
                Événement clôturé : la liste du matériel n'est plus modifiable. Une
                nouvelle date de repas le rouvre.
              </div>
            {/if}

            {#if eventInit.failedFor === eventId && eventMaterielStore.count === 0}
              <div class="mb-4">
                <RetryNotice
                  message="Impossible de charger le matériel et aucune copie locale n'est disponible."
                  retrying={eventInit.retrying}
                  onRetry={() => eventInit.retry()}
                />
              </div>
            {/if}

            <InfoCollapse
              summary="Lister le matériel requis pour l'événement et suivre ce qui est trouvé, emprunté ou confirmé. Chaque ligne requise peut recevoir plusieurs apports."
              class="my-8"
            >
              <h3>Ajouter du matériel requis</h3>
              <ul>
                <li>
                  <strong>Ajouter du matériel</strong> via la rangée
                  <HelpAction icon={Plus} label="Ajouter du matériel" /> sous la barre
                  de recherche : la modale unifiée permet de compléter la liste de
                  matériel requis, de chercher au catalogue ou de réserver depuis
                  vos équipes.
                </li>
                <li>
                  <strong>Importer le matériel d'une équipe</strong>
                  (réservation/prêt) via le menu « Plus d'actions » de la barre mobile,
                  ou depuis l'état vide de la liste.
                </li>
              </ul>

              <h3>Suivre les apports</h3>
              <ul>
                <li>
                  Le matériel requis (ex. 5 tables pliantes) se couvre par
                  <strong>plusieurs apports</strong> : une personne en apporte 3,
                  une autre 2.
                </li>
                <li>
                  Pour chaque apport, choisissez le statut :
                  <strong>À trouver</strong> (encore recherché),
                  <strong>À vérifier</strong> (une piste à confirmer) ou
                  <strong>Ok</strong> (matériel acquis). Cliquez sur un apport pour
                  l'éditer ou le supprimer.
                </li>
                <li>
                  Précisez <strong>qui</strong> apporte le matériel et
                  <strong>d'où</strong> il vient (lieu de stockage).
                </li>
              </ul>

              <h3>Retrouver et exporter</h3>
              <ul>
                <li>
                  <strong>Filtrer</strong> par type, statut, qui, lieu ou équipe
                  {#if globalState.isMobile}
                    — le bouton filtres
                    <HelpAction icon={Funnel} shape="circle" /> en bas à gauche
                  {:else}
                    — panneau de gauche
                  {/if}. La <strong>recherche</strong> se fait dans la barre
                  au-dessus de la liste. <strong>Trier</strong> par type ou nom.
                </li>
                <li>
                  Les chips « Filtres actifs : » de la barre indiquent les
                  filtres en cours ; cliquez sur une chip pour la retirer, ou
                  utilisez « Tout effacer » quand plusieurs sont actifs.
                </li>
                <li>
                  <strong>Exporter</strong> la liste via le bouton export
                  <HelpAction icon={Download} shape="circle" /> — Texte (Markdown),
                  CSV (Excel) — et <strong>l'imprimer</strong> via le bouton
                  impression <HelpAction icon={Printer} shape="circle" />.
                  L'export et l'impression tiennent compte des filtres actifs.
                </li>
              </ul>

              <h3>Bon à savoir</h3>
              <ul>
                <li>
                  Tous les participants invités peuvent modifier le matériel.
                </li>
              </ul>
            </InfoCollapse>

            <!-- Bloc Documents attachés -->
            <EventDocumentsBloc
              {eventId}
              tag="materiel"
              tagLabel="Matériel"
              canEdit={!!canEdit}
            />

            <!-- Barre d'actions : recherche, tri, filtres actifs -->
            <ListActionBar
              search={filters.search}
              onSearch={(value) => (filters.search = value)}
              searchPlaceholder="Rechercher du matériel…"
              searchAriaLabel="Rechercher dans le matériel"
              sortField={currentSort.field}
              direction={currentSort.direction}
              {sortOptions}
              onSortField={setSortField}
              onDirection={toggleSortDirection}
              activeFilters={visibleFilters}
              onRemoveFilter={removeFilter}
              onResetFilters={resetFilters}
              contextAction={emptyAction}
            />

            {#if canEdit}
              <ActionList variant="primary" class="ms-auto w-full lg:max-w-2/3">
                <ActionRow
                  icon={Plus}
                  title="Ajouter du matériel"
                  description="Complétez ou modifiez la liste de matériel requis pour cet événement, ou réservez-en depuis vos équipes."
                  onActivate={openNeedsModal}
                  variant="primary"
                />
              </ActionList>
            {/if}

            <!-- Loading -->
            {#if eventMaterielStore.loading && eventMaterielStore.count === 0}
              <div class="flex justify-center py-12">
                <LoaderCircle
                  class="text-base-content/30 h-8 w-8 animate-spin"
                />
              </div>
            {:else if groupedItems.length === 0}
              <div class="text-base-content/50 py-12 text-center">
                <Package class="mx-auto mb-2 h-12 w-12 opacity-30" />
                <p>
                  {#if eventMaterielStore.count === 0}Aucun matériel ajouté{:else}Aucun
                    résultat pour ces filtres{/if}
                </p>
                {#if eventMaterielStore.count === 0 && canEdit}
                  <div class="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      class="btn btn-primary btn-sm"
                      onclick={openNeedsModal}
                    >
                      <Plus class="h-4 w-4" />
                      Ajouter un item
                    </button>
                    {#if myTeams.length === 1}
                      <button
                        class="btn btn-outline btn-sm"
                        onclick={() => openImportModal()}
                      >
                        <ClipboardCopy class="h-4 w-4" />
                        Importer depuis {myTeams[0].name}
                      </button>
                    {:else if myTeams.length > 1}
                      <!-- Plusieurs équipes : l'appel sans teamId sortirait sans
                     effet (openImportModal), on laisse choisir l'équipe. -->
                      <div class="dropdown dropdown-end">
                        <div
                          tabindex="0"
                          role="button"
                          class="btn btn-outline btn-sm"
                        >
                          <ClipboardCopy class="h-4 w-4" />
                          Importer depuis…
                          <ChevronDown size={14} class="opacity-50" />
                        </div>
                        <ul
                          class="menu dropdown-content border-base-200 bg-base-100 z-1 mt-3 w-52 rounded-xl border p-2 font-medium shadow-xl"
                        >
                          {#each myTeams as team (team.id)}
                            <li>
                              <button onclick={() => openImportModal(team.id)}>
                                <ClipboardCopy class="size-4" />
                                {team.name}
                              </button>
                            </li>
                          {/each}
                        </ul>
                      </div>
                    {/if}
                  </div>
                {/if}
              </div>
            {:else}
              <div class="mt-8 grid grid-cols-1 gap-1">
                {#each groupedItems as group (group.header.id)}
                  <EventMaterielGroupCard
                    {group}
                    {canEdit}
                    onEditItem={(item) => openEditForm(item.id)}
                    onAddAllocation={(headerId, status) => {
                      allocatingForHeaderId = headerId;
                      allocationPresetStatus = status;
                    }}
                  />
                {/each}
              </div>
            {/if}
          </PageContent>
        </div>
      </div>
    </div>
  {/snippet}
  {#snippet side()}
    <DocumentsPanel />
  {/snippet}
</ResizableSidePanel>

<!-- Vue TABLEAU pour l'impression (print-only) -->
<div class="print-only w-full">
  <h2 class="text-lg font-bold">
    Matériel pour {currentEvent?.name ?? ""}
  </h2>

  {#each groupedByType as [typeLabel, typeGroups] (typeLabel)}
    <div class="break-inside-avoid">
      <div class="mt-6 mb-2">
        <div class="border-b-2 border-gray-800 pb-1 font-bold uppercase">
          {typeLabel}
          <span class="ml-2 text-sm font-normal normal-case opacity-70"
            >({typeGroups.length} items)</span
          >
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="table-compact table w-full border-collapse">
          <thead>
            <tr class="border-b border-gray-400 bg-gray-100 text-left">
              <th class="w-1/12 border px-2 py-1">Check</th>
              <th class="w-3/12 border px-2 py-1">Nom</th>
              <th class="w-1/12 border px-2 py-1 text-center">Besoin</th>
              <th class="w-3/12 border px-2 py-1">Trouvé</th>
              <th class="w-3/12 border px-2 py-1">À vérifier</th>
              <th class="w-1/12 border px-2 py-1">Notes</th>
            </tr>
          </thead>
          <tbody>
            {#each typeGroups as group (group.header.id)}
              {const confirmedAllocs = $derived(
                group.allocations.filter(
                  (a) => eventMaterielStore.resolveStatus(a) === "confirmed",
                ),
              )}
              {const toCheckAllocs = $derived(
                group.allocations.filter(
                  (a) => eventMaterielStore.resolveStatus(a) === "to_check",
                ),
              )}
              <tr class="break-inside-avoid border-b border-gray-300">
                <td class="border px-2 py-1 text-center">
                  <div class="mx-auto h-4 w-4 border border-gray-400"></div>
                </td>
                <td class="border px-2 py-1 font-medium">
                  {group.header.name || "Sans nom"}
                </td>
                <td class="border px-2 py-1 text-center font-bold">
                  {group.header.quantity ?? 0}
                </td>
                <td class="border px-2 py-1 text-sm">
                  {#if confirmedAllocs.length > 0}
                    {confirmedAllocs
                      .map((a) => {
                        const parts: string[] = [];
                        if (a.who) parts.push(a.who);
                        if (a.where) parts.push(a.where);
                        return parts.length > 0
                          ? `${a.quantity ?? 0} (${parts.join(" - ")})`
                          : `${a.quantity ?? 0}`;
                      })
                      .join(", ")}
                  {:else}
                    <span class="opacity-30">-</span>
                  {/if}
                </td>
                <td class="border px-2 py-1 text-sm">
                  {#if toCheckAllocs.length > 0}
                    {toCheckAllocs
                      .map((a) => {
                        const parts: string[] = [];
                        if (a.who) parts.push(a.who);
                        if (a.where) parts.push(a.where);
                        return parts.length > 0
                          ? `${a.quantity ?? 0} (${parts.join(" - ")})`
                          : `${a.quantity ?? 0}`;
                      })
                      .join(", ")}
                  {:else}
                    <span class="opacity-30">-</span>
                  {/if}
                </td>
                <td class="border px-2 py-1 text-sm text-nowrap">
                  {group.header.notes
                    ? group.header.notes.length > 30
                      ? group.header.notes.slice(0, 30) + "…"
                      : group.header.notes
                    : ""}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  {/each}
</div>

<!-- Modal unifiée ajout/édition de matériel -->
<EventMaterielModal
  isOpen={materielModalOpen}
  onClose={closeMaterielModal}
  {eventId}
  itemId={materielModalId}
  onEditLoan={handleEditLoan}
/>

<!-- Formulaire d'allocation -->
{#if allocatingForHeaderId}
  {const allocHeader = $derived(
    eventMaterielStore.items.find((i) => i.id === allocatingForHeaderId),
  )}
  {const allocRemaining = $derived(
    eventMaterielStore.getRemainingQuantity(allocatingForHeaderId),
  )}
  {const allocSummary = $derived(
    eventMaterielStore.getAllocationSummary(allocatingForHeaderId),
  )}
  {#if allocHeader}
    <ModalContainer isOpen={true} maxWidth="sm" onClose={closeAllocationModal}>
      <ModalHeader
        title={allocHeader.name || "Ajouter"}
        onClose={closeAllocationModal}
      />
      <ModalContent>
        <div bind:this={allocFormRef}>
          <EventMaterielAllocationForm
            remainingQuantity={allocRemaining}
            confirmedQuantity={allocSummary.confirmedQty}
            toCheckQuantity={allocSummary.toCheckQty}
            teamAvailabilities={allocTeamAvailabilities}
            onReserveTeam={handleReserveTeam}
            whereSuggestions={availableWhere}
            presetStatus={allocationPresetStatus}
            defaultWho={globalState.userName}
            onSubmit={handleAllocation}
            onCancel={closeAllocationModal}
          />
        </div>
      </ModalContent>
      <ModalFooter>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          onclick={closeAllocationModal}
        >
          <X class="size-4" />
          Annuler
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={handleAllocFormFooterSubmit}
          data-action="save"
        >
          <Check class="size-4" />
          Enregistrer
        </button>
      </ModalFooter>
    </ModalContainer>
  {/if}
{/if}

<!-- Modale unifiée : catalogue, besoins et réservations team -->
<AddMaterielNeedsModal
  isOpen={needsModalOpen}
  onClose={closeNeedsModal}
  {eventId}
  initialTeamId={needsPresetTeamId}
  initialSegment={needsPresetSegment}
  initialSearch={needsPresetSearch}
/>

<!-- Modal de réservation (édition ou import) -->
{#if CreateLoanModal}
  {#if editLoanId}
    {const loan = $derived(materielStore.getLoanById(editLoanId))}
    <CreateLoanModal
      isOpen={true}
      onClose={handleCloseLoanModal}
      onSuccess={handleCloseLoanModal}
      ownerId={loan?.ownerId || ""}
      ownerName={loan?.ownerName || ""}
      loanId={editLoanId}
    />
  {/if}
  {#if importLoanModalOpen && importTeamId}
    <CreateLoanModal
      isOpen={true}
      onClose={handleCloseLoanModal}
      onSuccess={handleCloseLoanModal}
      ownerId={importTeamId}
      ownerName={getImportTeamName()}
      preselectedEventId={eventId}
    />
  {/if}
{/if}

<!-- Modal de confirmation impression -->
<ConfirmModal
  isOpen={printModalOpen}
  title="Imprimer la liste de matériel"
  message="Vous pouvez affiner le matériel à imprimer en utilisant les filtres (type, statut, responsable, lieu…). Lors de l'impression, ajustez les options « Marges » et « Échelle » du navigateur pour un rendu optimal."
  variant="info"
  confirmLabel="Imprimer"
  cancelLabel="Annuler"
  onConfirm={() => {
    printModalOpen = false;
    setTimeout(() => {
      window.print();
    }, 300);
  }}
  onCancel={() => (printModalOpen = false)}
/>
