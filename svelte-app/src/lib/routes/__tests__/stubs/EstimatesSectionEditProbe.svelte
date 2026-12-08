<script lang="ts">
  /**
   * Sonde de la section « Nutrition et coût » dans l'éditeur.
   *
   * Elle pose l'ancre `recipe-estimates` (le lien d'en-tête la cherche par
   * `id`) et rend les deux snippets que la page fournit : l'action de
   * génération et l'état vide. Elle expose les valeurs de couplage — couverts
   * figés, péremption — sans rendre les volets : leur contenu est couvert par
   * `RecipeEstimatesSection.test.ts`.
   */
  import type { Snippet } from "svelte";

  interface Props {
    nutrition?: unknown;
    price?: unknown;
    loading?: boolean;
    refreshing?: boolean;
    nutritionError?: boolean;
    priceError?: boolean;
    totals?: unknown;
    onRetry?: () => void;
    servings?: number;
    headerAction?: Snippet;
    emptyState?: Snippet;
    stale?: boolean;
    description?: string;
  }

  let {
    onRetry,
    servings = 0,
    headerAction,
    emptyState,
    stale = false,
  }: Props = $props();
</script>

<section
  id="recipe-estimates"
  data-role="estimates-section-stub"
  data-servings={servings}
  data-stale={stale ? "true" : "false"}
>
  <div data-role="estimates-header-stub">{@render headerAction?.()}</div>
  <div data-role="estimates-empty-stub">{@render emptyState?.()}</div>
  <button
    type="button"
    data-role="estimates-section-retry-stub"
    onclick={() => onRetry?.()}>réessayer</button
  >
</section>
