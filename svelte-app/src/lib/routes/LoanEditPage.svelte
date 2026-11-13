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
   * du début, fiche de retour ensuite. Un bouton de header bascule vers
   * l'autre vue ; les onglets internes ont disparu. Les actions vivent dans la
   * navbar, les facettes de la liste dans la sidebar (desktop) ou le drawer
   * (mobile), et seulement tant que les items sont éditables.
   */
  import { Check, Download, LoaderCircle, RotateCcw } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import { navigate, route } from "$lib/router";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import LoanForm from "$lib/components/teamMatos/loan/LoanForm.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import LoanReturnForm from "$lib/components/teamMatos/loan/LoanReturnForm.svelte";
  import LoanMaterielFilters from "$lib/components/teamMatos/loan/LoanMaterielFilters.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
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
  import {
    formatDateDayMonthShort,
    toInputDate,
  } from "$lib/utils/date-helpers";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";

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

  /** Bouton de header : bascule ou geste attendu selon la phase. */
  const headerAction = $derived.by(() => {
    if (isCreate || !loan || !policy) return null;

    if (tab === "return") {
      if (policy.canEditEndDate) {
        return {
          label: "Ajuster la date de retour",
          primary: false,
          run: () => (tab = "reservation"),
        };
      }
      if (policy.canAnnounceLateReturn) {
        return {
          label: toInputDate(loan.expectedReturnDate)
            ? "Ajuster la date annoncée"
            : "Annoncer un retour tardif",
          primary: true,
          run: () => returnForm?.focusAnnounce(),
        };
      }
      return {
        label: "Voir la réservation",
        primary: false,
        run: () => (tab = "reservation"),
      };
    }

    if (policy.canViewReturn) {
      return {
        label: "Fiche de retour",
        primary: false,
        run: () => (tab = "return"),
      };
    }
    return null;
  });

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
      title: isCreate ? "Nouvelle réservation" : "Réservation de matériel",
      actions: navActions,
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
    toastService.success("Emprunt non effectué : matériel libéré");
    goBack();
  }

  function handleExportLoan() {
    if (!loan) return;
    const markdown = materielStore.exportLoanToMarkdown(loan.id);
    if (!markdown) return;
    const slug = toSlug(
      loan.eventName || loan.responsibleName || "reservation",
    );
    shareOrDownload(
      markdown,
      `${slug || "reservation"}-reservation.md`,
      "Réservation exportée",
    );
  }
</script>

{#snippet navActions()}
  <div class="flex items-center gap-2">
    {#if tab === "return" && loan}
      <button
        class="btn btn-circle btn-primary btn-sm"
        onclick={() => returnForm?.exportSheet()}
        disabled={returnSaving}
        title="Exporter la fiche de retour en Markdown"
        aria-label="Exporter la fiche de retour en Markdown"
      >
        <Download class="h-4 w-4" />
      </button>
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
          <span class="hidden sm:inline">Valider le retour</span>
        </button>
      {/if}
    {:else}
      {#if !isCreate}
        <button
          class="btn btn-circle btn-primary btn-sm"
          onclick={handleExportLoan}
          title="Exporter la réservation en Markdown"
          aria-label="Exporter la réservation en Markdown"
        >
          <Download class="h-4 w-4" />
        </button>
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
          <span class="hidden sm:inline"
            >{isCreate ? "Créer la réservation" : "Enregistrer"}</span
          >
        </button>
      {/if}
    {/if}
  </div>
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

      <!-- En-tête sobre : les gestes vivent dans la navbar -->
      <div class="mb-4">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 class="text-xl font-bold sm:text-2xl">
            {isCreate ? "Nouvelle réservation" : "Réservation de matériel"}
          </h1>
          {#if phaseConfig}
            <span class="badge {phaseConfig.badgeClass} h-auto py-1">
              {phaseConfig.label}
            </span>
          {/if}
          {#if headerAction}
            <button
              class="btn btn-sm {headerAction.primary
                ? 'btn-primary'
                : 'btn-outline btn-primary'}"
              onclick={headerAction.run}
            >
              {headerAction.label}
            </button>
          {/if}
        </div>
        {#if tab !== "return"}
          <p class="text-sm opacity-70">
            {#if team}
              {team.name}
            {/if}
            {#if loan}
              · Réservation du {formatDateDayMonthShort(loan.startDate)} au
              {formatDateDayMonthShort(loan.endDate)}
            {/if}
          </p>
        {/if}
      </div>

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
