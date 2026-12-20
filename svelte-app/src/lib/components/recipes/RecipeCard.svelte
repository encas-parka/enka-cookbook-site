<script lang="ts">
  import type { RecipeIndexEntry } from "$lib/types/recipes.types";
  import { p } from "$lib/router";
  import { Bookmark, ChevronDown, GitFork, Star } from "@lucide/svelte";
  import RecipeRegimeBadges from "./RecipeRegimeBadges.svelte";
  import { getTypeDisplay } from "$lib/utils/recipeUtils";
  import { globalState } from "@/lib/stores/GlobalState.svelte";
  import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
  import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import RecipeVariants from "./RecipeVariants.svelte";
  import {
    summarizeVariantGroup,
    type VariantSummary,
  } from "$lib/recipes/recipe-variant-group";
  import { deriveOrientationBadges } from "$lib/recipes/recipe-version-derive";
  import { recipeMaterielDisplayItems } from "$lib/utils/recipe-materiel";

  interface Props {
    recipe: RecipeIndexEntry;
    highlightedIngredients?: string[];
  }

  let { recipe, highlightedIngredients = [] }: Props = $props();

  const materielItems = $derived(recipeMaterielDisplayItems(recipe.materiel));

  // Récupérer l'affichage avec la priorité : catégorie > type
  const typeDisplay = $derived(
    getTypeDisplay(recipe.typeR, recipe.categories || undefined),
  );

  // Agrégat lu dans le store réactif : la carte montée avant le chargement
  // gagne son badge sans remontage (SvelteMap). Aucune note = aucun badge.
  const ratingBadge = $derived.by(() => {
    const stats = recipeStatsStore.get(recipe.id);
    if (!stats || stats.ratingCount <= 0) return null;
    return {
      average: (stats.ratingSum / stats.ratingCount)
        .toFixed(1)
        .replace(".", ","),
      count: stats.ratingCount,
      notes: `${stats.ratingCount} note${stats.ratingCount > 1 ? "s" : ""}`,
    };
  });

  // Marqueur personnel : absent pour un visiteur, display-only (jamais cliquable).
  const showFavorite = $derived(
    globalState.isAuthenticated && favoritesStore.has(recipe.id),
  );

  /**
   * Footer variantes : décompte et badges lus dans l'index (synchrone, sans
   * fetch) ; les brouillons sortent pour un visiteur. Le panneau diff est
   * monté paresseusement au premier dépliage et reste monté ensuite.
   */
  const variantSummary: VariantSummary = $derived(
    summarizeVariantGroup(recipesStore.recipesIndex, recipe.id, {
      isAuthenticated: globalState.isAuthenticated,
    }),
  );

  let variantsOpen = $state(false);
  let variantsLoaded = $state(false);
  const panelId = $derived(`card-variants-panel-${recipe.id}`);

  function toggleVariants() {
    variantsOpen = !variantsOpen;
    if (variantsOpen) variantsLoaded = true;
  }
</script>

<article
  class="card bg-base-100 cursor-pointer p-4 shadow-sm transition-shadow hover:shadow-md {recipe.auteur ===
    globalState.userName && 'border-accent/60 border-l-3'}"
  data-role="recipe-card"
