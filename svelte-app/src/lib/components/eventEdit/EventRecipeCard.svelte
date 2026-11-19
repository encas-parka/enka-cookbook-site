<script lang="ts">
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import { scaleAndFormatIngredient } from "$lib/utils/QuantityFormatter";
  import {
    extractDate,
    extractTime,
    formatDateWdDayMonthShort,
  } from "$lib/utils/date-helpers";
  import RecipeIngredientsList from "$lib/components/recipes/RecipeIngredientsList.svelte";
  import RecipePreparation from "$lib/components/recipes/RecipePreparation.svelte";
  import RecipeRegimeBadges from "$lib/components/recipes/RecipeRegimeBadges.svelte";
  import { recipeEditHref, recipeHref } from "$lib/recipes/recipe-links";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import {
    Utensils,
    Calendar,
    ChefHat,
    Users,
    GitBranch,
    PencilLine,
  } from "@lucide/svelte";
  import {
    getTypeDisplay,
    getRecipeTypeColor,
    getTypeLabel,
  } from "$lib/utils/recipeUtils";

  interface Props {
    recipe: RecipeForDisplay;
    meal?: any;
    mealRecipe?: any;
    totalGuests?: number;
    /** Événement d'origine : porte le contexte de retour des liens. */
    eventId?: string;
    /** Droit d'édition dérivé par l'appelant (`canEditRecipe`). */
    canEdit?: boolean;
    /** Ouvre le flux de version d'event pour une recette non éditable. */
    onForkRequest?: (recipe: RecipeForDisplay) => void;
  }

  let {
    recipe,
    meal,
    mealRecipe,
    totalGuests = 0,
    eventId = undefined,
    canEdit = false,
    onForkRequest = undefined,
  }: Props = $props();

  const recipeHrefValue = $derived(recipeHref(recipe.id, eventId));
  const editHref = $derived(recipeEditHref(recipe.id, eventId));
  const displayName = $derived(recipeDisplayName(recipe));

  // Calculer le facteur d'échelle pour les quantités
  const scaleFactor = $derived.by(() => {
    if (!mealRecipe || !recipe.plate) return 1;
    return mealRecipe.plates / recipe.plate;
  });

  // Informations sur le repas
  const mealDate = $derived.by(() => {
    if (!meal?.date) return null;
    return extractDate(meal.date);
  });

  const mealTime = $derived.by(() => {
    if (!meal?.date) return null;
    return extractTime(meal.date);
  });

  const mealTimeLabel = $derived.by(() => {
    if (!mealTime) return "";
    switch (mealTime) {
      case "matin":
        return "Matin";
      case "midi":
        return "Midi";
      case "soir":
        return "Soir";
      default:
        return "";
    }
  });

  // Type de repas pour cette recette dans l'événement
  const recipeTypeInEvent = $derived.by(() => {
    if (!mealRecipe?.typeR) return recipe.typeR;
    return mealRecipe.typeR;
  });

  // Nombre de couverts pour cette recette dans l'événement
  const recipePlates = $derived.by(() => {
    return mealRecipe?.plates || recipe.plate;
  });

  // Formatteur pour les couverts
  function formatPlates(plates: number): string {
    if (plates === 1) return "1 couvert";
    return `${plates} couverts`;
  }

  // Date formatée pour l'affichage
  const formattedDate = $derived.by(() => {
    if (!mealDate) return "";
    return formatDateWdDayMonthShort(mealDate);
  });

  // Récupérer l'affichage avec la priorité : catégorie > type
  const typeDisplay = $derived(
    getTypeDisplay(recipe.typeR, recipe.categories || undefined),
  );
</script>

<div
  id="recipe-{recipe.id}"
  class="card border-base-300 bg-base-100 border shadow-lg print:border-none print:shadow-none"
