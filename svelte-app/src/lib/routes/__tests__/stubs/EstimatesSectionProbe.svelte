<script lang="ts">
  /**
   * Sonde de la section « Nutrition et coût » pour le test de câblage.
   *
   * Elle pose l'ancre `recipe-estimates` comme la vraie section (le rail la
   * cherche par `id`), expose les totaux reçus des deux qualités et un bouton
   * de réessai. Son rendu complet est couvert par
   * `RecipeEstimatesSection.test.ts`.
   */
  import type {
    CostTotalsByQuality,
    NutritionEstimate,
    PriceEstimate,
  } from "$lib/types/ingredient-estimates";

  interface Props {
    nutrition: NutritionEstimate | null;
    price: PriceEstimate | null;
    loading: boolean;
    refreshing: boolean;
    nutritionError: boolean;
    priceError: boolean;
    totals: CostTotalsByQuality | null;
    onRetry?: () => void;
    servings: number;
  }

  let { totals, servings, onRetry }: Props = $props();
</script>

<section
  id="recipe-estimates"
  data-role="estimates-section-stub"
  data-servings={servings}
  data-total-conventional={totals?.conventional.median ?? ""}
  data-total-organic={totals?.organic.median ?? ""}
>
  <button
    type="button"
    data-role="estimates-section-retry-stub"
    onclick={() => onRetry?.()}>réessayer</button
  >
</section>
