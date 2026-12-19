<script lang="ts">
  import {
    Package,
    MapPin,
    AlertCircle,
    FunnelX,
    Calendar,
    Funnel,
  } from "@lucide/svelte";
  import Fieldset from "$lib/components/ui/Fieldset.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import type { MaterielDisplayState } from "$lib/types/materiel.types";
  import { getMaterielDisplayStateShortLabel } from "$lib/utils/materiel.utils";

  export interface MaterielFiltersType {
    types: string[]; // Sélection multiple
    locations: string[]; // Sélection multiple
    statuses: MaterielDisplayState[]; // Sélection multiple (états dérivés)
  }

  interface Props {
    filters: MaterielFiltersType; // Bindable
    disabled?: boolean;
    availableTypes: string[];
    availableLocations: string[];
    availableDisplayStates: MaterielDisplayState[];
    onReset: () => void;
  }

  let {
    filters = $bindable(),
    disabled = false,
    availableTypes,
    availableLocations,
    availableDisplayStates,
    onReset,
  }: Props = $props();

  // Gestion des checkboxes multiples
  function toggleArrayItem(array: string[], item: string) {
    const index = array.indexOf(item);
    if (index === -1) {
      array.push(item);
    } else {
      array.splice(index, 1);
    }
    // Trigger reactivity
    filters = { ...filters };
  }

  // Labels pour les types
  function getTypeLabel(type): string {
    const labels = {
      electronic: "Électronique",
      manual: "Manuel",
      other: "Autre",
      tools: "Outils",
      dish: "Vaisselle",
      cooking: "Cuisine",
      gaz: "Gaz",
      hygiene: "Hygiène",
    };
    return labels[type] || type;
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

  <!-- Lieux -->
  <Fieldset
    bgClass="bg-base-100"
    legend="Lieu"
    section="location"
    iconComponent={MapPin}
  >
    <div class="flex flex-wrap gap-3">
      {#each availableLocations as location (location)}
        <CheckboxBadge
          checked={filters.locations.includes(location)}
          label={location}
          value={location}
          onchange={() => toggleArrayItem(filters.locations, location)}
          {disabled}
          color="secondary"
          size="md"
        />
      {/each}
    </div>
  </Fieldset>

  <!-- États dérivés -->
  <Fieldset
    bgClass="bg-base-100"
    legend="État"
    section="state"
    iconComponent={AlertCircle}
  >
    <div class="flex flex-wrap gap-3">
      {#each availableDisplayStates as status (status)}
        <CheckboxBadge
          checked={filters.statuses.includes(status)}
          label={getMaterielDisplayStateShortLabel(status)}
          value={status}
          onchange={() => toggleArrayItem(filters.statuses, status)}
          {disabled}
          color="secondary"
          size="md"
        />
      {/each}
    </div>
  </Fieldset>
</div>
