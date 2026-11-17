<script lang="ts">
  import type { Snippet } from "svelte";
  import ActiveFilterBadges from "./ActiveFilterBadges.svelte";
  import SearchInput from "./SearchInput.svelte";
  import SortMenu from "./SortMenu.svelte";
  import {
    SEARCH_PLACEHOLDER,
    type Context,
    type FacetOption,
    type SortDirection,
  } from "./fixtures";

  interface Props {
    context: Context;
    compact: boolean;
    search: string;
    onSearch: (value: string) => void;
    sortField: string;
    direction: SortDirection;
    sortOptions: FacetOption[];
    onSortField: (value: string) => void;
    onDirection: () => void;
    active: string[];
    onRemoveFilter: (id: string) => void;
    onResetFilters: () => void;
    contextAction: Snippet<[boolean]>;
  }

  let {
    context,
    compact,
    search,
    onSearch,
    sortField,
    direction,
    sortOptions,
    onSortField,
    onDirection,
    active,
    onRemoveFilter,
    onResetFilters,
    contextAction,
  }: Props = $props();

  const searchPlaceholder = $derived(SEARCH_PLACEHOLDER[context]);
</script>

<div class="my-4 space-y-2">
  <div class="flex flex-wrap items-center gap-2">
    <div class={compact ? "w-full min-w-0" : "min-w-0 flex-1"}>
      <SearchInput
        value={search}
        onInput={onSearch}
        placeholder={searchPlaceholder}
        ariaLabel={searchPlaceholder}
        {compact}
      />
    </div>

    <div class={compact ? "min-w-0 flex-1" : "shrink-0"}>
      <SortMenu
        {compact}
        {sortField}
        {direction}
        {sortOptions}
        {onSortField}
        {onDirection}
      />
    </div>

    {@render contextAction(compact)}
  </div>

  <ActiveFilterBadges
    {context}
    {active}
    onRemove={onRemoveFilter}
    onReset={onResetFilters}
  />
</div>
