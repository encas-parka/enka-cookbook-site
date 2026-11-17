<script lang="ts">
  import { X } from "@lucide/svelte";
  import { labelForFacet, type Context } from "./fixtures";

  interface Props {
    context: Context;
    active: string[];
    onRemove: (id: string) => void;
    onReset: () => void;
  }

  let { context, active, onRemove, onReset }: Props = $props();
</script>

{#if active.length > 0}
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-base-content/60 text-sm">Filtres actifs :</span>
    {#each active as id (id)}
      <button
        type="button"
        class="badge badge-secondary cursor-pointer gap-1 hover:opacity-80"
        onclick={() => onRemove(id)}
        aria-label="Retirer le filtre {labelForFacet(context, id)}"
      >
        {labelForFacet(context, id)}
        <X class="size-3" />
      </button>
    {/each}
    {#if active.length > 1}
      <button
        type="button"
        class="btn btn-ghost text-error btn-xs"
        onclick={onReset}
      >
        Tout effacer
      </button>
    {/if}
  </div>
{/if}
