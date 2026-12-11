<script lang="ts">
  /**
   * Page dossier d'un emprunt : création, modification, fiche de retour et
   * export Markdown.
   *
   * Deux urls, un même écran :
   * - `/dashboard/loans/:teamId/new` → création ;
   * - `/dashboard/loans/:teamId/loan/:loanId` → dossier (réservation + retour).
   *
   * La vue par défaut est pilotée par la phase : réservation avant et le jour
   * du début, fiche de retour ensuite. Les gestes de retour restent des
   * boutons en L3 du header ; une rangée sous le header bascule vers l'autre
   * vue ; les onglets internes ont disparu. Les actions globales
   * vivent dans la navbar, les facettes de la liste dans la sidebar (desktop)
   * ou le drawer (mobile), et seulement tant que les items sont éditables.
   */
  import {
    Ban,
    CalendarClock,
    Check,
    Download,
    Eye,
    LoaderCircle,
    RotateCcw,
    User,
    Users,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import { navigate, route } from "$lib/router";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import LoanForm from "$lib/components/teamMatos/loan/LoanForm.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import LoanReturnForm from "$lib/components/teamMatos/loan/LoanReturnForm.svelte";
  import LoanMaterielFilters from "$lib/components/teamMatos/loan/LoanMaterielFilters.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import ActionList from "$lib/components/ui/ActionList.svelte";
  import ActionRow from "$lib/components/ui/ActionRow.svelte";
  import MaterielTabs from "$lib/components/teamMatos/MaterielTabs.svelte";
  import type { LoanSelectionSummary } from "$lib/components/teamMatos/loan/loan.types";
  import {
    EMPTY_LOAN_FILTERS,
    type LoanListFilters,
  } from "$lib/utils/materiel-list.utils";
  import {
    getLoanEditPolicy,
    type LoanEditPolicy,
  } from "$lib/utils/loan-lifecycle";
  import {
    getLoanPhaseConfig,
    MATERIEL_TYPE_ORDER,
  } from "$lib/utils/materiel.utils";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";

  type Tab = "reservation" | "return";

  const teamId = $derived(route.params.teamId ?? "");
  const loanId = $derived(route.params.loanId ?? undefined);
  const isCreate = $derived(!loanId);

  const team = $derived(
    teamsStore.myTeams.find((t) => t.id === teamId) ?? null,
  );

  const loan = $derived(loanId ? materielStore.getLoanById(loanId) : undefined);
  const policy = $derived<LoanEditPolicy | null>(
    loan ? getLoanEditPolicy(loan) : null,
  );
  const phaseConfig = $derived(loan ? getLoanPhaseConfig(loan) : null);

  /** Event lié : le nom courant prime sur le `eventName` dénormalisé. */
  const loanEvent = $derived(
    loan?.eventId ? eventsStore.getEventById(loan.eventId) : null,
  );
  const loanEventName = $derived(loanEvent?.name ?? loan?.eventName ?? "");
  const headerTitle = $derived(
    isCreate
      ? "Nouvelle réservation"
      : loanEventName || "Réservation de matériel",
  );
  const loanDateRange = $derived(
    loan ? formatDateRange(loan.startDate, loan.endDate) : "",
  );
  const expectedReturn = $derived(
    loan?.expectedReturnDate
      ? formatDateRange(loan.expectedReturnDate, null)
      : "",
  );
  const expectedReturnLabel = $derived(
    expectedReturn
      ? `Retour annoncé le ${expectedReturn.replace(/^Le /, "")}`
      : "",
  );

  let tab = $state<Tab>("reservation");
  /** L'onglet par défaut n'est décidé qu'une fois (le store peut tarder). */
  let tabDecided = $state(false);
  let announceFocusRequested = $state(false);

  let form = $state<ReturnType<typeof LoanForm>>();
  let valid = $state(false);
  let busy = $state(false);
  let dirty = $state(false);
  let summary = $state<LoanSelectionSummary>({ itemCount: 0, totalUnits: 0 });

  let returnForm = $state<ReturnType<typeof LoanReturnForm>>();
  let returnValid = $state(false);
  let returnSaving = $state(false);
  let returnDirty = $state(false);
  let returnReadOnly = $state(false);

  /** Facettes de la sidebar, appliquées à la liste via le cœur du formulaire. */
  let listFilters = $state<LoanListFilters>({ ...EMPTY_LOAN_FILTERS });

  /** Types présents dans l'inventaire de l'équipe, dans l'ordre canonique. */
  const availableTypes = $derived.by(() => {
    if (!teamId) return [];
    const present = new Set<string>();
    for (const m of materielStore.materiels) {
      if (m.teamId === teamId || m.shareableWith?.includes(teamId)) {
        present.add(m.type || "other");
      }
    }
    return MATERIEL_TYPE_ORDER.filter((t) => present.has(t)).concat(
      [...present].filter((t) => !MATERIEL_TYPE_ORDER.includes(t)).sort(),
    );
  });

  function resetListFilters() {
    listFilters = { ...EMPTY_LOAN_FILTERS };
  }

  // Vue par défaut : `?tab=` explicite quand il est légitime, sinon la phase
  // décide (réservation avant / jour J, fiche de retour après).
  $effect(() => {
    if (tabDecided) return;
    if (isCreate) {
      tab = "reservation";
      tabDecided = true;
      return;
    }
    if (!loan) return;

    const explicit = route.search?.tab;
    const currentPolicy = getLoanEditPolicy(loan);
    if (explicit === "reservation") {
      tab = "reservation";
    } else if (explicit === "return" && currentPolicy.canViewReturn) {
      tab = "return";
    } else {
      tab = currentPolicy.defaultView;
    }
    tabDecided = true;
    if (route.search?.announce === "1" && tab === "return") {
      announceFocusRequested = true;
    }
  });

  // Le formulaire de retour n'est monté qu'après la décision de vue : le
  // focus d'annonce attend son bind:this.
  $effect(() => {
    if (!announceFocusRequested || tab !== "return" || !returnForm) return;
    announceFocusRequested = false;
    returnForm.focusAnnounce();
  });

  /**
   * Gestes de retour en L3 du header : ajuster la date tant qu'elle est
   * éditable, sinon annoncer un retard. Boutons stylés selon `primary`,
   * pas des bascules : le second ne fait que cibler le champ d'annonce
   * du formulaire déjà affiché.
   */
  const returnAction = $derived.by(() => {
    if (tab !== "return" || !loan || !policy) return null;

    if (policy.canEditEndDate) {
      return {
        label: "Ajuster la date de retour",
        primary: false,
        run: () => (tab = "reservation"),
      };
    }
    if (policy.canAnnounceLateReturn) {
      return {
        label: "Annoncer un retard",
        primary: true,
        run: () => returnForm?.focusAnnounce(),
      };
    }
    return null;
  });

  /**
   * Bascule de vue en rangée découvrable, sur sa propre ligne sous le
   * header : vers la réservation quand la fiche de retour n'offre plus
   * de geste propre, vers la fiche de retour dès qu'elle est visible.
   */
  const viewSwitch = $derived.by(() => {
    if (!loan || !policy || isCreate) return null;

    if (tab === "return") {
      if (returnAction) return null;
      return {
        label: "Voir la réservation",
        icon: Eye,
        description:
          "Consultez la réservation sans toucher à la fiche de retour.",
        run: () => (tab = "reservation"),
      };
    }

    if (policy.canViewReturn) {
      return {
        label: "Fiche de retour",
        icon: RotateCcw,
        description: "Déclarez l'état du matériel rendu, item par item.",
        run: () => (tab = "return"),
      };
    }
    return null;
  });

  /** « Emprunt non effectué » : action L3, après le début et avant retour. */
  const canNonOccurrence = $derived(
    tab === "return" && !!policy?.canNonOccurrence && !returnReadOnly,
  );

  // Le store peut être en retard sur une url profonde : on patiente avant de
  // conclure à l'absence.
  $effect(() => {
    if (!loanId || loan) return;
    const timer = setTimeout(() => (missing = true), 2000);
    return () => clearTimeout(timer);
  });

  // Sans équipe : la page n'a pas de propriétaire de réservation.
  $effect(() => {
    if (!teamId) {
      toastService.error("Équipe introuvable");
      navigate("/dashboard/loans");
    }
  });

  $effect(() => {
    navBarStore.setConfig({
      actions: navActions,
      // Barre mobile : export en outline, l'accent reste au CTA de validation.
      dockActions,
    });
  });

  /** Délai dépassé sans emprunt en store : l'emprunt n'existe pas. */
  let missing = $state(false);

  function goBack() {
    navigate(`/dashboard/loans/${teamId}`);
  }

  function handleSaved(saved?: { id: string }) {
    if (saved?.id) {
      // Création : on ouvre le dossier de l'emprunt créé.
      navigate(`/dashboard/loans/${teamId}/loan/${saved.id}`);
      return;
    }
    // Modification : la page reste en place, le store est à jour.
  }

  function handleCancelled() {
    toastService.success("Réservation annulée");
    goBack();
  }

  function handleNonOccurrence() {
    goBack();
  }

  function handleExportLoan() {
    if (!loan) return;
    const markdown = materielStore.exportLoanToMarkdown(loan.id);
    if (!markdown) return;
    const slug = toSlug(
      loan.eventName || loan.responsibleName || "reservation",
    );
    shareOrDownload(markdown, `${slug || "reservation"}-reservation.md`);
  }

  const returnExportEntry: ExportEntry = {
    id: "loan-return-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: () => returnForm?.exportSheet(),
  };

  const loanExportEntry: ExportEntry = {
    id: "loan-reservation-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: handleExportLoan,
  };
</script>

{#snippet exportAction(
  entry: ExportEntry,
  surface: "header" | "dock",
  ariaLabel: string,
  disabled: boolean,
)}
  <ExportButton
    {entry}
    variant="outline"
    iconOnly={surface === "header"}
    dockIcon={surface === "dock"}
    {disabled}
    {ariaLabel}
  />
{/snippet}

