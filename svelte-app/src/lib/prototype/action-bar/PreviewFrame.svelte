<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import type { DemoItem } from "./fixtures";

  interface Props {
    compact: boolean;
    items: DemoItem[];
    notice: string;
    onReset: () => void;
    bar: Snippet<[boolean]>;
  }

  let { compact, items, notice, onReset, bar }: Props = $props();
</script>

<div class={compact ? "mx-auto w-[390px] max-w-full" : "min-w-0"}>
  <div class="mb-2 flex items-center justify-between gap-2">
    <span class="badge badge-ghost badge-sm">
      {compact ? "Mobile · 390 px" : "Desktop · large"}
    </span>
    <span class="text-base-content/50 text-xs">
      {items.length} résultat{items.length > 1 ? "s" : ""}
    </span>
  </div>

  <div
    class={compact
      ? "bg-base-200 border-line relative min-h-[40rem] rounded-[2rem] border p-3"
      : ""}
  >
    <div class="space-y-3">
      {@render bar(compact)}

      {#if notice}
        <p class="text-base-content/60 text-sm" aria-live="polite">{notice}</p>
      {/if}

      <div class={compact ? "space-y-2" : "space-y-3"}>
        {#each items as item (item.id)}
          <article
            class="bg-base-100 border-line flex items-start gap-3 rounded-lg border {compact
              ? 'p-2'
              : 'p-3'}"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="truncate">{item.title}</h3>
                <span class="badge badge-sm {item.badgeClass}"
                  >{item.badge}</span
                >
              </div>
              <p class="text-base-content/60 truncate text-sm">
                {item.subtitle}
              </p>
              <p class="text-base-content/50 mt-1 text-xs">{item.meta}</p>
            </div>
            <ArrowRight
              class="text-base-content/30 mt-1 size-4 shrink-0"
              aria-hidden="true"
            />
          </article>
        {:else}
          <div
            class="bg-base-100 border-line rounded-lg border p-6 text-center"
          >
            <p class="text-base-content/60 text-sm">
              Aucun résultat pour ces filtres.
            </p>
            <button
              type="button"
              class="btn btn-sm btn-outline mt-3"
              onclick={onReset}
            >
              Tout effacer
            </button>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>
