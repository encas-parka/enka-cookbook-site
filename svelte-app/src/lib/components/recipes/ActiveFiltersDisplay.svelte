<script lang="ts">
  import { getTypeLabel } from "$lib/utils/recipeUtils";

  /**
   * Compteur de résultats — seul élément de l'ancien `ActiveFiltersDisplay`
   * resté hors de la barre d'actions. Les filtres actifs supprimables vivent
   * désormais dans `ListActionBar` via `ActiveFilterChips`.
   */
  interface Filters {
    categories: string[];
    regimes: string[];
    temperature: string;
    cuisson: string;
    saison: string;
    testedStatus: "all" | "tested" | "untested";
    ingredients: string[];
    typeR: string;
    scope: "all" | "mine" | "drafts";
  }

  interface Props {
    searchQuery: string;
    filters: Filters;
    resultCount: number;
  }

  let { searchQuery, filters, resultCount }: Props = $props();

  const hasActiveFilters = $derived(
    filters.categories.length > 0 ||
      filters.regimes.length > 0 ||
      filters.ingredients.length > 0 ||
      filters.temperature !== "" ||
      filters.cuisson !== "" ||
      filters.saison !== "" ||
      filters.testedStatus !== "all" ||
      filters.typeR !== "",
  );

  const typeRLabel = $derived(
    filters.typeR ? getTypeLabel(filters.typeR).toLocaleLowerCase("fr") : "",
  );
</script>

<div class="mb-6">
  {#if hasActiveFilters}
    <p class="text-base-content/70">
      {#if resultCount > 1}
        {#if typeRLabel}
          <span class="font-semibold">{resultCount} {typeRLabel}s</span> correspondent
          aux critères
        {:else}
          <span class="font-semibold">{resultCount} recettes</span> correspondent
          aux critères
        {/if}
      {:else if resultCount === 1}
        {#if typeRLabel}
          <span class="font-semibold">1 {typeRLabel}</span> correspond aux critères
        {:else}
          <span class="font-semibold">1 recette</span> correspond aux critères
        {/if}
      {:else if typeRLabel}
        <span class="text-warning">Aucun {typeRLabel}</span> ne correspond aux critères...
      {:else}
        <span class="text-warning">Aucune recette</span> ne correspond aux critères...
      {/if}
    </p>
  {:else}
    <p class="text-base-content/70 text-base">
      {#if typeRLabel}
        {resultCount} {typeRLabel}s
      {:else}
        {resultCount} recettes
      {/if}
    </p>
  {/if}

  {#if searchQuery.length >= 2}
    <p class="text-base-content/60 mt-1 text-sm italic">
      contient (dans son titre/auteur·ice...) : <span class="font-bold"
        >{searchQuery}</span
      >
    </p>
  {/if}
</div>
