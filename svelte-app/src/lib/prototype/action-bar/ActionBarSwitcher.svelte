<script lang="ts">
  import { onMount } from "svelte";
  import { searchParams } from "$lib/router";
  import type { Context } from "./fixtures";

  interface Props {
    context: Context;
  }

  let { context }: Props = $props();

  const contexts: { key: Context; label: string }[] = [
    { key: "recipes", label: "Recettes" },
    { key: "materiel", label: "Matériel" },
  ];

  function setContext(next: Context) {
    searchParams.set("context", next, { replace: true });
  }

  function cycle(delta: number) {
    const index = contexts.findIndex((entry) => entry.key === context);
    const next = contexts[(index + delta + contexts.length) % contexts.length];
    setContext(next.key);
  }

  onMount(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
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
  <div class="text-xs font-semibold opacity-70">
    Contexte · {context === "recipes" ? "Recettes" : "Matériel"}
  </div>

  <div class="flex flex-wrap items-center justify-center gap-2">
    <div class="flex items-center gap-1" role="group" aria-label="Contexte">
      <button
        class="btn btn-circle btn-ghost btn-sm"
        onclick={() => cycle(-1)}
        aria-label="Contexte précédent"
        title="Contexte précédent (flèche gauche)"
      >
        ←
      </button>
      {#each contexts as entry (entry.key)}
        <button
          class="btn btn-xs {context === entry.key
            ? 'btn-primary'
            : 'btn-ghost'}"
          aria-pressed={context === entry.key}
          onclick={() => setContext(entry.key)}
        >
          {entry.label}
        </button>
      {/each}
      <button
        class="btn btn-circle btn-ghost btn-sm"
        onclick={() => cycle(1)}
        aria-label="Contexte suivant"
        title="Contexte suivant (flèche droite)"
      >
        →
      </button>
    </div>
    <span class="text-xs opacity-50">?context=recipes|materiel</span>
  </div>
</div>
