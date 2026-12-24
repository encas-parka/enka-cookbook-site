<script lang="ts" generics="T">
  import { Search } from "@lucide/svelte";
  import { keyboardNavigation } from "$lib/attachments/keyboardNavigation.svelte";
  import fuzzysort from "fuzzysort";

  interface Props<T> {
    value?: string;
    placeholder?: string;
    items: T[];
    itemToString?: (item: T) => string;
    onSelect?: (item: T) => void;
    disabled?: boolean;
    autoFocus?: boolean;
    loading?: boolean;
    minQueryLength?: number;
    maxResults?: number;
    id?: string;
    showAllOnFocus?: boolean;
    inputSize?: string;
    ariaLabel?: string;
    /** Vide le champ après sélection (sélecteur de recherche) ; faux pour un champ texte libre. */
    clearOnSelect?: boolean;
  }

  let {
    value = $bindable(""),
    placeholder = "Rechercher...",
    items,
    itemToString = (item) => String(item),
    onSelect,
    disabled = false,
    autoFocus = false,
    loading = false,
    minQueryLength = 1,
    maxResults = undefined,
    id,
    showAllOnFocus = true,
    inputSize = "",
    ariaLabel,
    clearOnSelect = true,
  }: Props<T> = $props();

  let selectedIndex = $state(-1);
  let isFocused = $state(false);
  let inputElement: HTMLInputElement | undefined;

  let fuzzyResults = $derived.by(() => {
    const query = value.trim();
    if (query.length < minQueryLength) return [];
    return fuzzysort.go(query, items, {
      key: itemToString as (item: T) => string,
      threshold: 0.3,
      limit: maxResults ?? 50,
    });
  });

  let highlightMap = $derived.by(() => {
    const map = new Map<string, string>();
    for (const r of fuzzyResults) {
      map.set(itemToString(r.obj), r.highlight("<mark>", "</mark>"));
    }
    return map;
  });

  let filteredItems = $derived.by(() => {
    if (isFocused && value.trim().length === 0 && showAllOnFocus) {
      return maxResults ? items.slice(0, maxResults) : items;
    }
    return fuzzyResults.map((r) => r.obj);
  });

  // Déterminer si les résultats doivent être affichés
  let shouldShowResults = $derived.by(() => {
    return isFocused && filteredItems.length > 0;
  });

  function handleSelectItem(item: T) {
    onSelect?.(item);
    if (clearOnSelect) value = "";
    selectedIndex = -1;
    inputElement?.focus();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!filteredItems.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      selectedIndex = (selectedIndex + 1) % filteredItems.length;
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      selectedIndex =
        selectedIndex <= 0 ? filteredItems.length - 1 : selectedIndex - 1;
    } else if (
      (event.key === "Enter" || event.key === "Tab") &&
      selectedIndex >= 0 &&
      selectedIndex < filteredItems.length
    ) {
      event.preventDefault();
      handleSelectItem(filteredItems[selectedIndex]);
    } else if (event.key === "Escape") {
      selectedIndex = -1;
      inputElement?.blur();
    }
  }

  function handleFocus() {
    isFocused = true;
    // Initialiser selectedIndex si des résultats sont disponibles
    if (filteredItems.length > 0 && selectedIndex === -1) {
      selectedIndex = 0;
    }
  }

  function handleBlur() {
    // Petit délai pour permettre le clic sur les éléments de la liste
    setTimeout(() => {
      isFocused = false;
      selectedIndex = -1;
    }, 150);
  }

  function handleClickOutside() {
    isFocused = false;
    selectedIndex = -1;
  }
</script>

<div class="relative">
  <label class="input w-full max-w-[85dvw] {inputSize}">
    <Search class="h-4 w-4 opacity-50" />
    <input
      type="text"
      {id}
      {placeholder}
      aria-label={ariaLabel}
      class="grow"
      bind:value
      onkeydown={handleKeydown}
      onfocus={handleFocus}
      onblur={handleBlur}
      {disabled}
      {@attach keyboardNavigation({
        shouldFocus: autoFocus,
      })}
    />
    {#if loading}
      <div class="loading loading-xs loading-spinner"></div>
    {/if}
  </label>

  {#if shouldShowResults}
    <div class="absolute z-10 mt-1 w-full">
      <ul
        class="rounded-box border-base-300 bg-base-100 max-h-60 overflow-y-auto border shadow-lg"
      >
        <!-- Clé composée : le libellé n'est pas unique (doublons d'inventaire,
             titres de recettes homonymes) — un each keyé au libellé plante. -->
        {#each filteredItems as item, index (`${itemToString(item)}-${index}`)}
          <li>
            <button
              class="hover:bg-base-200 focus:bg-base-200 w-full px-3 py-2 text-left text-sm {index ===
                selectedIndex && 'bg-base-200'}"
              onclick={() => handleSelectItem(item)}
              {disabled}
            >
              <span class="block truncate"
                >{#if highlightMap.has(itemToString(item))}{@html highlightMap.get(
                    itemToString(item),
                  )!}{:else}{itemToString(item)}{/if}</span
              >
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if isFocused && value.length >= minQueryLength && filteredItems.length === 0 && !loading}
    <div
      class="rounded-box border-base-300 bg-base-100 text-base-content/60 absolute z-10 mt-1 w-full border p-4 text-center text-sm shadow-lg"
    >
      Aucun résultat trouvé
    </div>
  {/if}
</div>
