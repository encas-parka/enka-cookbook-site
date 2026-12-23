<script lang="ts">
  /**
   * Sélecteur « Matériel nécessaire » d'une recette — multi-chips branché sur
   * le moteur catalogue en contexte besoin (alias, familles, besoins
   * génériques). La saisie libre « Ajouter “X” » n'est proposée que hors
   * correspondance exacte (nom normalisé ou alias) : quand une entrée
   * catalogue/générique existe, elle se choisit dans les suggestions. Une
   * saisie libre ajoute alors un item hors catalogue (`ref: ""`).
   */
  import { Plus, Search, X } from "@lucide/svelte";
  import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
  import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
  import { searchMaterielCatalog } from "$lib/utils/materiel-search";
  import {
    parseRecipeMateriel,
    recipeMaterielDisplayItems,
    recipeMaterielFromEntry,
    recipeMaterielFromInput,
    recipeMaterielIdentityKey,
    type RecipeMaterielRef,
  } from "$lib/utils/recipe-materiel";

  interface Props {
    selected?: RecipeMaterielRef[];
    disabled?: boolean;
    label?: string;
    placeholder?: string;
  }

  let {
    selected = $bindable([]),
    disabled = false,
    label = "Matériel nécessaire",
    placeholder = "Rechercher du matériel...",
  }: Props = $props();

  const MIN_FREE_CHARS = 2;

  let query = $state("");
  let isOpen = $state(false);
  let highlightedIndex = $state(-1);
  let containerRef: HTMLElement | undefined = $state();
  let inputRef: HTMLInputElement | undefined = $state();

  const currentSelected = $derived(parseRecipeMateriel(selected));
  const selectedItems = $derived(recipeMaterielDisplayItems(currentSelected));
  const selectedKeys = $derived(
    new Set(currentSelected.map(recipeMaterielIdentityKey)),
  );
  const trimmedQuery = $derived(query.trim());

  const suggestions = $derived.by(() => {
    if (trimmedQuery.length === 0) return [];
    return searchMaterielCatalog(trimmedQuery, MATERIEL_CATALOG, {
      context: "need",
      limit: 20,
      genericNeeds: MATERIEL_GENERIC_NEEDS,
    });
  });

  const resolvedInput = $derived(recipeMaterielFromInput(trimmedQuery));

  // Correspondance exacte (nom normalisé ou alias) pas encore sélectionnée :
  // c'est elle qui répond à Entrée, la ligne libre étant masquée.
  const exactMatch = $derived(
    trimmedQuery.length >= MIN_FREE_CHARS &&
      resolvedInput?.ref &&
      !selectedKeys.has(recipeMaterielIdentityKey(resolvedInput))
      ? resolvedInput
      : null,
  );

  const canAddFree = $derived.by(() => {
    if (trimmedQuery.length < MIN_FREE_CHARS) return false;
    if (!resolvedInput || resolvedInput.ref) return false;
    return !selectedKeys.has(recipeMaterielIdentityKey(resolvedInput));
  });

  function addItem(item: RecipeMaterielRef) {
    const key = recipeMaterielIdentityKey(item);
    if (selectedKeys.has(key)) return;
    selected = [...currentSelected, item];
    query = "";
    highlightedIndex = -1;
    isOpen = false;
  }

  function addEntry(entry: { slug: string; name: string }) {
    addItem(recipeMaterielFromEntry(entry));
    inputRef?.focus();
  }

  function addFreeQuery() {
    if (!canAddFree || !resolvedInput) return;
    addItem(resolvedInput);
    inputRef?.focus();
  }

  function removeItem(index: number) {
    selected = currentSelected.filter((_, itemIndex) => itemIndex !== index);
  }

  function handleInput(event: Event) {
    query = (event.currentTarget as HTMLInputElement).value;
    isOpen = true;
    highlightedIndex = -1;
  }

  function handleFocus() {
    if (trimmedQuery.length > 0) isOpen = true;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!isOpen) {
          isOpen = true;
          highlightedIndex = suggestions.length > 0 ? 0 : -1;
        } else if (suggestions.length > 0) {
          highlightedIndex = Math.min(
            highlightedIndex + 1,
            suggestions.length - 1,
          );
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        if (isOpen && suggestions.length > 0) {
          highlightedIndex = Math.max(highlightedIndex - 1, 0);
        }
        break;
      case "Enter":
        event.preventDefault();
        if (isOpen && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
          addEntry(suggestions[highlightedIndex].item);
        } else if (canAddFree) {
          addFreeQuery();
        } else if (exactMatch) {
          addItem(exactMatch);
          inputRef?.focus();
        }
        break;
      case "Escape":
        isOpen = false;
        highlightedIndex = -1;
        break;
      case "Backspace":
        if (query === "" && currentSelected.length > 0) {
          event.preventDefault();
          removeItem(currentSelected.length - 1);
        }
        break;
    }
  }

  $effect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef && !containerRef.contains(event.target as Node)) {
        isOpen = false;
        highlightedIndex = -1;
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  });
</script>