>
  <!--
    Lien étiré : toute la carte navigue ; le footer et le panneau embarqué
    (z-10) passent au-dessus. S'étend jusqu'à -top-4 pour couvrir la bande du
    titre flottant desktop, rendu pointer-events-none pour laisser passer.
  -->
  <a
    class="rounded-b-box absolute inset-x-0 -top-4 bottom-0 z-0 outline-2 outline-offset-2 outline-transparent focus-visible:outline-current"
    href={p(`/recipe/${recipe.id}`)}
    aria-label={`Voir la recette ${recipe.title}`}
  ></a>

  <!-- Absolute top @md -->
  {#if globalState.isDesktop}
    <h3
      class="rounded-t-box border-t-base-300 bg-base-100 text-primary pointer-events-none absolute -top-4 left-0 flex max-w-5/6 items-center-safe gap-3 border-t py-1 ps-4 pe-6"
    >
      <svg class="inline size-6 shrink-0 stroke-3">
        <use href={`/icons/sprite.svg#${typeDisplay.iconId}`} />
      </svg>
      <span class="inline-flex flex-wrap items-baseline gap-x-2">
        {recipe.title}
        {#if recipe.versionLabel}
          <span class="shrink-0 text-sm whitespace-nowrap"
            >{recipe.versionLabel}</span
          >
        {/if}
      </span>
      {#if recipe.draft}
        <div class="badge badge-outline badge-sm badge-accent">brouillon</div>
      {/if}
    </h3>

    <div
      class="rounded-t-box border-base-300 bg-base-100 pointer-events-none absolute -top-4 right-0 border-t px-1"
    >
      {#if recipe.regime}
        <RecipeRegimeBadges regimes={recipe.regime} iconOnly />
      {/if}
    </div>
  {/if}

  <!-- Header -->
  <div
    class=" flex flex-wrap items-start justify-between gap-x-4 gap-y-2 @md:my-2"
  >
    <div class="min-w-2/5 flex-1">
      <!-- title mobile-->
      {#if !globalState.isDesktop}
        <div class="flex gap-4">
          <div
            class="text-primary mb-2 inline-flex flex-wrap items-center gap-2 font-bold"
          >
            <div class="inline-flex items-center gap-x-2 leading-5">
              <svg class=" size-6 shrink-0 self-start stroke-3">
                <use href={`/icons/sprite.svg#${typeDisplay.iconId}`} />
              </svg>
              <div>
                {recipe.title}
                {#if recipe.versionLabel}
                  <span class="text-sm"> • {recipe.versionLabel}</span>
                {/if}
              </div>
            </div>
            {#if recipe.draft}
              <div class="badge badge-outline badge-sm badge-accent">
                brouillon
              </div>
            {/if}
          </div>
          {#if recipe.regime}
            <RecipeRegimeBadges regimes={recipe.regime} iconOnly />
          {/if}
        </div>
      {/if}
      <div class="flex flex-col items-start">
        <div class="">
          {#if recipe.auteur}
            <span
              class={recipe.auteur === globalState.userName
                ? "text-accent font-semibold"
                : "text-base-content/70 "}>de {recipe.auteur}</span
            >
          {/if}
        </div>
        <div class="text-base-content/60 text-sm text-wrap">
          {#if recipe.check}
            <p>
              testée pour {recipe.plate}
              couverts
            </p>
          {:else}
            <p class="">
              théoriquement pour {recipe.plate} couverts
              <strong>(non testée)</strong>
            </p>
          {/if}
        </div>
      </div>
    </div>

    <!-- Badges -->
    <div class="ms-auto flex flex-col justify-end gap-2">
      <div class=" flex flex-wrap justify-end gap-1 sm:pt-1">
        {#if showFavorite}
          <span
            class="badge bg-cream text-primary gap-1"
            role="img"
            data-role="recipe-favorite"
            title="Dans mes favoris"
            aria-label="Recette dans mes favoris"
          >
            <Bookmark size={14} class="stroke-3" aria-hidden="true" />
          </span>
        {/if}
        {#if ratingBadge}
          <span
            class="badge bg-cream gap-1 text-orange-700"
            role="img"
            data-role="recipe-rating"
            title={`${ratingBadge.average}/5 — ${ratingBadge.notes}`}
            aria-label={`Note moyenne : ${ratingBadge.average} sur 5, ${ratingBadge.notes}`}
          >
            <Star size={12} class="fill-current" aria-hidden="true" />
            {ratingBadge.average}
            <span class="hidden sm:inline">({ratingBadge.count})</span>
          </span>
        {/if}
        {#if recipe.categories}
          {#if recipe.region}
            <span class="badge badge-ghost">{recipe.region}</span>
          {/if}
          {#each recipe.categories as categorie, i (i)}
            <span class="badge badge-soft badge-primary">{categorie}</span>
          {/each}
        {/if}
      </div>

      <div class="mb-2 flex flex-wrap justify-end gap-1">
        {#if recipe.serveHot}
          <span class="badge badge-soft badge-error">Servir Chaud</span>
        {:else}
          <span class="badge badge-soft badge-info">Servir Froid</span>
        {/if}

        {#if recipe.cuisson}
          <span class="badge badge-soft badge-warning">Avec Cuisson</span>
        {:else}
          <span class="badge badge-soft badge-success">Sans Cuisson</span>
        {/if}

        {#if recipe.saison}
          {#each recipe.saison as saison, i (i)}
            <span class="badge badge-soft badge-accent">{saison}</span>
          {/each}
        {/if}
      </div>
    </div>
    <!-- Badges température et cuisson -->
  </div>

  <!-- Ingrédients -->
  {#if recipe.ingredients && recipe.ingredients.length > 0}
    <div class="my-1 flex flex-wrap text-sm">
      <span class="me-2 font-semibold">Ingrédients : </span>
      {#each recipe.ingredients as ingredient, index (index)}
        <span class="break-word me-1">
          {ingredient}{#if index < recipe.ingredients.length - 1},{/if}
        </span>
      {/each}
    </div>
  {/if}

  <!-- Matériel -->
  {#if materielItems.length > 0}
    <div class="flex flex-wrap text-sm">
      <span class="me-2 font-semibold">Matériel : </span>
      {#each materielItems as item, index (item.key)}
        <span class="break-word me-1">
          {item.name}{#if index < materielItems.length - 1},{/if}
        </span>
      {/each}
    </div>
  {/if}

  {#if variantSummary.count != 0}
    <div class="my-2"></div>
  {/if}
  <!-- Panneau variantes : monté au premier dépliage, conservé ensuite -->
  {#if variantsLoaded}
    <div
      id={panelId}
      class="relative z-10 mt-2 {variantsOpen
        ? ''
        : 'hidden'} border-line bg-base-300/20 -mx-4 border-t px-4 pt-3 pb-2"
      data-role="card-variants-panel"
    >
      <RecipeVariants recipeId={recipe.id} embedded />
    </div>
  {/if}

  {#if variantSummary.count > 0}
    <button
      type="button"
      class="rounded-b-box bg-base-300/90 border-line hover:bg-base-300 relative z-10 -mx-4 mt-auto -mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t px-4 py-2 text-start text-sm hover:cursor-pointer"
      data-role="variants-footer"
      data-variant-count={variantSummary.count}
      aria-expanded={variantsOpen}
      aria-controls={panelId}
      onclick={toggleVariants}
    >
      <GitFork class="size-4 shrink-0" aria-hidden="true" />
      <span class="font-medium">
        {variantSummary.count}
        variante{variantSummary.count > 1 ? "s" : ""}
      </span>
      {#each variantSummary.variants as variant (variant.id)}
        {#if variant.versionLabel}
          <span class="badge badge-soft badge-sm">{variant.versionLabel}</span>
        {/if}
        {#each deriveOrientationBadges(variant) as badge (badge.value)}
          <span
            class="badge badge-soft badge-secondary badge-xs"
            data-orientation={badge.value}>{badge.label}</span
          >
        {/each}
      {/each}
      <ChevronDown
        class="ms-auto size-4 shrink-0 transition-transform {variantsOpen
          ? 'rotate-180'
          : ''}"
        aria-hidden="true"
      />
    </button>
  {/if}
</article>
