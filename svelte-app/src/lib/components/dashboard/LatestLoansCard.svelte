<script lang="ts">
  import {
    AlertTriangle,
    ArrowRight,
    ClockArrowUp,
    ClockFading,
    Package,
    ScrollText,
  } from "@lucide/svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { p } from "$lib/router";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import SectionCard from "$lib/components/ui/SectionCard.svelte";
  import { todayInputDate } from "$lib/utils/date-helpers";
  import {
    formatLoanPeriod,
    getUserLoanHighlights,
    summarizeLoanItems,
    type TeamLoanHighlight,
  } from "$lib/utils/loan-summary.utils";

  interface Props {
    /** Équipes de l'utilisateur : périmètre des réservations affichées. */
    userTeamIds: string[];
  }

  let { userTeamIds }: Props = $props();

  // Les 7 prochaines échéances de toutes les équipes, retards d'abord.
  const LOAN_LIMIT = 7;

  const highlights = $derived.by(() =>
    getUserLoanHighlights(materielStore.loans, userTeamIds, {
      today: todayInputDate(),
      limit: LOAN_LIMIT,
    }),
  );

  const userHasLoans = $derived(
    materielStore.loans.some((loan) =>
      userTeamIds.includes(loan.ownerId ?? ""),
    ),
  );
  const showLoading = $derived(
    !userHasLoans && materielStore.syncFailed === null,
  );
  const showError = $derived(
    !userHasLoans && materielStore.syncFailed === true,
  );
</script>

{#snippet loanRow(item: TeamLoanHighlight)}
  {const loan = $derived(item.loan)}
  <a
    class="border-line bg-base-100 group hover:border-accent/60 flex items-start gap-3 rounded-lg border p-3 transition-colors max-md:shadow-sm"
    href={p(`/dashboard/loans/${loan.ownerId}/loan/${loan.id}`)}
  >
    <span class="bg-base-200 mt-0.5 rounded-full p-2">
      {#if item.state === "overdue"}
        <AlertTriangle class="text-warning size-4" />
      {:else if item.state === "current"}
        <ClockFading class="text-accent size-4" />
      {:else}
        <ClockArrowUp class="text-info size-4" />
      {/if}
    </span>

    <span class="min-w-0 flex-1">
      <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="truncate font-medium">
          {loan.responsibleName || "Responsable inconnu"}
        </span>
        {#if item.state === "overdue"}
          <span class="badge badge-sm badge-warning">Sans retour</span>
        {:else if loan.status === "asked"}
          <span class="badge badge-sm badge-warning">À confirmer</span>
        {:else if item.state === "current"}
          <span class="badge badge-sm badge-accent">En cours</span>
        {:else}
          <span class="badge badge-sm badge-info">À venir</span>
        {/if}
      </span>
      <span class="text-base-content/60 mt-0.5 block text-xs">
        {formatLoanPeriod(loan)}{loan.ownerName
          ? ` · ${loan.ownerName}`
          : ""}{loan.eventName ? ` · ${loan.eventName}` : ""}
      </span>
      <span class="text-base-content/70 mt-1 block text-xs">
        {summarizeLoanItems(loan.materielItems)}
      </span>
    </span>

    <ArrowRight
      class="text-base-content/30 group-hover:text-base-content/60 mt-1 size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
    />
  </a>
{/snippet}

<!-- La carte N1 est portée par DashboardActivityCard. -->
<SectionCard section="loans" title="Vos réservations" icon={ScrollText}>
  {#if showLoading}
    <div class="py-2 text-center">
      <span class="loading loading-sm loading-spinner text-primary"></span>
      <p class="text-base-content/60 mt-2 text-sm">
        Chargement des réservations...
      </p>
    </div>
  {:else if showError}
    <RetryNotice
      message="Impossible de charger vos réservations."
      retrying={materielStore.loading}
      onRetry={() => materielStore.retry()}
    />
  {:else if highlights.highlights.length === 0}
    <div class="py-6 text-center">
      <Package class="mx-auto mb-3 h-12 w-12 opacity-20" />
      <p class="text-base-content/60 text-sm">
        Aucune réservation à venir ni en retard
      </p>
    </div>
  {:else}
    <div class="space-y-2 max-md:space-y-3">
      {#each highlights.highlights as item (item.loan.id)}
        {@render loanRow(item)}
      {/each}
    </div>
  {/if}
</SectionCard>