<fieldset class="fieldset w-full" bind:this={containerRef}>
  {#if label}
    <legend class="fieldset-legend">{label}</legend>
  {/if}

  <div class="relative">
    <label
      class="input flex w-full items-center gap-2 {disabled
        ? 'input-disabled'
        : ''}"
    >
      <Search class="h-4 w-4 opacity-50" />
      <input
        bind:this={inputRef}
        type="text"
        value={query}
        oninput={handleInput}
        onfocus={handleFocus}
        onkeydown={handleKeydown}
        {placeholder}
        aria-label={label}
        {disabled}
        role="combobox"
        aria-expanded={isOpen}
        aria-controls="recipe-materiel-options"
        aria-autocomplete="list"
        autocomplete="off"
      />
    </label>

    {#if isOpen && (suggestions.length > 0 || canAddFree)}
      <ul
        id="recipe-materiel-options"
        class="rounded-box border-base-300 bg-base-100 absolute z-50 mt-1 max-h-60 w-full overflow-auto border shadow-lg"
        role="listbox"
      >
        {#each suggestions as hit, index (`${hit.entryKind}:${hit.item.slug ?? hit.item.name}`)}
          <li>
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm {index ===
              highlightedIndex
                ? 'bg-primary/10'
                : 'hover:bg-base-200'}"
              role="option"
              aria-selected={index === highlightedIndex}
              onclick={() => addEntry(hit.item)}
              onmouseenter={() => (highlightedIndex = index)}
            >
              <span class="flex-1 truncate">{hit.item.name}</span>
              {#if hit.matchKind === "family"}
                <span class="badge badge-ghost badge-xs flex-none">famille</span
                >
              {/if}
            </button>
          </li>
        {/each}
        {#if canAddFree}
          <li class="border-base-300 border-t">
            <button
              type="button"
              class="text-primary hover:bg-primary/20 flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
              data-action="add-free-materiel"
              onclick={addFreeQuery}
            >
              <Plus class="h-4 w-4" />
              <span class="flex-1 truncate">Ajouter “{trimmedQuery}”</span>
            </button>
          </li>
        {/if}
      </ul>
    {/if}
  </div>

  {#if selectedItems.length > 0}
    <div class="mt-2 flex flex-wrap gap-2">
      {#each selectedItems as item, index (item.key)}
        <div
          class="badge badge-lg badge-primary badge-soft border-primary/30 gap-2"
        >
          <span>{item.name}</span>
          <button
            type="button"
            class="btn btn-error btn-outline btn-circle -me-1 size-4 p-0"
            onclick={() => removeItem(index)}
            {disabled}
            aria-label={`Retirer ${item.name}`}
          >
            <X class="h-3 w-3" />
          </button>
        </div>
      {/each}
    </div>
  {/if}
</fieldset>
