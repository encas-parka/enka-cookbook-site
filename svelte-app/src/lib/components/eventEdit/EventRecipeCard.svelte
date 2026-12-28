<script lang="ts">
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import type { EventMeal, EventMealRecipe } from "$lib/types/events.d";
  import { applyMealIngredientAdjustments } from "$lib/recipes/meal-adjustments";
  import { ingredientIdentityKey } from "$lib/recipes/recipe-diff";
  import {
    recipeBasePlate,
    recipeOccurrencePlates,
  } from "$lib/recipes/recipe-occurrence";
  import { exportRecipeOccurrenceToMarkdown } from "$lib/utils/recipe-markdown-export";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import {
    extractDate,
    extractTime,
    formatDateRelative,
    formatDateWdDayMonthShort,
  } from "$lib/utils/date-helpers";
  import RecipeIngredientsList from "$lib/components/recipes/RecipeIngredientsList.svelte";
  import RecipePreparation from "$lib/components/recipes/RecipePreparation.svelte";
  import RecipeRegimeBadges from "$lib/components/recipes/RecipeRegimeBadges.svelte";
  import { recipeMaterielDisplayItems } from "$lib/utils/recipe-materiel";
  import ActionMenu from "$lib/components/ui/ActionMenu.svelte";
  import { recipeEditHref, recipeHref } from "$lib/recipes/recipe-links";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import {
    summarizeVariantGroup,
    type VariantSummary,
  } from "$lib/recipes/recipe-variant-group";
  import {
    ArrowRightLeft,
    ArrowUpRightSquare,
    Calendar,
    Clock,
    Download,
    GitBranch,
    GitFork,
    PencilLine,
    SlidersHorizontal,
    TriangleAlert,
    Users,
  } from "@lucide/svelte";
  import {
    getTypeDisplay,
    getRecipeTypeColor,
    getTypeLabel,
  } from "$lib/utils/recipeUtils";

  interface Props {
    recipe: RecipeForDisplay;
    meal?: EventMeal;
    mealRecipe?: EventMealRecipe;
    totalGuests?: number;
    /** Événement d'origine : porte le contexte de retour des liens. */
    eventId?: string;
    /** Droit d'édition dérivé par l'appelant (`canEditRecipe`). */
    canEdit?: boolean;
    /**
     * Droit d'ajustement des ingrédients — droit d'éditeur d'event,
     * dérivé par la page (`canEdit`), distinct du droit recette.
     */
    canAdjust?: boolean;
    /** Ouvre le flux de version d'event pour une recette non éditable. */
    onForkRequest?: (recipe: RecipeForDisplay) => void;
    /** Ouvre le drawer des variantes de la recette. */
    onVariantsRequest?: (recipe: RecipeForDisplay) => void;
    /** Ouvre le drawer d'ajustement des ingrédients de l'occurrence. */
    onAdjustRequest?: (
      recipe: RecipeForDisplay,
      meal: EventMeal,
      mealRecipe: EventMealRecipe,
    ) => void;
    /**
     * Fusions de la liste de courses : `ingredientRef` source → nom du
     * produit cible. Lecture seule : la carte signale le remplacement aux
     * courses sans jamais réécrire les lignes ni les ajustements.
     */
    mergedTargetsByRef?: ReadonlyMap<string, string>;
  }

  let {
    recipe,
    meal,
    mealRecipe,
    totalGuests = 0,
    eventId = undefined,
    canEdit = false,
    canAdjust = false,
    onForkRequest = undefined,
    onVariantsRequest = undefined,
    onAdjustRequest = undefined,
    mergedTargetsByRef = undefined,
  }: Props = $props();

  const recipeHrefValue = $derived(recipeHref(recipe.id, eventId));
  const editHref = $derived(recipeEditHref(recipe.id, eventId));
  const displayName = $derived(recipeDisplayName(recipe));
  const materielItems = $derived(recipeMaterielDisplayItems(recipe.materiel));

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

  // Nombre de couverts pour cette recette dans l'événement.
  const recipePlates = $derived(recipeOccurrencePlates(recipe, mealRecipe));

  // Lignes effectives pour ce repas : la carte consomme la projection du
  // domaine pur (remplaçantes en place, écartées absentes, orphelins
  // inertes). Seuls les ajustements actifs — ceux dont la ligne source
  // existe encore — comptent pour le badge et le bandeau.
  const adjustments = $derived(mealRecipe?.adjustments ?? []);
  const sourceRefs = $derived(
    new Set(
      recipe.ingredients.flatMap((line) => {
        const key = line.ref?.trim();
        return key ? [key] : [];
      }),
    ),
  );
  const activeAdjustmentCount = $derived(
    adjustments.filter((a) => sourceRefs.has(a.ref?.trim())).length,
  );
  const effectiveIngredients = $derived(
    applyMealIngredientAdjustments(recipe.ingredients, adjustments).effective,
  );
  const highlightedKeys = $derived.by(() => {
    const keys = new Set<string>();
    for (const adjustment of adjustments) {
      if (
        adjustment.mode === "substituted" &&
        sourceRefs.has(adjustment.ref?.trim())
      ) {
        keys.add(ingredientIdentityKey(adjustment.replacement));
      }
    }
    return keys;
  });

  // Remplacements aux courses (fusions de produits) : une mention par ref
  // source encore vivante — aucune mention quand la ligne a déjà un
  // ajustement manuel pour ce repas, qui reste la seule vérité de la carte.
  const mergedNotes = $derived.by(() => {
    const adjustedRefs = new Set(
      adjustments.flatMap((a) => {
        const key = a.ref?.trim();
        return key ? [key] : [];
      }),
    );
    const seen = new Set<string>();
    const notes: { ref: string; sourceName: string; targetName: string }[] = [];
    for (const line of recipe.ingredients) {
      const key = line.ref?.trim() ?? "";
      if (!key || seen.has(key) || adjustedRefs.has(key)) continue;
      const targetName = mergedTargetsByRef?.get(key);
      if (!targetName) continue;
      seen.add(key);
      notes.push({
        ref: key,
        sourceName: line.name?.trim() || key,
        targetName,
      });
    }
    return notes;
  });
  const mergedKeys = $derived.by(() => {
    if (mergedNotes.length === 0) return new Set<string>();
    const mergedRefs = new Set(mergedNotes.map((n) => n.ref));
    const keys = new Set<string>();
    for (const line of recipe.ingredients) {
      if (mergedRefs.has(line.ref?.trim() ?? "")) {
        keys.add(ingredientIdentityKey(line));
      }
    }
    return keys;
  });

  // Formatteur pour les couverts
  function formatPlates(plates: number): string {
    if (plates === 1) return "1 couvert";
    return `${plates} couverts`;
  }

  /** Export Markdown de l'occurrence affichée (couverts et ingrédients effectifs). */
  function handleExportRecipe(): void {
    const markdown = exportRecipeOccurrenceToMarkdown(recipe, mealRecipe);
    const filename = `${toSlug(displayName) || "recette"}.md`;
    void shareOrDownload(markdown, filename);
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

  /**
   * Décompte des variantes lu dans l'index (synchrone, sans fetch) : brouillons
   * filtrés pour un visiteur, recette courante exclue. Le panneau de diff
   * s'ouvre dans un drawer possédé par la page.
   */
  const variantSummary: VariantSummary = $derived(
    summarizeVariantGroup(recipesStore.recipesIndex, recipe.id, {
      isAuthenticated: globalState.isAuthenticated,
    }),
  );
</script>

<div
  id="recipe-{recipe.id}"
  class="card border-base-300 bg-base-100 border shadow-lg print:border-none print:shadow-none"
>
  <div class="card-body p-2 md:p-6 print:pt-0">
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

        {#if materielItems.length > 0}
          <div class="flex flex-wrap gap-1">
            {#each materielItems as item (item.key)}
              <span class="badge badge-ghost badge-sm">{item.name}</span>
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

    {#if activeAdjustmentCount > 0}
      <div
        class="alert alert-soft mb-4 print:bg-transparent print:shadow-none print:outline-1 print:outline-current print:outline-solid"
        role="note"
        data-role="adjustments-banner"
      >
        <TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
        <span>
          Ingrédients ajustés pour cet événement — certaines indications de la
          préparation peuvent être à adapter.
        </span>
      </div>
    {/if}

    <!-- Grille principale : Ingrédients + Préparation -->
    <div class="gap-6 md:flex print:flex">
      <!-- Colonne gauche : Ingrédients -->
      <div class="w-full min-w-0 space-y-4 md:w-1/3 print:w-2/6">
        <RecipeIngredientsList
          ingredients={effectiveIngredients}
          servings={recipePlates}
          defaultServings={recipeBasePlate(recipe)}
          {highlightedKeys}
          {mergedKeys}
        />
        {#if mergedNotes.length > 0}
          <div
            data-role="merged-ingredients-note"
            class="text-base-content/70 px-1 text-sm"
          >
            <p class="flex items-center gap-1.5 font-semibold">
              <ArrowRightLeft class="size-4 shrink-0" aria-hidden="true" />
              courses
            </p>
            <ul class="space-y-0.5">
              {#each mergedNotes as note (note.ref)}
                <li>
                  {note.sourceName} : remplacé par {note.targetName}.
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>

      <!-- Colonne droite : Préparation -->
      <div class="min-w-0 flex-1 space-y-4 print:w-4/6">
        <RecipePreparation
          preparation={recipe.preparation ?? ""}
          preparation24h={recipe.preparation24h || undefined}
          astuces={recipe.astuces || []}
        />
      </div>
    </div>
  </div>

  <!-- Footer : métadonnées et actions, jamais imprimé -->
  <div
    class="rounded-b-box bg-base-300/90 border-line flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-2 text-sm lg:px-6 print:hidden"
    data-role="event-recipe-footer"
  >
    {#if recipe.auteur}
      <span class="text-base-content/70" data-role="recipe-author">
        <span
          class={recipe.auteur === globalState.userName
            ? "text-accent font-semibold"
            : "text-base-content/80 font-light"}>{recipe.auteur}</span
        >
      </span>
    {/if}

    {#if recipe.updated}
      <time
        class="text-base-content/60 flex items-center gap-1 text-xs"
        datetime={recipe.updated}
      >
        <Clock class="size-3.5 shrink-0" aria-hidden="true" />
        Modifiée {formatDateRelative(recipe.updated)}
      </time>
    {/if}

    <!-- Barre plate à partir de sm : chaque action porte son libellé.
         Sous sm, le burger du menu prend le relais avec les mêmes actions. -->
    {#if variantSummary.count > 0}
      <button
        type="button"
        class="btn btn-ghost btn-sm hidden gap-1 font-normal sm:inline-flex"
        data-role="variants-button"
        data-variant-count={variantSummary.count}
        title={`Voir les variantes de ${displayName}`}
        onclick={() => onVariantsRequest?.(recipe)}
      >
        <GitFork class="size-3.5 shrink-0" aria-hidden="true" />
        {variantSummary.count}
        variante{variantSummary.count > 1 ? "s" : ""}
      </button>
    {/if}

    <div class="ms-auto hidden flex-wrap items-center gap-1 sm:flex">
      <a
        class="btn btn-ghost btn-sm btn-square"
        href={recipeHrefValue}
        aria-label={`Ouvrir la fiche de ${displayName}`}
        title="Ouvrir la fiche"
      >
        <ArrowUpRightSquare class="size-4" aria-hidden="true" />
      </a>

      <button
        type="button"
        class="btn btn-ghost btn-sm gap-1"
        data-role="export-button"
        onclick={handleExportRecipe}
        aria-label="Exporter en Markdown"
      >
        <Download class="size-4 shrink-0" aria-hidden="true" />
        <span>Exporter</span>
      </button>

      {#if canEdit}
        <a
          class="btn btn-ghost btn-sm gap-1"
          href={editHref}
          aria-label="Modifier la recette"
        >
          <PencilLine class="size-4" aria-hidden="true" />
          <span>Modifier</span>
        </a>
      {:else if onForkRequest}
        <button
          class="btn btn-ghost btn-sm gap-1"
          onclick={() => onForkRequest?.(recipe)}
          aria-label="Créer une version pour cet événement"
        >
          <GitBranch class="size-4" aria-hidden="true" />
          <span>Créer une version</span>
        </button>
      {/if}

      {#if canAdjust && onAdjustRequest && meal && mealRecipe}
        <button
          type="button"
          class="btn btn-ghost btn-sm gap-1"
          data-role="adjust-button"
          data-adjust-count={activeAdjustmentCount}
          onclick={() => onAdjustRequest?.(recipe, meal, mealRecipe)}
          aria-label="Ajuster les ingrédients"
        >
          <SlidersHorizontal class="size-4 shrink-0" aria-hidden="true" />
          <span>Ajuster les ingrédients</span>
          {#if activeAdjustmentCount > 0}
            <span class="badge badge-primary badge-sm" data-count="adjustments">
              {activeAdjustmentCount}
            </span>
          {/if}
        </button>
      {/if}
    </div>

    <div class="ms-auto sm:hidden">
      <ActionMenu
        label="Plus d'actions"
        triggerClass="btn btn-ghost btn-sm btn-square"
        menuClass="w-56"
        anchor="trigger"
        align="end"
      >
        {#snippet items(close)}
          {#if variantSummary.count > 0}
            <li>
              <button
                type="button"
                data-role="variants-button"
                data-variant-count={variantSummary.count}
                onclick={() => {
                  close();
                  onVariantsRequest?.(recipe);
                }}
              >
                <GitFork class="size-4 shrink-0" aria-hidden="true" />
                Voir les variantes ({variantSummary.count})
              </button>
            </li>
          {/if}
          <li>
            <a
              href={recipeHrefValue}
              aria-label={`Ouvrir la fiche de ${displayName}`}
              onclick={close}
            >
              <ArrowUpRightSquare class="size-4 shrink-0" aria-hidden="true" />
              Ouvrir la fiche
            </a>
          </li>
          <li>
            <button
              type="button"
              data-role="export-button"
              aria-label="Exporter en Markdown"
              onclick={() => {
                close();
                handleExportRecipe();
              }}
            >
              <Download class="size-4 shrink-0" aria-hidden="true" />
              Exporter en Markdown
            </button>
          </li>
          {#if canEdit}
            <li>
              <a
                href={editHref}
                aria-label="Modifier la recette"
                onclick={close}
              >
                <PencilLine class="size-4 shrink-0" aria-hidden="true" />
                Modifier la recette
              </a>
            </li>
          {:else if onForkRequest}
            <li>
              <button
                type="button"
                aria-label="Créer une version pour cet événement"
                onclick={() => {
                  close();
                  onForkRequest?.(recipe);
                }}
              >
                <GitBranch class="size-4 shrink-0" aria-hidden="true" />
                Créer une version
              </button>
            </li>
          {/if}
          {#if canAdjust && onAdjustRequest && meal && mealRecipe}
            <li>
              <button
                type="button"
                data-role="adjust-button"
                data-adjust-count={activeAdjustmentCount}
                aria-label="Ajuster les ingrédients"
                onclick={() => {
                  close();
                  onAdjustRequest?.(recipe, meal, mealRecipe);
                }}
              >
                <SlidersHorizontal class="size-4 shrink-0" aria-hidden="true" />
                Ajuster les ingrédients
                {#if activeAdjustmentCount > 0}
                  <span
                    class="badge badge-primary badge-sm"
                    data-count="adjustments"
                  >
                    {activeAdjustmentCount}
                  </span>
                {/if}
              </button>
            </li>
          {/if}
        {/snippet}
      </ActionMenu>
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
