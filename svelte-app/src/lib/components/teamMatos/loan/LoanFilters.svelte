<script lang="ts">
  /**
   * Leftbar de filtres de la liste des réservations : statut (facettes
   * multi-sélection, vide = toutes), responsable et retours avec
   * pertes/casses. Même mécanique que les facettes de l'inventaire
   * (`LeftPanel` sticky, drawer mobile).
   */
  import {
    AlertTriangle,
    CalendarClock,
    Funnel,
    FunnelX,
    User,
  } from "@lucide/svelte";
  import Fieldset from "$lib/components/ui/Fieldset.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import FilterChips from "$lib/components/ui/FilterChips.svelte";
  import {
    LOAN_PHASE_ORDER,
    toggleLoanPhase,
    type LoanFilters,
  } from "$lib/utils/loan-list.utils";
  import { getLoanPhaseLabel } from "$lib/utils/materiel.utils";
  import type { LoanPhase } from "$lib/utils/loan-lifecycle";

  interface Props {
    filters: LoanFilters;
    /** Compteurs par phase sur le périmètre responsable/pertes. */
    counts: Record<LoanPhase, number>;
    onReset: () => void;
    disabled?: boolean;
  }

  let {
    filters = $bindable(),
    counts,
    onReset,
    disabled = false,
  }: Props = $props();

  const phaseItems = $derived(
    LOAN_PHASE_ORDER.map((phase) => ({
      id: phase,
      label: getLoanPhaseLabel(phase),
      count: counts[phase],
    })),
  );
</script>

<div class={["space-y-4", { "opacity-30": disabled }]}>
  <div class="mb-4 flex items-center justify-between">
    <h4 class="text-lg font-bold">
      <Funnel class="inline size-4 align-baseline" /> Filtres
    </h4>
    <button class="btn btn-sm btn-warning" onclick={onReset} {disabled}>
      <FunnelX size={16} />
      Réinitialiser
    </button>
  </div>

  <Fieldset bgClass="bg-base-100" legend="Statut" iconComponent={CalendarClock}>
    <FilterChips
      ariaLabel="Filtrer par statut"
      items={phaseItems}
      selected={filters.phases}
      onToggle={(phase) => (filters = toggleLoanPhase(filters, phase))}
      allLabel="Tous"
      allActive={filters.phases.length === 0}
      onAll={() => (filters = { ...filters, phases: [] })}
      {disabled}
    />
  </Fieldset>

  <Fieldset bgClass="bg-base-100" legend="Responsable" iconComponent={User}>
    <CheckboxBadge
      checked={filters.mineOnly}
      label="Mes réservations"
      onchange={() => (filters = { ...filters, mineOnly: !filters.mineOnly })}
      {disabled}
      color="secondary"
      size="md"
    />
  </Fieldset>

  <Fieldset bgClass="bg-base-100" legend="Retour" iconComponent={AlertTriangle}>
    <CheckboxBadge
      checked={filters.withIssuesOnly}
      label="Avec pertes/casses"
      onchange={() =>
        (filters = { ...filters, withIssuesOnly: !filters.withIssuesOnly })}
      {disabled}
      color="secondary"
      size="md"
    />
  </Fieldset>
</div>
