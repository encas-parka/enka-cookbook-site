<script lang="ts">
  import type { RecipeMaterielRef } from "$lib/types/recipes.types";
  import { recipeMaterielDisplayItems } from "$lib/utils/recipe-materiel";
  import { ThermometerSnowflake, Flame } from "@lucide/svelte";
  import RecipeRegimeBadges from "./RecipeRegimeBadges.svelte";

  interface Props {
    temperature?: string;
    cuisson?: string | boolean;
    regimes?: string[];
    materiel?: RecipeMaterielRef[];
    allergens?: string[];
  }

  let {
    temperature,
    cuisson,
    regimes = [],
    materiel = [],
    allergens = [],
  }: Props = $props();

  const materielItems = $derived(recipeMaterielDisplayItems(materiel));

  // Normaliser cuisson (peut être "Oui"/"Non" ou boolean)
  const hasCuisson = $derived(
    cuisson === "Oui" || cuisson === true || cuisson === "true",
  );
</script>

<div class="flex flex-wrap items-center gap-2 text-sm">
  <!-- Badge Température -->
  {#if temperature}
    {#if temperature === "Chaud"}
      <span class="badge badge-soft badge-lg badge-warning">Servir Chaud</span>
    {:else}
      <span class="badge badge-info">Servir Froid</span>
    {/if}
  {/if}

  <!-- Badge Cuisson -->
  {#if cuisson !== undefined}
    {#if hasCuisson}
      <span class="badge badge-soft badge-lg badge-warning">Avec Cuisson</span>
    {:else}
      <span class="badge badge-soft badge-lg badge-info">Sans Cuisson</span>
    {/if}
  {/if}

  <!-- Badges Régimes -->
  <RecipeRegimeBadges {regimes} />
  <!-- Badges Matériel -->
  {#each materielItems as item (item.key)}
    <span class="badge badge-soft badge-neutral">{item.name}</span>
  {/each}

  <!-- Badges Allergènes -->
  {#each allergens as allergen}
    <span class="badge badge-soft badge-error">{allergen}</span>
  {/each}
</div>
