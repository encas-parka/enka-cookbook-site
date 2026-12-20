<script lang="ts">
  import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
  import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
  import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
  import type { EventMaterielType } from "$lib/types/event-materiel.types";
  import { Plus, Search } from "@lucide/svelte";
  import { searchMaterielCatalog } from "$lib/utils/materiel-search";
  import { normalizeMaterielName } from "$lib/utils/materiel-catalog-graph";

  interface Suggestion {
    name: string;
    type: EventMaterielType;
    source: "header" | "catalog";
    quantity?: number;
    alreadyExists?: boolean;
    itemId?: string;
    /** Slug catalogue de l'item (ADR 0022), `null` hors catalogue. */
    catalogRef?: string | null;
    /**
     * Suggestion de famille injectée par le moteur parce que son main a
     * matché (nom ou alias) — la variante n'a pas matché la requête
     * elle-même ; badge « famille » discret dans le dropdown.
     */
    family?: boolean;
  }

  interface Props {
    value: string;
    onSelect: (suggestion: Suggestion) => void;
    onInput: (value: string) => void;
    placeholder?: string;
    class?: string;
    hasError?: boolean;
  }

  let {
    value,
    onSelect,
    onInput,
    placeholder = "Nom * (ex: Table pliante)",
    class: className = "",
    hasError = false,
  }: Props = $props();

  let showDropdown = $state(false);
  let highlightedIndex = $state(-1);

  const MIN_CHARS = 2;

  // Déclaration de besoin : moteur catalogue, contexte "need" (le main
  // générique précède ses variantes, un besoin générique précède ses
  // familles couvertes — ADR 0022). Les besoins existants restent proposés
  // en premier, dédupliqués par nom normalisé.
  const suggestions = $derived.by((): Suggestion[] => {
    const q = value.trim();
    if (q.length < MIN_CHARS) return [];

    const results: Suggestion[] = [];
    const seenNames = new Set<string>();

    const allHeaders = eventMaterielStore.headers.filter((h) => h.name?.trim());
    const rankedHeaders = searchMaterielCatalog(
      q,
      allHeaders.map((h) => ({
        slug: h.catalogRef || undefined,
        name: h.name as string,
        type: (h.type ?? "other") as EventMaterielType,
      })),
      { context: "need", limit: 10 },
    );
    for (const hit of rankedHeaders) {
      const key = normalizeMaterielName(hit.item.name);
      if (seenNames.has(key)) continue;
      const header = allHeaders.find(
        (h) => normalizeMaterielName(h.name) === key,
      );
      if (!header) continue;
      seenNames.add(key);
      results.push({
        name: header.name as string,
        type: (header.type ?? "other") as EventMaterielType,
        source: "header",
        quantity: header.quantity || 0,
        alreadyExists: true,
        itemId: header.id,
        catalogRef: header.catalogRef || hit.item.slug || null,
      });
    }

    for (const hit of searchMaterielCatalog(q, MATERIEL_CATALOG, {
      context: "need",
      limit: 10,
      genericNeeds: MATERIEL_GENERIC_NEEDS,
    })) {
      const key = normalizeMaterielName(hit.item.name);
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      results.push({
        name: hit.item.name,
        type: hit.item.type as EventMaterielType,
        source: "catalog",
        catalogRef: hit.item.slug,
        family: hit.matchKind === "family" || undefined,
      });
    }

    return results.slice(0, 10);
  });

  function handleInput(e: Event) {
    const target = e.target as HTMLInputElement;
    onInput(target.value);
    showDropdown = true;
    highlightedIndex = -1;
  }

  function handleFocus() {
    if (value.trim().length >= MIN_CHARS) {
      showDropdown = true;
    }
  }

  function handleBlur() {
    setTimeout(() => {
      showDropdown = false;
      highlightedIndex = -1;
    }, 150);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!showDropdown || suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      highlightedIndex = Math.min(highlightedIndex + 1, suggestions.length - 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      highlightedIndex = Math.max(highlightedIndex - 1, 0);
    } else if (e.key === "Enter" && highlightedIndex >= 0) {
      e.preventDefault();
      selectSuggestion(suggestions[highlightedIndex]);
    } else if (e.key === "Escape") {
      showDropdown = false;
    }
  }

  function selectSuggestion(s: Suggestion) {
    onSelect(s);
    showDropdown = false;
    highlightedIndex = -1;
  }

  const sourceLabel = $derived.by(() => {
    return (source: "header" | "catalog") => {
      return source === "header" ? "Existant" : "Catalogue";
    };
  });
</script>

<div class="relative {className}">
  <label class="input w-full {hasError ? 'input-error' : ''}">
    <Search class="h-4 w-4 opacity-50" />
    <input
      type="text"
      {value}
      oninput={handleInput}
      onfocus={handleFocus}
      onblur={handleBlur}
      onkeydown={handleKeydown}
      {placeholder}
      required
      autocomplete="off"
    />
  </label>

  {#if showDropdown && suggestions.length > 0}
    <ul
      class="rounded-box border-base-200 bg-base-100 absolute z-50 mt-1 w-full border shadow-lg"
      role="listbox"
    >
      {#each suggestions as suggestion, i (suggestion.name + suggestion.source)}
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm {i ===
            highlightedIndex
              ? 'bg-primary/10'
              : 'hover:bg-base-200'}"
            role="option"
            aria-selected={i === highlightedIndex}
            onclick={() => selectSuggestion(suggestion)}
            onmouseenter={() => (highlightedIndex = i)}
          >
            <span class="flex-1 truncate">{suggestion.name}</span>
            {#if suggestion.family}
              <span class="badge badge-ghost badge-xs flex-none">famille</span>
            {/if}
            {#if suggestion.alreadyExists && suggestion.quantity}
              <span class="badge badge-ghost badge-xs">
                x{suggestion.quantity}
              </span>
            {/if}
            {#if suggestion.source === "header"}
              <span class="badge badge-xs badge-secondary">
                {sourceLabel(suggestion.source)}
              </span>
            {:else}
              <Plus size={14} class="opacity-50" />
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
