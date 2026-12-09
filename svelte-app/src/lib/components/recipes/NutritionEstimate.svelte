<script lang="ts">
  /**
   * Volet nutrition de la section « Nutrition et coût ».
   *
   * Présentationnel : reçoit un `NutritionEstimate` déjà calculé. Tout est
   * affiché directement, sans repli : énergie par couvert, les sept autres
   * valeurs, le sel, la couverture, les non-comptés et l'attribution. Aucun
   * indicateur de confiance ici : la couverture et les `≥` suffisent.
   */
  import type {
    NutritionEstimate as NutritionEstimateData,
    NutritionValues,
  } from "$lib/types/ingredient-estimates";
  import {
    formatGrams,
    formatKcal,
    ingredientWord,
    missingReasonLabel,
  } from "$lib/recipes/recipe-estimates-format";

  interface Props {
    estimate: NutritionEstimateData;
  }

  let { estimate }: Props = $props();

  interface Row {
    key: Exclude<keyof NutritionValues, "energyKcal">;
    label: string;
  }

  // L'énergie reste l'entrée principale au-dessus ; la grille porte les sept
  // autres valeurs, toutes visibles d'emblée.
  const VALUE_ROWS: Row[] = [
    { key: "proteinG", label: "Protéines" },
    { key: "carbohydrateG", label: "Glucides" },
    { key: "sugarsG", label: "Sucres" },
    { key: "fatG", label: "Lipides" },
    { key: "saturatedFatG", label: "Acides gras saturés" },
    { key: "fiberG", label: "Fibres" },
    { key: "saltG", label: "Sel" },
  ];

  const energy = $derived(estimate.values.energyKcal);

  const hasPartialValue = $derived(
    (energy.partial && energy.perCover !== null) ||
      VALUE_ROWS.some((row) => {
        const measure = estimate.values[row.key];
        return measure.partial && measure.perCover !== null;
      }),
  );

  const unquantifiedNames = $derived(
    estimate.unquantified.map((item) => item.name).join(", "),
  );

  function valueText(row: Row): string {
    const measure = estimate.values[row.key];
    if (measure.perCover === null) return "— non renseigné";
    return `${measure.partial ? "≥ " : ""}${formatGrams(measure.perCover)} g`;
  }
</script>

<div class="min-w-0" data-role="nutrition-estimate">
  <h4 class="text-sm font-semibold">Valeurs nutritionnelles</h4>

  <p class="mt-2 flex flex-wrap items-baseline gap-x-2">
    <span
      class="text-xl font-semibold tabular-nums"
      data-role="nutrition-energy"
    >
      {formatKcal(energy.perCover, energy.partial ? "at-least" : "approx")}
    </span>
    <span class="text-base-content/70 text-sm">kcal / couvert</span>
  </p>

  <dl
    class="my-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm"
    data-role="nutrition-values"
  >
    {#each VALUE_ROWS as row (row.key)}
      <div class="flex items-baseline justify-between gap-2">
        <dt class="text-base-content/70">{row.label}</dt>
        <dd
          class="text-right font-medium tabular-nums"
          data-role="nutrition-value-{row.key}"
        >
          {valueText(row)}
        </dd>
      </div>
    {/each}
  </dl>

  {#if hasPartialValue}
    <p
      class="text-base-content/70 mt-1 text-sm"
      data-role="nutrition-partial-note"
    >
      ≥ valeur minimale : donnée absente pour un ingrédient
    </p>
  {/if}

  <p class="text-base-content/70 mt-1 text-sm" data-role="nutrition-salt-note">
    Le sel ajouté en cuisson n'est pas compté.
  </p>

  <p class="text-base-content/70 mt-1 text-sm" data-role="nutrition-coverage">
    {estimate.includedCount}
    {ingredientWord(estimate.includedCount)}
    sur {estimate.countableCount} pris en compte
  </p>

  {#if estimate.missing.length > 0}
    <div class="mt-3 text-sm" data-role="nutrition-missing">
      <p class="font-medium">Non comptés</p>
      <ul class="text-base-content/70 list-disc pl-5">
        <!-- Une recette peut répéter un ingrédient : le ref ne suffit pas comme clé. -->
        {#each estimate.missing as item, index (index)}
          <li>
            {item.name}
            <span class="text-base-content/60">
              ({missingReasonLabel(item.reason)})
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if estimate.unquantified.length > 0}
    <p
      class="text-base-content/70 mt-2 text-sm"
      data-role="nutrition-unquantified"
    >
      Au goût, non chiffré par nature : {unquantifiedNames}
    </p>
  {/if}

  <p
    class="text-base-content/60 mt-3 text-xs"
    data-role="nutrition-attribution"
  >
    Valeurs issues de la table CIQUAL (ANSES, CC-BY-4.0) et d'Open Food Facts
    (ODbL).
  </p>
</div>
