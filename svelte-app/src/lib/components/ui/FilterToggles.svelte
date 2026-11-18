<script lang="ts">
  import type { ActiveFilter } from "./ActiveFilterChips.svelte";
  import ToggleBadge from "./ToggleBadge.svelte";

  interface Props {
    /** Toutes les options proposées ; la ligne disparaît si la liste est vide. */
    options: ActiveFilter[];
    /** Identifiants des options cochées. */
    selected: string[];
    onToggle: (id: string) => void;
    onReset: () => void;
    label?: string;
    /** Grise la ligne sans la masquer — ex. filtres ignorés pendant la recherche. */
    disabled?: boolean;
  }

  let {
    options,
    selected,
    onToggle,
    onReset,
    label = "Filtres :",
    disabled = false,
  }: Props = $props();
</script>

{#if options.length > 0}
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-base-content/60 text-sm">{label}</span>
    {#each options as option (option.id)}
      <ToggleBadge
        checked={selected.includes(option.id)}
        label={option.label}
        value={option.value ?? option.id}
        onchange={() => onToggle(option.id)}
        {disabled}
      />
    {/each}
    {#if selected.length > 1}
      <button
        type="button"
        class="btn btn-ghost text-error btn-xs"
        onclick={onReset}
        data-action="reset-filters"
        {disabled}
      >
        Tout effacer
      </button>
    {/if}
  </div>
{/if}
