<script lang="ts">
  /**
   * Sonde du bandeau d'estimations pour le test de câblage de la fiche.
   *
   * Le rendu du bandeau est couvert par `EstimateBanner.test.ts` ; ici on
   * n'épingle que sa présence, sa place dans la carte et les valeurs de
   * couplage (couverts, qualité, chargement) reçues de la page.
   */
  import type {
    NutritionEstimate,
    PriceQuality,
    PriceQualityEstimate,
  } from "$lib/types/ingredient-estimates";

  interface Props {
    nutrition: NutritionEstimate | null;
    activePrice: PriceQualityEstimate | null;
    total: {
      median: number | null;
      p10: number | null;
      p90: number | null;
    } | null;
    quality: PriceQuality;
    loading: boolean;
    servings: number;
  }

  let { nutrition, quality, loading, servings }: Props = $props();
</script>

<div
  data-role="estimates-banner-stub"
  data-quality={quality}
  data-loading={loading ? "true" : "false"}
  data-servings={servings}
  data-has-nutrition={nutrition ? "true" : "false"}
></div>
