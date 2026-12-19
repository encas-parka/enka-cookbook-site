<script lang="ts">
  import {
    Funnel,
    FunnelX,
    Package,
    MapPin,
    User,
    Users,
    CircleDot,
  } from "@lucide/svelte";
  import Fieldset from "$lib/components/ui/Fieldset.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import {
    getEventMaterielStatusConfig,
    getMaterielTypeConfig,
  } from "$lib/utils/materiel.utils";

  export interface EventMaterielFiltersState {
    types: string[];
    statuses: string[];
    who: string[];
    where: string[];
    teams: string[];
    search: string;
  }

  interface Props {
    filters: EventMaterielFiltersState;
    availableTypes: string[];
    availableWho: string[];
    availableWhere: string[];
    availableStatuses: string[];
    availableTeams: string[];
    onReset: () => void;
    disabled?: boolean;
  }

  let {
    filters = $bindable(),
    availableTypes,
    availableWho,
    availableWhere,
    availableStatuses,
    availableTeams,
    onReset,
    disabled = false,
  }: Props = $props();

  function toggleArrayItem(array: string[], item: string) {
    const index = array.indexOf(item);
    if (index === -1) {
      array.push(item);
    } else {
      array.splice(index, 1);
    }
    filters = { ...filters };
  }

  function getTypeLabel(type: string): string {
    return getMaterielTypeConfig(type).label;
  }

  function getStatusLabel(status: string): string {
    return getEventMaterielStatusConfig(status).label;
  }
</script>

<div class={["space-y-4", { "opacity-30": disabled }]}>
  <div class="mb-4 flex items-center justify-between">
    <h4 class="text-lg font-bold">
      <Funnel class="inline size-4 align-baseline" /> Filtres
    </h4>
    <button
      class="btn btn-sm btn-warning"
      onclick={onReset}
      {disabled}
      data-action="clear-filters"
    >
      <FunnelX class="h-4 w-4" />
      Effacer
    </button>
  </div>

  <!-- La recherche a quitté le panneau pour la barre d'actions ; l'état
       `filters.search` reste porté par la page et lui est réinjecté. -->

  <!-- Types -->
  <Fieldset
    bgClass="bg-base-100"
    legend="Type"
    section="type"
    iconComponent={Package}
  >
    <div class="flex flex-wrap gap-3">
      {#each availableTypes as type (type)}
        <CheckboxBadge
          checked={filters.types.includes(type)}
          label={getTypeLabel(type)}
          value={type}
          onchange={() => toggleArrayItem(filters.types, type)}
          {disabled}
          color="secondary"
          size="md"
        />
      {/each}
    </div>
  </Fieldset>

  <!-- Statuts -->
  <Fieldset
    bgClass="bg-base-100"
    legend="Statut"
    section="status"
    iconComponent={CircleDot}
  >
    <div class="flex flex-wrap gap-3">
      {#each availableStatuses as status (status)}
        <CheckboxBadge
          checked={filters.statuses.includes(status)}
          label={getStatusLabel(status)}
          value={status}
          onchange={() => toggleArrayItem(filters.statuses, status)}
          {disabled}
          color="secondary"
          size="md"
        />
      {/each}
    </div>
  </Fieldset>

  <!-- Who (Personne) -->
  {#if availableWho.length > 0}
    <Fieldset
      bgClass="bg-base-100"
      legend="Qui ?"
      section="who"
      iconComponent={User}
    >
      <div class="flex flex-wrap gap-3">
        <!-- Option "Personne" (sans who) -->
        <CheckboxBadge
          checked={filters.who.includes("__none__")}
          label="Personne"
          value="__none__"
          onchange={() => toggleArrayItem(filters.who, "__none__")}
          {disabled}
          color="warning"
          size="md"
        />
        {#each availableWho as who (who)}
          <CheckboxBadge
            checked={filters.who.includes(who)}
            label={who}
            value={who}
            onchange={() => toggleArrayItem(filters.who, who)}
            {disabled}
            color="secondary"
            size="md"
          />
        {/each}
      </div>
    </Fieldset>
  {/if}

  <!-- Where (Lieu) -->
  {#if availableWhere.length > 0}
    <Fieldset
      bgClass="bg-base-100"
      legend="Où ?"
      section="where"
      iconComponent={MapPin}
    >
      <div class="flex flex-wrap gap-3">
        <!-- Option "À trouver" (sans where) -->
        <CheckboxBadge
          checked={filters.where.includes("__none__")}
          label="À trouver"
          value="__none__"
          onchange={() => toggleArrayItem(filters.where, "__none__")}
          {disabled}
          color="warning"
          size="md"
        />
        {#each availableWhere as where (where)}
          <CheckboxBadge
            checked={filters.where.includes(where)}
            label={where}
            value={where}
            onchange={() => toggleArrayItem(filters.where, where)}
            {disabled}
            color="secondary"
            size="md"
          />
        {/each}
      </div>
    </Fieldset>
  {/if}

  <!-- Équipe (origine des apports) -->
  {#if availableTeams.length > 0}
    <Fieldset
      bgClass="bg-base-100"
      legend="Équipe"
      section="team"
      iconComponent={Users}
    >
      <div class="flex flex-wrap gap-3">
        {#each availableTeams as team (team)}
          <CheckboxBadge
            checked={filters.teams.includes(team)}
            label={team}
            value={team}
            onchange={() => toggleArrayItem(filters.teams, team)}
            {disabled}
            color="secondary"
            size="md"
          />
        {/each}
      </div>
    </Fieldset>
  {/if}
</div>
