<!--
  PROTOTYPE — barre de réglage de la planche de règles.
  Trois axes ouverts : signal de survol, hiérarchie de formulaire, creux.
  Hors design évalué (pilule neutre), masquée hors build de dev.
-->
<script lang="ts">
  import { searchParams } from "$lib/router";
  import {
    FORM_MODES,
    HOVER_MODES,
    WELL_MODES,
    type FormMode,
    type HoverMode,
    type WellMode,
  } from "./surfaces/ui";

  interface Props {
    hover: HoverMode;
    form: FormMode;
    well: WellMode;
  }

  let { hover, form, well }: Props = $props();
</script>

<div
  class="bg-neutral text-neutral-content fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-1 rounded-2xl px-3 py-2 shadow-xl"
>
  <div class="text-xs font-semibold opacity-70">planche de règles</div>

  <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
    <div class="flex items-center gap-1" role="group" aria-label="Signal de survol">
      <span class="text-xs uppercase opacity-60">survol</span>
      {#each HOVER_MODES as mode (mode.key)}
        <button
          class="btn btn-xs {hover === mode.key ? 'btn-primary' : 'btn-ghost'}"
          aria-pressed={hover === mode.key}
          onclick={() => searchParams.set("hover", mode.key, { replace: true })}
        >
          {mode.label}
        </button>
      {/each}
    </div>

    <div class="flex items-center gap-1" role="group" aria-label="Hiérarchie de formulaire">
      <span class="text-xs uppercase opacity-60">formulaire</span>
      {#each FORM_MODES as mode (mode.key)}
        <button
          class="btn btn-xs {form === mode.key ? 'btn-primary' : 'btn-ghost'}"
          aria-pressed={form === mode.key}
          onclick={() => searchParams.set("form", mode.key, { replace: true })}
        >
          {mode.label}
        </button>
      {/each}
    </div>

    <div class="flex items-center gap-1" role="group" aria-label="Creux en mobile">
      <span class="text-xs uppercase opacity-60">creux</span>
      {#each WELL_MODES as mode (mode.key)}
        <button
          class="btn btn-xs {well === mode.key ? 'btn-primary' : 'btn-ghost'}"
          aria-pressed={well === mode.key}
          onclick={() => searchParams.set("creux", mode.key, { replace: true })}
        >
          {mode.label}
        </button>
      {/each}
    </div>
  </div>
</div>
