<script lang="ts">
  /**
   * Volet coût de la section « Nutrition et coût ».
   *
   * Présentationnel : reçoit un `PriceEstimate` déjà calculé et les totaux des
   * deux qualités pour les couverts courants. Aucune qualité n'est « active » :
   * une bande de fiabilité porte, par qualité, la confiance et la couverture
   * (ingrédients comptabilisés, non comptabilisés nommés) ; les deux cartes
   * alignées affichent chacune la médiane et l'intervalle bas &lt; haut, pour le
   * coût total et pour le coût par couvert. Aucune lettre de grade, aucun
   * compteur de relevés, de produits ou de magasins.
   */
  import { Leaf } from "@lucide/svelte";
  import type {
    CostTotals,
    CostTotalsByQuality,
    EstimateConfidence,
    PriceEstimate as PriceEstimateData,
    PriceQuality,
    PriceQualityEstimate,
  } from "$lib/types/ingredient-estimates";
  import {
    confidenceLabel,
    formatCostPerCover,
    formatCostTotal,
    formatQuantity,
    formatSnapshotDate,
    formatUnitPrice,
    missingReasonLabel,
    priceQualityLabel,
  } from "$lib/recipes/recipe-estimates-format";

  interface Props {
    estimate: PriceEstimateData;
    /** Totaux par qualité pour les couverts courants ; `null` sans prix. */
    totals: CostTotalsByQuality | null;
    /** Couverts courants : le bloc total est établi pour ce nombre. */
    servings: number;
  }

  let { estimate, totals, servings }: Props = $props();

  const QUALITIES: PriceQuality[] = ["conventional", "organic"];

  const snapshot = $derived(formatSnapshotDate(estimate.snapshotDate));

  // Liste « au goût » indépendante de la qualité : les deux qualités portent la
  // même liste, on l'affiche une seule fois.
  const unquantifiedNames = $derived(
    estimate.byQuality.conventional.unquantified
      .map((item) => item.name)
      .join(", "),
  );

  function isOrganic(quality: PriceQuality): boolean {
    return quality === "organic";
  }

  function dotsFor(confidence: EstimateConfidence | null): number {
    if (confidence === "haute") return 3;
    if (confidence === "moyenne") return 2;
    if (confidence === "basse") return 1;
    return 0;
  }

  function missingNamesOf(value: PriceQualityEstimate): string {
    return value.missing.map((item) => item.name).join(", ");
  }

  function rangeOf(
    value: CostTotals | undefined,
  ): { p10: number; p90: number } | null {
    if (!value || value.p10 === null || value.p90 === null) return null;
    return { p10: value.p10, p90: value.p90 };
  }

  function perCoverRangeOf(
    value: PriceQualityEstimate,
  ): { p10: number; p90: number } | null {
    if (value.p10PerCover === null || value.p90PerCover === null) return null;
    return { p10: value.p10PerCover, p90: value.p90PerCover };
  }

  function totalRangeText(
    range: { p10: number; p90: number } | null,
  ): string | null {
    if (!range) return null;
    return `${formatCostTotal(range.p10)} < ${formatCostTotal(range.p90)}`;
  }

  function perCoverRangeText(
    range: { p10: number; p90: number } | null,
  ): string | null {
    if (!range) return null;
    return `${formatCostPerCover(range.p10)} < ${formatCostPerCover(range.p90)}`;
  }
</script>