{#snippet pageActions(surface: "header" | "dock")}
  {#if tab === "return" && loan}
    {@render exportAction(
      returnExportEntry,
      surface,
      "Exporter la fiche de retour en Markdown",
      returnSaving,
    )}
    {#if !returnReadOnly}
      <button
        class="btn btn-primary btn-sm"
        onclick={() => returnForm?.submit()}
        disabled={!returnValid || returnSaving || !returnDirty}
      >
        {#if returnSaving}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <RotateCcw class="h-4 w-4" />
        {/if}
        <span>Valider le retour</span>
      </button>
    {/if}
  {:else}
    {#if !isCreate}
      {@render exportAction(
        loanExportEntry,
        surface,
        "Exporter la réservation en Markdown",
        false,
      )}
    {/if}
    {#if isCreate || policy?.canEditAny}
      <button
        class="btn btn-primary btn-sm"
        onclick={() => form?.submit()}
        disabled={!valid || busy || (!isCreate && !dirty)}
      >
        {#if busy}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <Check class="h-4 w-4" />
        {/if}
        <span>{isCreate ? "Créer la réservation" : "Enregistrer"}</span>
      </button>
    {/if}
  {/if}
{/snippet}

{#snippet navActions()}
  <div class="flex items-center gap-2">
    {@render pageActions("header")}
  </div>
{/snippet}

{#snippet dockActions()}
  {@render pageActions("dock")}
{/snippet}

<UnsavedChangesGuard
  routeKey={`loan-edit-${loanId ?? "new"}`}
  shouldProtect={() => (tab === "return" ? returnDirty : dirty)}
  message="Vous avez des modifications non sauvegardées. Voulez-vous quitter sans enregistrer ?"
/>

{#if !isCreate && teamId}
  <MaterielTabs {teamId} />
{/if}

<div class="flex">
  {#if tab === "reservation" && (isCreate || policy?.canEditItems)}
    <!-- Facettes : sidebar desktop / drawer mobile -->
    <div class="shrink-0 print:hidden">
      <LeftPanel sticky={true}>
        <LoanMaterielFilters
          bind:filters={listFilters}
          {availableTypes}
          onReset={resetListFilters}
        />
      </LeftPanel>
    </div>
  {/if}

  <!-- Contenu principal -->
  <div class="min-w-0 flex-1" transition:fade>
    <PageContent>
      <!-- Geste retour conventionnel : parent canonique = liste des
         réservations ; le guard de navigation confirme si dirty. -->
      <PageBack
        label="Retour aux réservations"
        go={goBack}
        disabled={busy || returnSaving}
      />

      <!-- En-tête sobre : identité en L1, contexte en L2, gestes en L3. -->
      <PageHeader title={headerTitle} dateRange={loanDateRange}>
        {#snippet badge()}
          {#if phaseConfig}
            <span class="badge {phaseConfig.badgeClass} badge-lg">
              {phaseConfig.label}
            </span>
          {/if}
        {/snippet}

        {#snippet meta()}
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {#if loan?.responsibleName}
              <span class="flex items-center gap-1.5">
                <User class="size-4 opacity-60" aria-hidden="true" />
                Responsable :
                <span class="font-medium">{loan.responsibleName}</span>
              </span>
            {/if}
            {#if team || loan?.ownerName}
              <span class="flex items-center gap-1.5">
                <Users class="size-4 opacity-60" aria-hidden="true" />
                Équipe :
                <span class="font-medium">{team?.name ?? loan?.ownerName}</span>
              </span>
            {/if}
            {#if expectedReturnLabel}
              <span class="flex items-center gap-1.5">
                <CalendarClock class="size-4 opacity-60" aria-hidden="true" />
                {expectedReturnLabel}
              </span>
            {/if}
          </div>
        {/snippet}

        {#snippet actions()}
          {#if canNonOccurrence}
            <button
              class="btn btn-outline btn-error"
              onclick={() => returnForm?.requestNonOccurrence()}
              disabled={returnSaving}
            >
              <Ban class="size-4" aria-hidden="true" />
              Emprunt non effectué
            </button>
          {/if}
          {#if returnAction}
            <button
              class="btn {returnAction.primary
                ? 'btn-primary'
                : 'btn-outline btn-primary'}"
              onclick={returnAction.run}
            >
              {returnAction.label}
            </button>
          {/if}
        {/snippet}
      </PageHeader>

      {#if viewSwitch}
        <ActionList class="ms-auto mb-6 w-full lg:max-w-2/3">
          <ActionRow
            icon={viewSwitch.icon}
            title={viewSwitch.label}
            description={viewSwitch.description}
            onActivate={viewSwitch.run}
          />
        </ActionList>
      {/if}

      <!-- Contenu -->
      {#if tab === "return" && loan}
        <LoanReturnForm
          bind:this={returnForm}
          {loan}
          bind:valid={returnValid}
          bind:saving={returnSaving}
          bind:dirty={returnDirty}
          bind:isReadOnly={returnReadOnly}
          onNonOccurrence={handleNonOccurrence}
        />
      {:else if isCreate || loan}
        <LoanForm
          bind:this={form}
          bind:valid
          bind:busy
          bind:dirty
          bind:summary
          framed
          bind:listFilter={listFilters}
          stickyTopClass="top-12"
          ownerId={teamId}
          ownerName={team?.name ?? ""}
          {loanId}
          onSaved={handleSaved}
          onCancelled={handleCancelled}
          onCancel={goBack}
        />
      {:else if missing}
        <div class="alert alert-warning">
          <span>Réservation introuvable.</span>
          <button class="btn btn-sm" onclick={goBack}>Retour</button>
        </div>
      {:else}
        <div class="flex items-center justify-center py-12">
          <div class="text-center">
            <LoaderCircle
              class="text-primary mx-auto mb-4 h-10 w-10 animate-spin"
            />
            <p class="text-base-content/70">Chargement de la réservation...</p>
          </div>
        </div>
      {/if}
    </PageContent>
  </div>
</div>
