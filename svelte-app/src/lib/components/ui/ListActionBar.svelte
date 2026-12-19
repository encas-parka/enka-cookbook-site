<script lang="ts">
  import type { Snippet } from "svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import ActiveFilterChips, {
    type ActiveFilter,
  } from "./ActiveFilterChips.svelte";
  import ListSearchInput from "./ListSearchInput.svelte";
  import SortMenu, {
    type SortDirection,
    type SortOption,
  } from "./SortMenu.svelte";

  interface Props {
    search: string;
    onSearch: (value: string) => void;
    searchPlaceholder: string;
    /** Nom accessible de la recherche ; par défaut son placeholder. */
    searchAriaLabel?: string;
    sortField: string;
    direction: SortDirection;
    sortOptions: SortOption[];
    onSortField: (field: string) => void;
    onDirection: () => void;
    /** Ligne de filtres personnalisée ; remplace la ligne de chips par défaut. */
    filterRow?: Snippet;
    /** Grammaire chips : le trio est requis pour rendre la ligne par défaut. */
    activeFilters?: ActiveFilter[];
    onRemoveFilter?: (id: string) => void;
    onResetFilters?: () => void;
    /** Action contextuelle de droite ; le booléen vaut `globalState.isMobile`. */
    contextAction: Snippet<[boolean]>;
  }

  let {
    search,
    onSearch,
    searchPlaceholder,
    searchAriaLabel,
    sortField,
    direction,
    sortOptions,
    onSortField,
    onDirection,
    filterRow,
    activeFilters,
    onRemoveFilter,
    onResetFilters,
    contextAction,
  }: Props = $props();

  const compact = $derived(globalState.isMobile);
</script>

<div class="my-4 space-y-4">
  <div class="flex flex-wrap items-center gap-4">
    <div class={compact ? "w-full min-w-0" : "min-w-0 flex-1"}>
      <ListSearchInput
        value={search}
        onInput={onSearch}
        placeholder={searchPlaceholder}
        ariaLabel={searchAriaLabel ?? searchPlaceholder}
      />
    </div>

    <div class={compact ? "min-w-0 flex-1" : "shrink-0"}>
      <SortMenu
        {sortField}
        {direction}
        options={sortOptions}
        {onSortField}
        {onDirection}
      />
    </div>

    {@render contextAction(compact)}
  </div>

  {#if filterRow}
    {@render filterRow()}
  {:else if activeFilters && onRemoveFilter && onResetFilters}
    <!-- Sous lg, l'indicateur flottant mobile porte l'état ; la rangée reste au
desktop. -->
    <div class="max-lg:hidden">
      <ActiveFilterChips
        active={activeFilters}
        onRemove={onRemoveFilter}
        onReset={onResetFilters}
      />
    </div>
  {/if}
</div>