<!-- Ligne qualité partagée par les deux cartes : mêmes classes, donc mêmes
     hauteurs de ligne, alignement garanti entre « coût pour N couverts » et
     « coût par couvert ». -->
{#snippet qualityLine(
  quality: PriceQuality,
  median: string,
  range: string | null,
  role: string,
)}
  <div data-role="{role}-line-{quality}" data-quality={quality}>
    <dt class="flex items-center gap-1 text-sm font-medium">
      {#if isOrganic(quality)}
        <Leaf class="size-3.5 shrink-0" aria-hidden="true" />
      {/if}
      {priceQualityLabel(quality)}
    </dt>
    <dd
      class="mt-0.5 flex flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums"
    >
      <span class="text-xl font-semibold" data-role="{role}-median-{quality}">
        {median}
      </span>
      {#if range}
        <span
          class="text-base-content/70 text-sm"
          data-role="{role}-range-{quality}"
        >
          {range}
        </span>
      {/if}
    </dd>
  </div>
{/snippet}

<div class="min-w-0" data-role="price-estimate">
  <h4 class="text-sm font-semibold">Coût de la recette</h4>

  <!-- Fiabilité par qualité : attribut de la qualité, pas d'une carte, donc
       au-dessus des deux cartes. -->
  <div
    class="mt-2 flex flex-wrap gap-x-6 gap-y-2"
    data-role="price-confidence-band"
  >
    {#each QUALITIES as quality (quality)}
      {@const qualityEstimate = estimate.byQuality[quality]}
      {@const confidence = confidenceLabel(qualityEstimate.confidence)}
      <div
        data-role="price-status-{quality}"
        data-confidence={qualityEstimate.confidence ?? "none"}
      >
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span class="flex items-center gap-1 font-medium">
            {#if isOrganic(quality)}
              <Leaf class="size-3.5 shrink-0" aria-hidden="true" />
            {/if}
            {priceQualityLabel(quality)}
          </span>
          {#if confidence}
            <span
              class="flex items-center gap-1"
              data-role="price-confidence-{quality}"
              data-confidence={qualityEstimate.confidence ?? "none"}
            >
              <span class="inline-flex items-center gap-0.5" aria-hidden="true">
                {#each [1, 2, 3] as dot (dot)}
                  <span
                    class="size-1.5 rounded-full {dot <=
                    dotsFor(qualityEstimate.confidence)
                      ? 'bg-base-content'
                      : 'bg-base-content/20'}"
                  ></span>
                {/each}
              </span>
              <span>Confiance : {confidence}</span>
            </span>
          {/if}
          <span
            class="text-base-content/70 text-xs"
            data-role="price-coverage-{quality}"
          >
            {qualityEstimate.includedCount} sur {qualityEstimate.countableCount}
            comptabilisés
          </span>
        </div>
        {#if qualityEstimate.missing.length > 0}
          <p
            class="text-base-content/70 mt-0.5 text-xs"
            data-role="price-missing-{quality}"
          >
            Non comptabilisés : {missingNamesOf(qualityEstimate)}
          </p>
        {/if}
      </div>
    {/each}
  </div>

  <div class="mt-3 grid gap-3 sm:grid-cols-2">
    <section class="bg-base-200 rounded-box p-3" data-role="price-total">
      <h5 class="text-base-content/70 text-sm">
        Coût pour {servings} couvert{servings > 1 ? "s" : ""}
      </h5>
      <dl class="mt-2 space-y-3">
        {#each QUALITIES as quality (quality)}
          {@const qualityTotals = totals?.[quality]}
          {@render qualityLine(
            quality,
            formatCostTotal(qualityTotals?.median ?? null),
            totalRangeText(rangeOf(qualityTotals)),
            "price-total",
          )}
        {/each}
      </dl>
    </section>

    <section class="bg-base-200 rounded-box p-3" data-role="price-per-cover">
      <h5 class="text-base-content/70 text-sm">Coût par couvert</h5>
      <dl class="mt-2 space-y-3">
        {#each QUALITIES as quality (quality)}
          {@const qualityEstimate = estimate.byQuality[quality]}
          {@render qualityLine(
            quality,
            formatCostPerCover(qualityEstimate.medianPerCover),
            perCoverRangeText(perCoverRangeOf(qualityEstimate)),
            "price-per-cover",
          )}
        {/each}
      </dl>
    </section>
  </div>

  <details class="bg-base-200 rounded-box mt-3 p-3" data-role="price-details">
    <summary class="cursor-pointer text-sm font-medium">
      Détail par ingrédient
    </summary>

    <div class="mt-2 overflow-x-auto">
      <table class="table-sm table">
        <thead>
          <tr>
            <th scope="col" class="pl-0">Ingrédient</th>
            {#each QUALITIES as quality (quality)}
              <th scope="col" data-quality={quality} class="text-right">
                <span class="inline-flex items-center gap-1">
                  {#if isOrganic(quality)}
                    <Leaf class="size-3.5 shrink-0" aria-hidden="true" />
                  {/if}
                  {priceQualityLabel(quality)}
                </span>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          <!-- Une recette peut répéter un ingrédient : le ref ne suffit pas comme clé. -->
          {#each estimate.lines as line, index (index)}
            <tr>
              <th scope="row" class="pl-0 font-normal">
                <span class="font-medium">{line.name}</span>
                <span class="text-base-content/60 ml-1 text-xs">
                  {formatQuantity(line.quantity)}
                  {line.unit}
                </span>
              </th>
              {#each QUALITIES as quality (quality)}
                {@const value = line.byQuality[quality]}
                {@const reason = line.missingReason[quality]}
                <td
                  class="text-right"
                  data-quality={quality}
                  data-role="price-line-{quality}"
                >
                  {#if value}
                    <span class="block font-medium tabular-nums">
                      {formatCostTotal(value.cost)}
                    </span>
                    <span
                      class="text-base-content/70 block text-xs tabular-nums"
                    >
                      {formatUnitPrice(value.unitPrice, value.pricePer)}
                    </span>
                  {:else}
                    <span class="tabular-nums">—</span>
                    {#if reason}
                      <span class="text-base-content/60 block text-xs">
                        {missingReasonLabel(reason)}
                      </span>
                    {/if}
                  {/if}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <p class="text-base-content/60 mt-2 text-sm">
      Estimations de prix pour la quantité utilisée, pas le prix d'achat du
      format.
    </p>

    {#if unquantifiedNames}
      <p
        class="text-base-content/70 mt-2 text-sm"
        data-role="price-unquantified"
      >
        Au goût, non chiffré par nature : {unquantifiedNames}
      </p>
    {/if}

    {#each QUALITIES as quality (quality)}
      {@const qualityEstimate = estimate.byQuality[quality]}
      {#if qualityEstimate.missing.length > 0}
        <p
          class="text-base-content/70 mt-1 text-sm"
          data-role="price-missing-details-{quality}"
        >
          Non comptabilisés en {priceQualityLabel(quality)} : {qualityEstimate.missing
            .map((item) => `${item.name} (${missingReasonLabel(item.reason)})`)
            .join(", ")}
        </p>
      {/if}
    {/each}
  </details>

  <p class="text-base-content/60 mt-3 text-xs" data-role="price-attribution">
    Prix estimés à partir d'Open Prices (ODbL){#if snapshot}, snapshot du
      {snapshot}{/if} — France, {estimate.currency}.
  </p>
</div>
