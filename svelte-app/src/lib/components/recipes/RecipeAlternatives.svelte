<script lang="ts">
  import { ChefHat } from "@lucide/svelte";
  import { navigate, p } from "$lib/router";
  import Fieldset from "$lib/components/ui/Fieldset.svelte";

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
  <Fieldset
    legend="Préparations alternatives"
    iconComponent={ChefHat}
    section="recipe-alternatives"
    bgClass="bg-base-100/80"
  >
    <ul class="space-y-1">
      {#each alternatives as { recetteAlt }}
        <li>
          <a class="link link-primary" href={p(`/recipe/${recetteAlt}`)}>
            {getRecipeName(recetteAlt)}
          </a>
        </li>
      {/each}
    </ul>
  </Fieldset>
{/if}
