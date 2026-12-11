<script lang="ts">
  import {
    MATERIEL_CATALOG,
    type CatalogType,
  } from "$lib/constants/materiel-catalog";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { searchMaterielCatalog } from "$lib/utils/materiel-search";
  import { normalizeMaterielName } from "$lib/utils/materiel-catalog-graph";
  import { Search, Package, Plus } from "@lucide/svelte";

  interface Suggestion {
    name: string;
    type: CatalogType;
    source: "existing" | "catalog";
    materielId?: string;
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
    teamId: string;
    class?: string;
  }

  let {
    value,
    onSelect,
    onInput,
    placeholder = "Ex: Mixeur professionnel",
    teamId,
    class: className = "",
  }: Props = $props();

  let showDropdown = $state(false);
  let highlightedIndex = $state(-1);

  const MIN_CHARS = 2;

  // Création d'inventaire : moteur catalogue, contexte "inventory"
  // (les variantes précèdent leur main — ADR 0022). Les items déjà à
  // l'inventaire restent proposés en premier, dédupliqués par nom normalisé.
  const suggestions = $derived.by((): Suggestion[] => {
    const q = value.trim();
    if (q.length < MIN_CHARS) return [];

    const results: Suggestion[] = [];
    const seenNames = new Set<string>();

    if (teamId) {
      const existing = materielStore.getMaterielsByOwner(teamId);
      const byId = new Map(existing.map((m) => [m.id, m]));
      const ranked = searchMaterielCatalog(
        q,
        existing.map((m) => ({
          slug: m.catalogRef || undefined,
          name: m.name,
          type: m.type as CatalogType,
        })),
        { context: "inventory", limit: 10 },
      );
      for (const hit of ranked) {
        const m = existing.find((item) => item.name === hit.item.name);
        const key = normalizeMaterielName(hit.item.name);
        if (!m || seenNames.has(key)) continue;
        seenNames.add(key);
        results.push({
          name: m.name,
          type: m.type as CatalogType,
          source: "existing",
          materielId: byId.get(m.id)?.id ?? m.id,
          catalogRef: m.catalogRef || hit.item.slug || null,
        });
      }
    }

    for (const hit of searchMaterielCatalog(q, MATERIEL_CATALOG, {
      context: "inventory",
      limit: 10,
    })) {
      const key = normalizeMaterielName(hit.item.name);
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      results.push({
        name: hit.item.name,
        type: hit.item.type,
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
</script>

<div class="relative {className}">
  <label class="input w-full">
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
            {#if suggestion.source === "existing"}
              <Package class="h-3 w-3 opacity-50" />
            {:else}
              <Plus class="h-3 w-3 opacity-40" />
            {/if}
            <span class="flex-1 truncate">{suggestion.name}</span>
            {#if suggestion.family}
              <span class="badge badge-ghost badge-xs flex-none">famille</span>
            {/if}
            {#if suggestion.source === "existing"}
              <span class="badge badge-xs badge-secondary">Inventaire</span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
