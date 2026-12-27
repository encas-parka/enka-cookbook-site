<script lang="ts">
  import type { RecipeIngredient } from "$lib/types/recipes.types";
  import { ingredientIdentityKey } from "$lib/recipes/recipe-diff";
  import { scaleAndFormatIngredient } from "$lib/utils/QuantityFormatter";
  import { getProductTypeInfo } from "$lib/utils/products-display";
  import { TriangleAlert } from "@lucide/svelte";
  import { SvelteMap } from "svelte/reactivity";
  import Fieldset from "../ui/Fieldset.svelte";

  interface Props {
    ingredients: RecipeIngredient[];
    servings: number;
    defaultServings: number;
    /** Liste posée sur la carte recette : ses fieldsets prennent `shadow-sm`. */
    shadow?: boolean;
    /**
     * Identités d'ingrédients à signaler (comparaison d'historique) : rendu
     * jaune pâle et mention lue par les lecteurs d'écran.
     */
    highlightedKeys?: ReadonlySet<string>;
    /**
     * Identités remplacées aux courses (fusion de produits de la liste de
     * courses) : rendu bleu pâle, distinct du jaune des lignes signalées
     * ci-dessus, qui prime en cas de recouvrement.
     */
    mergedKeys?: ReadonlySet<string>;
  }

  let {
    ingredients,
    servings,
    defaultServings,
    shadow = false,
    highlightedKeys = undefined,
    mergedKeys = undefined,
  }: Props = $props();

  // Calculer le facteur de scaling
  const scaleFactor = $derived(servings / defaultServings);

  // Grouper les ingrédients par type
  const groupedIngredients = $derived.by(() => {
    const groups = new Map<string, RecipeIngredient[]>();

    ingredients.forEach((ingredient) => {
      const type = ingredient.type || "Autres";
      if (!groups.has(type)) {
        groups.set(type, []);
      }
      groups.get(type)!.push(ingredient);
    });

    return groups;
  });

  // Fonction pour scaler un ingrédient
  function getScaledIngredient(ingredient: RecipeIngredient) {
    // Scaler les quantités originales
    const scaledOriginal = scaleAndFormatIngredient(
      ingredient.originalQuantity,
      ingredient.originalUnit,
      scaleFactor,
    );

    // Scaler les quantités normalisées
    const scaledNormalized = scaleAndFormatIngredient(
      ingredient.normalizedQuantity,
      ingredient.normalizedUnit,
      scaleFactor,
    );

    return {
      ...ingredient,
      originalDisplayQuantity: scaledOriginal.formattedNumber,
      originalDisplayUnit: scaledOriginal.unit,
      normalizedDisplayQuantity: scaledNormalized.formattedNumber,
      normalizedDisplayUnit: scaledNormalized.unit,
      // Vérifier si les quantités sont différentes après scaling
      hasDifferentQuantities:
        scaledOriginal.formattedNumber !== scaledNormalized.formattedNumber ||
        scaledOriginal.unit !== scaledNormalized.unit,
    };
  }
</script>

<div class="print-xs mb-10 space-y-6 print:space-y-2">
  {#each [...groupedIngredients] as [type, items] (type)}
    {const typeInfo = $derived(getProductTypeInfo(type))}
    <Fieldset
      bgClass="bg-base-100"
      legend={typeInfo.displayName}
      iconComponent={typeInfo.icon}
      legendFont="font-light"
      legendSize="text-sm"
      {shadow}
    >
      <ul class="print-xs space-y-2 print:space-y-1">
        {#each items as ingredient, index (index)}
          {const scaled = $derived(getScaledIngredient(ingredient))}
          {const highlighted = $derived(
            highlightedKeys?.has(ingredientIdentityKey(ingredient)) ?? false,
          )}
          {const merged = $derived(
            !highlighted &&
              (mergedKeys?.has(ingredientIdentityKey(ingredient)) ?? false),
          )}
          <!-- Ligne en flex : en impression, app.css neutralise `.grid` en block
               (docs/ui-conventions.md § Impression). -->
          <li
            class="mb-0.5 flex items-baseline gap-x-2 text-sm {highlighted
              ? 'bg-warning/15 rounded px-1'
              : merged
                ? 'bg-info/15 rounded px-1'
                : ''}"
            data-highlighted={highlighted ? "true" : undefined}
            data-merged={merged ? "true" : undefined}
          >
            {#if highlighted}
              <span class="sr-only">Différent de la version actuelle.</span>
            {:else if merged}
              <span class="sr-only">Remplacé aux courses.</span>
            {/if}
            <!-- Nom de l'ingrédient avec allergène -->
            <span
              class="print-xs min-w-0 truncate font-medium"
              title={ingredient.name}
            >
              {ingredient.name} :
              {#if ingredient.allergens && ingredient.allergens.length > 0}
                <span class="ml-1 inline-flex align-middle print:hidden">
                  <TriangleAlert class="print-xs h-4 w-4 opacity-70 " />
                </span>
              {/if}
            </span>

            <!-- Quantités et commentaire -->
            <div class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1">
              <span>
                <span class="print-xs tabular-nums"
                  >{scaled.originalDisplayQuantity}</span
                >
                <span class="ml-1">{scaled.originalDisplayUnit}</span>
                {#if scaled.hasDifferentQuantities}
                  <span class="print-xs text-base-content/70 ml-1">
                    ({scaled.normalizedDisplayQuantity}
                    {scaled.normalizedDisplayUnit})
                  </span>
                {/if}
              </span>

              {#if ingredient.comment}
                <span
                  class="display:text-sm print-xxs text-base-content/70 before:mx-1"
                >
                  ({ingredient.comment})
                </span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </Fieldset>
  {/each}

  <div class="print-xs text-base-content/60 flex items-center gap-1 text-sm">
    <TriangleAlert class="h-4 w-4" />
    <span>→ Allergènes</span>
  </div>
</div>
