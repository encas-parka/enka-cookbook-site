<script lang="ts">
  import {
    AlertTriangle,
    ArrowRight,
    ClockArrowUp,
    ClockFading,
    NotebookPen,
    Package,
    ScrollText,
  } from "@lucide/svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { p } from "$lib/router";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import {
    formatDateDayMonthShort,
    todayInputDate,
  } from "$lib/utils/date-helpers";
  import {
    getTeamLoanHighlights,
    summarizeLoanItems,
    type TeamLoanHighlight,
  } from "$lib/utils/loan-summary.utils";
  import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";

  interface Props {
    teamId: string;
    /** Nombre de réservations en cours / à venir affichées. */
    activeLimit?: number;
    /** Nombre de retours en retard affichés. */
    overdueLimit?: number;
  }

  let { teamId, activeLimit = 3, overdueLimit = 2 }: Props = $props();

  const highlights = $derived.by(() =>
    getTeamLoanHighlights(materielStore.loans, teamId, {
      today: todayInputDate(),
      activeLimit,
      overdueLimit,
    }),
  );

  const teamHasLoans = $derived(
    materielStore.loans.some((loan) => loan.ownerId === teamId),
  );
  const showLoading = $derived(
    !teamHasLoans && materielStore.syncFailed === null,
  );
  const showError = $derived(
    !teamHasLoans && materielStore.syncFailed === true,
  );

  const activeLabel = $derived.by(() => {
    const current = highlights.active.some((item) => item.state === "current");
    const upcoming = highlights.active.some(
      (item) => item.state === "upcoming",
    );
    if (current && upcoming) return "En cours et à venir";
    return current ? "En cours" : "À venir";
  });

  function formatPeriod(loan: EnrichedMaterielLoan): string {
    const start = formatDateDayMonthShort(loan.startDate);
    const end = formatDateDayMonthShort(loan.endDate);
    if (!start && !end) return "Dates non renseignées";
    if (!start) return end;
    if (!end || start === end) return start;
    return `${start} – ${end}`;
  }

  function overflowLabel(
    hidden: number,
    singular: string,
    plural: string,
  ): string {
    return `Voir ${hidden} autre${hidden > 1 ? "s" : ""} ${hidden > 1 ? plural : singular}`;
  }
</script>

{#snippet loanRow(item: TeamLoanHighlight)}
  {@const loan = item.loan}
  <a
    class="border-line bg-base-100 group hover:border-accent/60 flex items-start gap-3 rounded-lg border p-3 transition-colors max-md:shadow-sm"
    href={p(`/dashboard/loans/${teamId}/loan/${loan.id}`)}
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
        {formatPeriod(loan)}{loan.eventName ? ` · ${loan.eventName}` : ""}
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

<div
  class="bg-base-200 rounded-box border-line mb-auto flex w-full flex-col gap-3 p-4 max-md:rounded-none max-md:border-t max-md:bg-transparent max-md:p-0 max-md:pt-4 md:border"
  data-section="materiel"
>
  <h3 class="card-title items-center">
    <Package class="text-primary size-5" />
    Matériel
  </h3>

  <div class="flex w-full flex-wrap justify-around gap-2">
    <a
      class="btn btn-outline btn-primary flex-1"
      href={p(`/dashboard/materiel/${teamId}`)}
    >
      <NotebookPen class="size-4 shrink-0" />
      Inventaire
    </a>
    <a
      class="btn btn-outline btn-primary flex-1"
      href={p(`/dashboard/loans/${teamId}`)}
    >
      <ScrollText class="size-4 shrink-0" />
      Réservations
    </a>
  </div>

  {#if showLoading}
    <div class="py-2 text-center">
      <span class="loading loading-sm loading-spinner text-primary"></span>
      <p class="text-base-content/60 mt-2 text-sm">
        Chargement des réservations...
      </p>
    </div>
  {:else if showError}
    <RetryNotice
      message="Impossible de charger les réservations."
      retrying={materielStore.loading}
      onRetry={() => materielStore.retry()}
    />
  {:else}
    {#if highlights.activeCount > 0}
      <div class="space-y-2">
        <div
          class="text-base-content/70 text-sm font-semibold tracking-wide uppercase"
        >
          {activeLabel}
        </div>
        {#each highlights.active as item (item.loan.id)}
          {@render loanRow(item)}
        {/each}
        {#if highlights.activeCount > highlights.active.length}
          <a
            class="link link-primary text-xs"
            href={p(`/dashboard/loans/${teamId}`)}
          >
            {overflowLabel(
              highlights.activeCount - highlights.active.length,
              "réservation",
              "réservations",
            )}
          </a>
        {/if}
      </div>
    {/if}

    {#if highlights.overdueCount > 0}
      <div class="space-y-2">
        <div class="text-warning text-sm font-semibold tracking-wide uppercase">
          Sans retour déclaré ({highlights.overdueCount})
        </div>
        {#each highlights.overdue as item (item.loan.id)}
          {@render loanRow(item)}
        {/each}
        {#if highlights.overdueCount > highlights.overdue.length}
          <a
            class="link link-warning text-xs"
            href={p(`/dashboard/loans/${teamId}`)}
          >
            {overflowLabel(
              highlights.overdueCount - highlights.overdue.length,
              "retard",
              "retards",
            )}
          </a>
        {/if}
      </div>
    {/if}

    {#if highlights.activeCount === 0 && highlights.overdueCount === 0}
      <p class="text-base-content/60 py-2 text-sm">
        Aucune réservation à venir.
      </p>
    {/if}
  {/if}
</div>
