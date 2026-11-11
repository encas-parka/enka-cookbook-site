<!--
  PROTOTYPE — barre de bascule des variantes et des deux segments.
  Hors design évalué : pilule neutre flottante, masquée hors build de dev.
  Les deux segments sont visibles sur toutes les variantes (rendu fidèle),
  même quand une variante n'en fait rien (A ignore la séparation).
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { searchParams } from "$lib/router";
  import { BTN_MODES, SEP_MODES, type BtnMode, type SepMode } from "./surfaces/ui";

  interface Props {
    variants: { key: string; name: string }[];
    current: string;
    btnMode: BtnMode;
    sep: SepMode;
  }

  let { variants, current, btnMode, sep }: Props = $props();

  const index = $derived(
    Math.max(
      0,
      variants.findIndex((v) => v.key === current),
    ),
  );

  function cycle(delta: number) {
    const next = variants[(index + delta + variants.length) % variants.length];
    searchParams.set("variant", next.key, { replace: true });
  }

  onMount(() => {
    function onKey(event: KeyboardEvent) {
      const el = event.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        cycle(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        cycle(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
</script>

<div
  class="bg-neutral text-neutral-content fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-1 rounded-2xl px-3 py-2 shadow-xl"
>
  <div class="flex items-center gap-1" role="group" aria-label="Variantes">
    <button
      class="btn btn-circle btn-ghost btn-sm"
      onclick={() => cycle(-1)}
      aria-label="Variante précédente"
      title="Variante précédente (flèche gauche)"
    >
      ←
    </button>
    <div class="min-w-40 px-2 text-center text-xs leading-tight">
      <div class="font-semibold">
        {current} · {variants[index].name}
      </div>
      <div class="opacity-60">flèches ← →</div>
    </div>
    <button
      class="btn btn-circle btn-ghost btn-sm"
      onclick={() => cycle(1)}
      aria-label="Variante suivante"
      title="Variante suivante (flèche droite)"
    >
      →
    </button>
  </div>

  <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
    <div class="flex items-center gap-1" role="group" aria-label="Traitement des boutons">
      <span class="text-xs uppercase opacity-60">bouton</span>
      {#each BTN_MODES as mode (mode.key)}
        <button
          class="btn btn-xs {btnMode === mode.key
            ? 'btn-primary'
            : 'btn-ghost'}"
          aria-pressed={btnMode === mode.key}
          onclick={() => searchParams.set("btn", mode.key, { replace: true })}
        >
          {mode.label}
        </button>
      {/each}
    </div>

    <div class="flex items-center gap-1" role="group" aria-label="Séparation des sections">
      <span class="text-xs uppercase opacity-60">séparation</span>
      {#each SEP_MODES as mode (mode.key)}
        <button
          class="btn btn-xs {sep === mode.key ? 'btn-primary' : 'btn-ghost'}"
          aria-pressed={sep === mode.key}
          onclick={() => searchParams.set("sep", mode.key, { replace: true })}
        >
          {mode.label}
        </button>
      {/each}
    </div>
  </div>
</div>