>
  <div class="card-body p-2 md:p-6">
    <!-- En-tête de la carte -->
    <div class="border-base-300 mb-4 border-b pb-4">
      <div
        class="flex flex-wrap items-baseline justify-between gap-4 print:gap-1"
      >
        <div class="flex min-w-3/5 flex-1 gap-2">
          <svg class="size-6 shrink-0">
            <use href={`/icons/sprite.svg#${typeDisplay.iconId}`} />
          </svg>
          <a
            class="hover:text-primary text-xl font-bold hover:underline"
            href={recipeHrefValue}
            aria-label="Ouvrir la recette {displayName}"
          >
            {displayName}
          </a>
        </div>

        <div class="ms-auto flex flex-wrap items-center justify-end gap-4">
          <div class="flex items-center gap-1 print:hidden">
            {#if canEdit}
              <a
                class="btn btn-ghost btn-sm gap-1"
                href={editHref}
                aria-label="Modifier la recette"
              >
                <PencilLine class="size-4" aria-hidden="true" />
                <span class="hidden sm:inline">Modifier</span>
              </a>
            {:else if onForkRequest}
              <button
                class="btn btn-ghost btn-sm gap-1"
                onclick={() => onForkRequest?.(recipe)}
                aria-label="Créer une version pour cet événement"
              >
                <GitBranch class="size-4" aria-hidden="true" />
                <span class="hidden sm:inline">Créer une version</span>
              </button>
            {/if}
          </div>

          {#if formattedDate}
            <div
              class="text-base-content/80 flex items-center gap-2 text-base font-bold"
            >
              <Calendar class="h-4 w-4" />
              <span>{formattedDate}</span>
              {#if mealTimeLabel}
                <span class="">{mealTimeLabel}</span>
              {/if}
            </div>
          {/if}

          {#if recipeTypeInEvent}
            <div
              class="badge text-base-content/80 font-medium {getRecipeTypeColor(
                recipeTypeInEvent,
              )}"
            >
              {getTypeLabel(recipeTypeInEvent)}
            </div>
          {/if}

          <!-- Badges de régimes -->
          <div class="shrink-0">
            {#if recipe.regime}
              <RecipeRegimeBadges
                regimes={recipe.regime}
                iconOnly={true}
                colorClass={"success"}
              />
            {/if}
          </div>
        </div>
      </div>

      <!-- Informations supplémentaires -->
      <div
        class=" flex flex-wrap items-center gap-4 pt-4 print:gap-2 print:pt-0"
      >
        <div class="text-base-content/80 flex items-center gap-2 py-2 text-lg">
          <Users class="h-4 w-4" />
          <span data-count="plates">{formatPlates(recipePlates)}</span>
        </div>
        <div class="flex flex-wrap gap-1">
          {#if recipe.serveHot}
            <span class="badge badge-soft badge-sm badge-error"
              >Servir Chaud</span
            >
          {:else}
            <span class="badge badge-soft badge-sm badge-info"
              >Servir Froid</span
            >
          {/if}

          {#if recipe.cuisson}
            <span class="badge badge-soft badge-sm badge-warning"
              >Avec Cuisson</span
            >
          {:else}
            <span class="badge badge-soft badge-sm badge-success"
              >Sans Cuisson</span
            >
          {/if}
        </div>

        {#if recipe.materiel && recipe.materiel.length > 0}
          <div class="flex flex-wrap gap-1">
            {#each recipe.materiel as item (item)}
              <span class="badge badge-ghost badge-sm">{item}</span>
            {/each}
          </div>
        {/if}
      </div>

      <!-- Description quantité -->
      {#if recipe.quantite_desc}
        <div class="pt-3 print:pt-1">
          <p class="text-base-content/70 text-end text-sm italic">
            {recipe.quantite_desc}
          </p>
        </div>
      {/if}
    </div>

    <!-- Grille principale : Ingrédients + Préparation -->
    <div class=" gap-6 md:flex print:flex">
      <!-- Colonne gauche : Ingrédients -->
      <div class="w-full space-y-4 md:w-1/3 print:w-2/6">
        <RecipeIngredientsList
          ingredients={recipe.ingredients}
          servings={recipePlates}
          defaultServings={recipe.plate ?? 1}
        />
      </div>

      <!-- Colonne droite : Préparation -->
      <div class="flex-1 space-y-4 print:w-4/6">
        <RecipePreparation
          preparation={recipe.preparation ?? ""}
          preparation24h={recipe.preparation24h || undefined}
          astuces={recipe.astuces || []}
        />
      </div>
    </div>
  </div>
</div>

<style>
  /* Optimisation mobile */
  @media (max-width: 1024px) {
    .card-body {
      padding: 1rem;
    }

    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>
