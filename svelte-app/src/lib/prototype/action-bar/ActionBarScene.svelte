<script lang="ts">
  import ListToolbar from "./ListToolbar.svelte";
  import MaterialAddMenu from "./MaterialAddMenu.svelte";
  import PreviewFrame from "./PreviewFrame.svelte";
  import RecipeScopeLinks from "./RecipeScopeLinks.svelte";
  import {
    DEFAULT_ACTIVE,
    MATERIEL_ITEMS,
    RECIPE_ITEMS,
    SORT_OPTIONS,
    type Context,
    type RecipeScope,
    type SortDirection,
  } from "./fixtures";

  interface Props {
    context: Context;
  }

  let { context }: Props = $props();

  const baseItems = $derived(
    context === "recipes" ? RECIPE_ITEMS : MATERIEL_ITEMS,
  );
  const sortOptions = $derived(SORT_OPTIONS[context]);

  let search = $state("");
  // Le parent monte la scène sous {#key context} : ces valeurs sont des
  // initialisations volontaires, pas des dérivations à suivre.
  // svelte-ignore state_referenced_locally
  let sortField = $state(context === "recipes" ? "title" : "type");
  let direction = $state<SortDirection>("asc");
  let scope = $state<RecipeScope>("all");
  // svelte-ignore state_referenced_locally
  let active = $state<string[]>([...DEFAULT_ACTIVE[context]]);
  let notice = $state("");

  const visibleItems = $derived.by(() => {
    const query = search.trim().toLowerCase();

    const scoped =
      context === "recipes"
        ? baseItems.filter((item) => {
            if (scope === "mine") return item.owner === "me";
            if (scope === "drafts") return item.draft;
            return true;
          })
        : baseItems;

    const filtered = scoped.filter((item) => {
      if (!active.every((id) => item.facets.includes(id))) return false;
      if (!query) return true;
      return `${item.title} ${item.subtitle} ${item.meta}`
        .toLowerCase()
        .includes(query);
    });

    return [...filtered].sort((a, b) => {
      const left = a.sortValues[sortField] ?? "";
      const right = b.sortValues[sortField] ?? "";
      const comparison =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right), "fr");
      return direction === "asc" ? comparison : -comparison;
    });
  });

  function setSearch(value: string) {
    search = value;
    notice = "";
  }

  function setSortField(value: string) {
    sortField = value;
    direction = value === "updated" || value === "created" ? "desc" : "asc";
    notice = "";
  }

  function toggleDirection() {
    direction = direction === "asc" ? "desc" : "asc";
    notice = "";
  }

  function setScope(value: RecipeScope) {
    scope = value;
    notice = "";
  }

  function removeFilter(id: string) {
    active = active.filter((facet) => facet !== id);
    notice = "";
  }

  function resetFilters() {
    active = [];
    search = "";
    scope = "all";
    notice = "";
  }

  function simulateAddOption(label: string) {
    notice = `Action simulée : ${label}.`;
  }
</script>

{#snippet contextAction(compact: boolean)}
  {#if context === "recipes"}
    <div class={compact ? "ms-auto w-full" : "ms-auto"}>
      <RecipeScopeLinks {scope} {compact} onScope={setScope} />
    </div>
  {:else}
    <div class="ms-auto">
      <MaterialAddMenu {compact} onAddOption={simulateAddOption} />
    </div>
  {/if}
{/snippet}

{#snippet bar(compact: boolean)}
  <ListToolbar
    {context}
    {compact}
    {search}
    onSearch={setSearch}
    {sortField}
    {direction}
    {sortOptions}
    onSortField={setSortField}
    onDirection={toggleDirection}
    {active}
    onRemoveFilter={removeFilter}
    onResetFilters={resetFilters}
    {contextAction}
  />
{/snippet}

<div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start">
  <div class="hidden min-w-0 lg:block">
    <PreviewFrame
      compact={false}
      items={visibleItems}
      {notice}
      onReset={resetFilters}
      {bar}
    />
  </div>

  <div class="mx-auto w-full max-w-[390px]">
    <PreviewFrame
      compact={true}
      items={visibleItems}
      {notice}
      onReset={resetFilters}
      {bar}
    />
  </div>
</div>

<div class="text-base-content/50 mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs">
  <span>tri : {sortField} · {direction}</span>
  <span>portée : {context === "recipes" ? scope : "—"}</span>
  <span>filtres : {active.length > 0 ? active.join(", ") : "aucun"}</span>
  <span>résultats : {visibleItems.length}</span>
</div>
