<script lang="ts">
  /**
   * Liste des réservations : leftbar de filtres (phase, responsable, retours
   * avec pertes/casses), tri par urgence, actions contextuelles par phase et
   * création depuis la navbar.
   */
  import { fade } from "svelte/transition";
  import { Plus, Users } from "@lucide/svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import LoanCard from "$lib/components/teamMatos/LoanCard.svelte";
  import LoanFilters from "$lib/components/teamMatos/loan/LoanFilters.svelte";
  import MaterielTabs from "$lib/components/teamMatos/MaterielTabs.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { route, navigate, navigateTo } from "$lib/router";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import {
    countLoansByPhase,
    filterLoans,
    isLoanInScope,
    resetLoanFilters,
    sortLoansByUrgency,
    type LoanFilters as LoanFiltersState,
  } from "$lib/utils/loan-list.utils";
  import { getLoanEditPolicy, getLoanPhase } from "$lib/utils/loan-lifecycle";

  let activeTeamId = $state<string | null>(null);
  let isRedirecting = $state(false);
  let filters = $state<LoanFiltersState>(resetLoanFilters());
  let pendingAcceptId = $state<string | null>(null);
  let pendingCancelId = $state<string | null>(null);
  let pendingDeleteId = $state<string | null>(null);

  function openCreateLoanPage() {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/new`);
  }

  function openLoanDossier(loanId: string) {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/loan/${loanId}`);
  }

  function openReservationView(loanId: string) {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/loan/${loanId}`, {
      search: { tab: "reservation" },
    });
  }

  function openReturnForm(loanId: string) {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/loan/${loanId}`, {
      search: { tab: "return" },
    });
  }

  function openAdjustReturn(loanId: string) {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/loan/${loanId}`, {
      search: { tab: "reservation" },
    });
  }

  function openAnnounceLate(loanId: string) {
    if (!activeTeamId) return;
    navigateTo(`/dashboard/loans/${activeTeamId}/loan/${loanId}`, {
      search: { tab: "return", announce: "1" },
    });
  }

  async function confirmAcceptLoan() {
    if (!pendingAcceptId) return;
    if (!allowWrite()) return;
    const loanId = pendingAcceptId;
    pendingAcceptId = null;
    try {
      await materielStore.acceptLoan(loanId);
      toastService.success("Réservation confirmée");
    } catch (error) {
      reportActionError(error, { context: "LoansPage.accept" });
    }
  }

  async function confirmCancelLoan() {
    if (!pendingCancelId) return;
    if (!allowWrite()) return;
    const loanId = pendingCancelId;
    const pendingLoan = materielStore.getLoanById(loanId);
    const phase = pendingLoan ? getLoanPhase(pendingLoan) : null;
    const isNonOccurrence = pendingLoan
      ? getLoanEditPolicy(pendingLoan).canNonOccurrence
      : false;
    pendingCancelId = null;
    try {
      await materielStore.cancelLoan(loanId);
      toastService.success(
        isNonOccurrence
          ? "Emprunt non effectué : matériel libéré"
          : phase === "asked"
            ? "Réservation retirée"
            : "Réservation annulée",
      );
    } catch (error) {
      reportActionError(error, { context: "LoansPage.cancel" });
    }
  }

  async function confirmDeleteLoan() {
    if (!pendingDeleteId) return;
    if (!allowWrite()) return;
    const loanId = pendingDeleteId;
    pendingDeleteId = null;
    try {
      await materielStore.deleteLoan(loanId);
      toastService.success("Réservation supprimée");
    } catch (error) {
      reportActionError(error, { context: "LoansPage.delete" });
    }
  }

  function resetFilters() {
    filters = resetLoanFilters();
  }

  const userTeams = $derived(teamsStore.myTeams);
  const activeTeam = $derived(
    activeTeamId ? userTeams.find((t) => t.id === activeTeamId) : null,
  );

  const teamLoans = $derived(
    activeTeamId
      ? materielStore.loans.filter((loan) => loan.ownerId === activeTeamId)
      : [],
  );

  /** Périmètre responsable / pertes, avant la sélection de phase. */
  const scopedLoans = $derived(
    teamLoans.filter((loan) =>
      isLoanInScope(loan, filters, globalState.userId),
    ),
  );

  const counts = $derived(countLoansByPhase(scopedLoans));
  const visibleLoans = $derived(
    sortLoansByUrgency(filterLoans(teamLoans, filters, globalState.userId)),
  );
  const filteredEmpty = $derived(
    teamLoans.length > 0 && visibleLoans.length === 0,
  );

  const pendingAcceptLoan = $derived(
    pendingAcceptId ? materielStore.getLoanById(pendingAcceptId) : undefined,
  );
  const pendingCancelLoan = $derived(
    pendingCancelId ? materielStore.getLoanById(pendingCancelId) : undefined,
  );
  const pendingCancelPhase = $derived(
    pendingCancelLoan ? getLoanPhase(pendingCancelLoan) : null,
  );
  const pendingCancelIsNonOccurrence = $derived(
    pendingCancelLoan
      ? getLoanEditPolicy(pendingCancelLoan).canNonOccurrence
      : false,
  );
  const pendingDeleteLoan = $derived(
    pendingDeleteId ? materielStore.getLoanById(pendingDeleteId) : undefined,
  );

  $effect(() => {
    const teamIdFromParams = route.params.teamId;

    if (teamIdFromParams && teamIdFromParams !== activeTeamId) {
      const team = userTeams.find((t) => t.id === teamIdFromParams);
      if (team) activeTeamId = teamIdFromParams;
    } else if (
      !teamIdFromParams &&
      !activeTeamId &&
      !isRedirecting &&
      userTeams.length > 0
    ) {
      isRedirecting = true;
      navigate(`/dashboard/loans/${userTeams[0].id}`);
    }
  });

  $effect(() => {
    const team = activeTeamId
      ? userTeams.find((t) => t.id === activeTeamId)
      : null;
    navBarStore.setConfig({
      title: team?.name || "Réservations",
      actions: navActions,
    });
  });
</script>

{#snippet navActions()}
  <button
    class="btn btn-primary btn-sm gap-2"
    onclick={openCreateLoanPage}
    disabled={!activeTeamId}
    title="Nouvelle réservation"
  >
    <Plus class="h-4 w-4" />
    <span class="hidden sm:inline">Nouvelle réservation</span>
  </button>
{/snippet}

{#if activeTeamId}
  <MaterielTabs teamId={activeTeamId} />
{/if}

<div class="overflow-x-clip" transition:fade>
  <div class="flex">
    <!-- Filtres : sidebar desktop / drawer mobile -->
    <div class="shrink-0 print:hidden">
      <LeftPanel sticky={true}>
        <LoanFilters bind:filters {counts} onReset={resetFilters} />
      </LeftPanel>
    </div>

    <!-- Contenu principal -->
    <div class="min-w-0 flex-1">
      <PageContent>
        {#if !globalState.isAuthenticated}
          <div class="alert alert-warning">
            <span>Vous devez être connecté pour voir les réservations.</span>
          </div>
        {:else if !activeTeamId}
          <div class="alert alert-info">
            <span>Sélectionnez une équipe pour voir ses réservations.</span>
          </div>
        {:else if teamLoans.length === 0 && materielStore.syncFailed === null}
          <div class="flex justify-center py-12">
            <div class="text-center">
              <div
                class="loading loading-lg loading-spinner text-primary"
              ></div>
              <p class="text-base-content/60 mt-4 text-sm">
                Chargement des réservations...
              </p>
            </div>
          </div>
        {:else if teamLoans.length === 0 && materielStore.syncFailed === true}
          <RetryNotice
            message="Impossible de charger les réservations."
            retrying={materielStore.loading}
            onRetry={() => materielStore.retry()}
          />
        {:else if teamLoans.length === 0}
          <div
            class="rounded-box border-base-200 bg-base-200 border-2 border-dashed py-20 text-center"
          >
            <Users class="mx-auto mb-4 h-12 w-12 text-center opacity-50" />
            <h3 class="mb-2 text-lg font-bold">Aucune réservation</h3>
            <p class="text-base-content/60 mb-6">
              Cette équipe n'a pas encore de réservation.
            </p>
            <button class="btn btn-primary btn-sm" onclick={openCreateLoanPage}>
              <Plus class="h-4 w-4" />
              Nouvelle réservation
            </button>
          </div>
        {:else if filteredEmpty}
          <div class="py-16 text-center">
            <Users class="mx-auto mb-4 h-12 w-12 opacity-40" />
            <p class="text-base-content/70 mb-4">
              Aucune réservation pour ces filtres.
            </p>
            <button class="btn btn-primary btn-sm" onclick={resetFilters}>
              Réinitialiser les filtres
            </button>
          </div>
        {:else}
          <div class="space-y-4">
            {#each visibleLoans as loan (loan.id)}
              <LoanCard
                {loan}
                onReturn={openReturnForm}
                onAdjustReturn={openAdjustReturn}
                onAnnounceLate={openAnnounceLate}
                onAccept={(loanId) => (pendingAcceptId = loanId)}
                onCancel={(loanId) => (pendingCancelId = loanId)}
                onDelete={(loanId) => (pendingDeleteId = loanId)}
                onEdit={openLoanDossier}
                onViewReservation={openReservationView}
              />
            {/each}
          </div>
        {/if}
      </PageContent>
    </div>
  </div>
</div>

{#if pendingAcceptLoan}
  <ConfirmModal
    isOpen={!!pendingAcceptLoan}
    title="Confirmer la réservation"
    message="Cette demande en attente va être confirmée : la réservation devient ferme sur la période indiquée."
    variant="info"
    confirmLabel="Confirmer"
    onConfirm={confirmAcceptLoan}
    onCancel={() => (pendingAcceptId = null)}
  />
{/if}

{#if pendingCancelLoan}
  <ConfirmModal
    isOpen={!!pendingCancelLoan}
    title={pendingCancelIsNonOccurrence
      ? "Emprunt non effectué"
      : pendingCancelPhase === "asked"
        ? "Retirer la réservation"
        : "Annuler la réservation"}
    message={pendingCancelIsNonOccurrence
      ? "Aucun matériel n'a été retiré ? Le prêt sera clôturé et le matériel libéré. Cette action est irréversible."
      : pendingCancelPhase === "in_progress"
        ? "Aucun matériel n'a été retiré aujourd'hui : confirmez-vous l'annulation ? Elle est irréversible."
        : pendingCancelPhase === "asked"
          ? "Cette demande en attente sera annulée. Cette action est irréversible."
          : "Êtes-vous sûr de vouloir annuler cette réservation ? Cette action est irréversible."}
    variant="danger"
    confirmLabel={pendingCancelIsNonOccurrence
      ? "Clôturer l'emprunt"
      : pendingCancelPhase === "asked"
        ? "Retirer"
        : "Confirmer l'annulation"}
    onConfirm={confirmCancelLoan}
    onCancel={() => (pendingCancelId = null)}
  />
{/if}

{#if pendingDeleteLoan}
  <ConfirmModal
    isOpen={!!pendingDeleteLoan}
    title="Supprimer la réservation"
    message="Cette réservation annulée sera supprimée définitivement. Cette action est irréversible."
    variant="danger"
    confirmLabel="Supprimer"
    onConfirm={confirmDeleteLoan}
    onCancel={() => (pendingDeleteId = null)}
  />
{/if}
