<script lang="ts">
  import { X } from "@lucide/svelte";

  export interface ActiveFilter {
    /** Clé stable de la chip (facet + valeur), utilisée pour la suppression. */
    id: string;
    label: string;
    /** Marqueurs de domaine optionnels, consommés par les tests de parcours. */
    facet?: string;
    value?: string;
    /** Couleur DaisyUI ; par défaut la couleur du prototype. */
    color?: string;
  }

  interface Props {
    active: ActiveFilter[];
    onRemove: (id: string) => void;
    onReset: () => void;
    label?: string;
  }

  let {
    active,
    onRemove,
    onReset,
    label = "Filtres actifs :",
  }: Props = $props();
</script>

{#if active.length > 0}
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-base-content/60 text-sm">{label}</span>
    {#each active as filter (filter.id)}
      <button
        type="button"
        class="badge {filter.color ??
          'badge-secondary'} cursor-pointer gap-1 hover:opacity-80"
        onclick={() => onRemove(filter.id)}
        aria-label="Retirer le filtre {filter.label}"
        data-facet={filter.facet}
        data-value={filter.value}
      >
        <span class="max-w-56 truncate" title={filter.label}
          >{filter.label}</span
        >
        <X class="size-3" />
      </button>
    {/each}
    {#if active.length > 1}
      <button
        type="button"
        class="btn btn-ghost text-error btn-xs"
        onclick={onReset}
        data-action="reset-filters"
      >
        Tout effacer
      </button>
    {/if}
  </div>
{/if}
