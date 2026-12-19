<script lang="ts">
  import {
    CookingPot,
    Package,
    Sun,
    Moon,
    Cloud,
    UtensilsCrossed,
    Utensils,
    Pin,
  } from "@lucide/svelte";
  import OverrideManager from "./OverrideManager.svelte";
  import MergeManager from "./MergeManager.svelte";
  import type { ProductModalStateType } from "$lib/types/store.types.js";
  import {
    extractTime,
    formatDateWdDayMonthShort,
  } from "$lib/utils/date-helpers.js";
  import { getTimeIcon } from "$lib/utils/dateRange.js";
  import { formatSingleQuantity } from "$lib/utils/QuantityFormatter.js";
  import { navigate } from "$lib/router";
  import { tick } from "svelte";

  interface Props {
    modalState: ProductModalStateType;
    isArchiveMode: boolean;
    onClose?: () => void;
  }

  let { modalState, isArchiveMode, onClose }: Props = $props();

  // Données dérivées du store
  const recipes = $derived(modalState.recipes);

  // Formate la quantité pour une recette (déjà scalée dans productEnrichment)
  function getRecipeQty(quantity: number, unit: string): string {
    // Selon l'interface RecipeOccurrence, qEq et uEq sont toujours définis et sont des nombres/string

    if (!quantity || !unit) return "-";

    // Les quantités sont déjà scalées dans productEnrichment selon le nombre de plates
    // formatSingleQuantity appliquera automatiquement la conversion d'unités si nécessaire
    return formatSingleQuantity(quantity, unit);
  }
</script>

<!-- Section Override Manager -->
<OverrideManager {modalState} {isArchiveMode} />

<!-- Section Fusion de produits (source / cible / recherche de cible) -->
<MergeManager {modalState} {isArchiveMode} {onClose} />

<div class="space-y-6">
  <div></div>
  <h3 class="flex items-center gap-2 text-lg font-semibold">
    <CookingPot class="h-5 w-5" />
    Recettes utilisant ce produit
  </h3>

  {#if recipes.length === 0}
    <div class="py-8 text-center opacity-50">
      <Package class="mx-auto mb-2 h-12 w-12" />
      <p>Aucune recette trouvée pour ce produit</p>
    </div>
  {:else}
    <div class="mt-4 space-y-3">
      {#each recipes as recipe, index (index)}
        {const q_u = $derived(getRecipeQty(recipe.q, recipe.u))}
        {const q_uEq = $derived(getRecipeQty(recipe.qEq, recipe.uEq))}
        <div class="card bg-base-100 shadow-sm">
          <div class="card-body p-3">
            <div
              class="flex flex-wrap items-center justify-between gap-2 gap-y-3"
            >
              <!-- Nom de la recette + icône date -->
              <div class="flex items-start gap-4">
                {#if recipe.id}
                  {const recipeId = $derived(recipe.id)}
                  {const mealDate = $derived(
                    recipe.dateTimeService || "undated",
                  )}
                  <button
                    class="link text-primary link-hover text-base text-wrap"
                    onclick={async () => {
                      const eventId = modalState.product?.mainId;
                      if (!eventId) return;
                      // Fermer le modal AVANT de naviguer pour que le scroll lock
                      // CSS (DaisyUI :root:has(.modal-open)) soit retiré du DOM
                      onClose?.();
                      await tick();
                      navigate(`/event/${eventId}/recipes`, {
                        search: { recipe: recipeId, meal: mealDate },
                        scrollToTop: false,
                      });
                    }}>{recipe.r}</button
                  >
                {:else}
                  <span class="text-primary text-base text-wrap"
                    >{recipe.r}</span
                  >
                {/if}

                <div
                  class="flex min-w-fit items-center gap-1 text-base font-medium"
                >
                  {#if recipe.date}
                    {formatDateWdDayMonthShort(recipe.date)} - {extractTime(
                      recipe.date,
                    )}
                    {#if getTimeIcon(recipe.dateTimeService) === "sun"}
                      <Sun class="h-4 w-4 text-amber-500" />
                    {:else if getTimeIcon(recipe.dateTimeService) === "moon"}
                      <Moon class="h-4 w-4 text-indigo-500" />
                    {:else if getTimeIcon(recipe.dateTimeService) === "cloud"}
                      <Cloud class="h-4 w-4 text-sky-500" />
                    {/if}
                  {:else}
                    <Pin class="h-4 w-4" />
                    <span>Mise de côté</span>
                  {/if}
                </div>
              </div>

              <!-- Couverts + quantités -->
              <div class="ms-auto flex flex-wrap items-center gap-4">
                {#if recipe.sourceProductName}
                  <span class="badge badge-soft badge-sm badge-warning gap-1">
                    {recipe.sourceProductName}
                  </span>
                {/if}
                <span class="badge badge-soft gap-1">
                  <Utensils class=" me-1 h-3 w-3 stroke-2" />
                  {recipe.a || 0} c.
                </span>
                <span class="text-base font-medium"
                  >{getRecipeQty(recipe.qEq, recipe.uEq)}</span
                >

                {#if q_u !== q_uEq}
                  <span class="text-base-content/70">
                    ({getRecipeQty(recipe.q, recipe.u)})
                  </span>
                {/if}
              </div>
            </div>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
