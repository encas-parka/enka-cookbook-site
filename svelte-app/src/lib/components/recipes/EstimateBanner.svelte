<script lang="ts">
  /**
   * Bandeau compact « Estimations » de la carte principale de la fiche recette.
   *
   * Présentationnel : les chiffres arrivent déjà calculés. Il n'apparaît que
   * si au moins une estimation existe ; en chargement sans cache, il montre
   * un squelette d'une ligne. Le lien reste une vraie ancre vers la section
   * `#recipe-estimates`, mais son clic est intercepté par `scrollToAnchor`
   * pour un défilement déterministe (marge d'ancre et
   * `prefers-reduced-motion` respectés).
   */
  import type {
    CostTotals,
    NutritionEstimate,
    PriceQuality,
    PriceQualityEstimate,
  } from "$lib/types/ingredient-estimates";
  import {
    formatCostPerCover,
    formatCostTotal,
    formatKcal,
  } from "$lib/recipes/recipe-estimates-format";
  import { scrollToAnchor } from "$lib/recipes/recipe-anchors";

  interface Props {
    nutrition: NutritionEstimate | null;
    activePrice: PriceQualityEstimate | null;
    total: CostTotals | null;
    quality: PriceQuality;
    loading: boolean;
    /** Couverts courants : le coût total est établi pour ce nombre. */
    servings: number;
  }

  let { nutrition, activePrice, total, quality, loading, servings }: Props =
    $props();

  const energy = $derived(nutrition?.values.energyKcal ?? null);
  const kcal = $derived(energy?.perCover ?? null);
  const kcalRounding = $derived(energy?.partial ? "at-least" : "approx");
  const totalMedian = $derived(total?.median ?? null);
  const perCover = $derived(activePrice?.medianPerCover ?? null);

  const hasKcal = $derived(kcal !== null);
  const hasTotal = $derived(totalMedian !== null);
  const hasPerCover = $derived(perCover !== null);
  const hasPrice = $derived(hasTotal || hasPerCover);
  const hasData = $derived(hasKcal || hasPrice);
  const showSkeleton = $derived(loading && !hasData);
</script>

{#if showSkeleton}
  <div
    class="mt-3 flex flex-wrap items-center gap-2 print:hidden"
    data-role="estimates-banner-skeleton"
    aria-label="Chargement des estimations"
  >
    <span class="skeleton h-4 w-20"></span>
    <span class="skeleton h-4 w-40"></span>
    <span class="skeleton h-4 w-28"></span>
  </div>
{:else if hasData}
  <div
    class="text-base-content/70 mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm print:hidden"
    data-role="estimates-banner"
  >
    <span class="text-base-content/80 font-medium">Estimations :</span>

    {#if hasKcal}
      <span data-role="estimates-banner-kcal">
        {formatKcal(kcal, kcalRounding)} kcal/couvert
      </span>
    {/if}

    {#if hasKcal && hasPrice}
      <span aria-hidden="true">·</span>
    {/if}

    {#if hasTotal}
      <span data-role="estimates-banner-total" aria-live="polite">
        ≈ {formatCostTotal(totalMedian)} pour {servings} couvert{servings > 1
          ? "s"
          : ""}
      </span>
    {/if}

    {#if (hasKcal || hasTotal) && hasPerCover}
      <span aria-hidden="true">·</span>
    {/if}

    {#if hasPerCover}
      <span data-role="estimates-banner-per-cover">
        {formatCostPerCover(perCover)}/couvert
      </span>
    {/if}

    {#if quality === "organic" && hasPrice}
      <span
        class="badge badge-soft badge-success badge-sm"
        data-role="estimates-banner-bio">bio</span
      >
    {/if}

    {#if hasKcal || hasPrice}
      <span aria-hidden="true">·</span>
    {/if}

    <a
      href="#recipe-estimates"
      class="link link-primary print:hidden"
      onclick={(event) => scrollToAnchor("recipe-estimates", event)}
      data-role="estimates-banner-link">Voir le détail</a
    >
  </div>
{/if}
