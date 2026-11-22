<script lang="ts">
  import { BookOpen, ChefHat, ArrowRight } from "@lucide/svelte";
  import { formatDateRelative } from "$lib/utils/date-helpers";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { navigate } from "$lib/router";
  import type { RecipeIndexEntry } from "$lib/types/recipes.types";
  import { getTypeDisplay } from "$lib/utils/recipeUtils";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  // Récupérer les dernières recettes créées par l'utilisateur
  const myLatestRecipes = $derived.by(() => {
    const userId = globalState.userId;
    if (!userId || !recipesStore.isInitialized) {
      return [];
    }

    return recipesStore.recipesIndex
      .filter((r) => r.createdBy === userId)
      .sort((a, b) => {
        const dateA = a.updated ? new Date(a.updated).getTime() : 0;
        const dateB = b.updated ? new Date(b.updated).getTime() : 0;
        return dateB - dateA;
      })
      .slice(0, 5);
  });

  function formatRecipeDate(recipe: RecipeIndexEntry) {
    if (recipe.updated) return formatDateRelative(recipe.updated);
    if (recipe.created) return formatDateRelative(recipe.created);
    return "Date inconnue";
  }

  function getRecipeIcon(recipe: RecipeIndexEntry) {
    return getTypeDisplay(recipe.typeR, recipe.categories ?? undefined);
  }

  function viewRecipe(uuid: string) {
    navigate(`/recipe/${uuid}`);
  }

  function viewAllRecipes() {
    navigate("/recipe/my");
  }

  function createNewRecipe() {
    navigate("/recipe/new");
  }
</script>

{#snippet recipeCard(recipe: RecipeIndexEntry, withBorder: boolean)}
  {@const iconInfo = getRecipeIcon(recipe)}
  <div
    class="{withBorder
      ? 'border-l-accent/60 border-l-2'
      : ''} border-line bg-base-100 group hover:border-accent/60 flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors max-md:shadow-sm"
    onclick={() => viewRecipe(recipe.id)}
    role="button"
    tabindex="0"
    onkeydown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        viewRecipe(recipe.id);
      }
    }}
  >
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="text-primary flex flex-wrap items-center gap-x-2">
          <svg class="text-primary h-4 w-4 shrink-0">
            <use href={`/icons/sprite.svg#${iconInfo.iconId}`} />
          </svg>
          <div class="truncate text-sm font-medium">
            {recipe.title}
          </div>
          {#if recipe.versionLabel}
            <span class="font-medium">
              - {recipe.versionLabel}
            </span>
          {/if}
        </div>

        <!-- Métadonnées -->
        <div class="text-base-content/50 flex items-center gap-3 text-xs">
          <div class="flex items-center gap-1">
            <span>{formatRecipeDate(recipe)}</span>
          </div>
        </div>
        {#if recipe.draft}
          <div class="badge badge-outline badge-xs badge-accent">brouillon</div>
        {/if}
      </div>
    </div>
    <ArrowRight
      class="mt-1 h-4 w-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
    />
  </div>
{/snippet}

<!-- Section N2 : la carte N1 est portée par DashboardActivityCard. -->
<div
  class="bg-base-200/80 rounded-box border-line flex flex-col gap-3 border-t p-4 max-md:rounded-none max-md:bg-transparent max-md:p-0 max-md:pt-4 md:border"
  data-section="recipes"
>
  <div class="flex items-center justify-between">
    <h3 class="card-title flex items-center gap-2">
      <BookOpen class="text-primary h-5 w-5 stroke-3" />
      Vos dernières recettes
    </h3>
    <button
      class="btn btn-link btn-sm"
      onclick={viewAllRecipes}
      title="Voir toutes les recettes"
      data-action="view-all"
    >
      Voir tout
      <ArrowRight class="size-4 shrink-0" />
    </button>
  </div>

  {#if recipesStore.count === 0 && recipesStore.syncFailed === null}
    <!-- Première passe pas encore tranchée : pas de « vide » affirmé. -->
    <div class="space-y-3 py-4">
      <div class="skeleton h-32 w-full rounded-lg"></div>
      <div class="skeleton h-32 w-full rounded-lg"></div>
      <div class="skeleton h-32 w-full rounded-lg"></div>
    </div>
  {:else if recipesStore.count === 0 && recipesStore.syncFailed === true}
    <RetryNotice
      message="Impossible de charger les recettes."
      retrying={recipesStore.loading}
      onRetry={() => recipesStore.retry()}
    />
  {:else if myLatestRecipes.length === 0}
    <div class="py-6 text-center">
      <ChefHat class="mx-auto mb-3 h-12 w-12 opacity-20" />
      <p class="text-base-content/60 text-sm">Aucune recette publiée</p>
    </div>
  {:else}
    <!-- Mes dernières recettes -->
    <div class="space-y-2 max-md:space-y-3">
      {#each myLatestRecipes as recipe (recipe.id)}
        {@render recipeCard(recipe, true)}
      {/each}
    </div>
  {/if}

  <!-- Bouton création rapide -->
  <div class="mt-auto flex justify-end">
    <button
      class="btn btn-primary sm:btn-sm"
      onclick={createNewRecipe}
      data-action="create"
    >
      <BookOpen class="mr-2 h-4 w-4 shrink-0" />
      Créer une recette
    </button>
  </div>
</div>
