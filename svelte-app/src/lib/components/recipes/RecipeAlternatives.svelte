<script lang="ts">
  import { ChefHat } from "@lucide/svelte";
  import { p } from "$lib/router";

  interface Alternative {
    recetteAlt: string;
  }

  interface Props {
    alternatives?: Alternative[];
    recipesIndex: Map<string, { n: string }>; // Pour résoudre les noms
  }

  let { alternatives = [], recipesIndex }: Props = $props();

  function getRecipeName(uuid: string): string {
    return recipesIndex.get(uuid)?.n || "Recette inconnue";
  }
</script>

{#if alternatives.length > 0}
  <section
    class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
    data-section="recipe-alternatives"
  >
    <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-primary flex items-center gap-2 text-base font-semibold">
        <ChefHat class="size-4 shrink-0" /> Préparations alternatives
      </h3>
    </header>
    <ul class="space-y-1">
      {#each alternatives as { recetteAlt }}
        <li>
          <a class="link link-primary" href={p(`/recipe/${recetteAlt}`)}>
            {getRecipeName(recetteAlt)}
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/if}
