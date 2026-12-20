<script lang="ts">
  import { onMount } from "svelte";
  import { ArrowRight, Bookmark } from "@lucide/svelte";
  import { navigate, navigateTo } from "$lib/router";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { formatDateRelative } from "$lib/utils/date-helpers";
  import { getTypeDisplay } from "$lib/utils/recipeUtils";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import SectionCard from "$lib/components/ui/SectionCard.svelte";
  import type { RecipeIndexEntry } from "$lib/types/recipes.types";

  // La relation multi PB est ordonnée ≈ chronologie d'ajout : la fin du
  // tableau porte les favoris les plus récents (spec D3). Les ids orphelins
  // (recette supprimée) sont ignorés : PB retire l'id côté serveur.
  const latestFavorites = $derived.by(() => {
    if (!globalState.isAuthenticated || !recipesStore.isInitialized) return [];
    const byId = new Map(recipesStore.recipesIndex.map((r) => [r.id, r]));
    return favoritesStore.ids
      .slice(-5)
      .reverse()
      .map((id) => byId.get(id))
      .filter((r): r is RecipeIndexEntry => Boolean(r));
  });

  type FavoritesView = "empty" | "ready" | "pending" | "failed";

  // Les favoris sont hydratés depuis le localStorage au constructeur du store,
  // les recettes viennent de Dexie : seul le second stockage peut être en
  // retard. Du plus certain au plus incertain : aucun id favori est une vérité
  // locale immédiate (aucune passe requise) ; un favori déjà résolu s'affiche
  // sans attendre le réseau ; sinon c'est l'issue de la passe de recettes qui
  // tranche — tant qu'elle n'a pas répondu (`isInitialized` faux ou
  // `syncFailed` null) on ne sait pas, après un échec on propose de réessayer,
  // après une passe réussie les ids restants sont orphelins (recette
  // supprimée, absente de l'index) et le vide est alors vérifié.
  const favoritesView = $derived.by((): FavoritesView => {
    if (!globalState.isAuthenticated || favoritesStore.ids.length === 0) {
      return "empty";
    }
    if (latestFavorites.length > 0) return "ready";
    if (!recipesStore.isInitialized || recipesStore.syncFailed === null) {
      return "pending";
    }
    if (recipesStore.syncFailed === true) return "failed";
    return "empty";
  });

  onMount(() => {
    if (globalState.isAuthenticated) {
      // Le refus d'auth est déjà porté par la modale ; ce rejet est absorbé
      // pour ne pas produire une promesse non gérée au montage.
      favoritesStore.ensureFresh().catch((err) => {
        console.error(
          "[LatestFavoritesCard] Rafraîchissement des favoris échoué:",
          err,
        );
      });
    }
  });

  function viewRecipe(uuid: string) {
    navigate(`/recipe/${uuid}`);
  }

  // navigateTo et non navigate : sv-router matche la chaîne entière comme
  // pathname — le ? atterrirait dans le path (runtime-target.ts).
  function viewAllFavorites() {
    navigateTo("/recipe?favorites=1");
  }
</script>

<SectionCard section="favorites" title="Vos favoris" icon={Bookmark}>
  {#snippet actions()}
    <button
      class="btn btn-link btn-sm"
      onclick={viewAllFavorites}
      title="Voir tous mes favoris"
      data-action="view-all-favorites"
    >
      Voir tout
      <ArrowRight class="size-4 shrink-0" />
    </button>
  {/snippet}

  {#if favoritesView === "pending"}
    <!-- Passe de recettes non tranchée : un squelette par ligne, à la hauteur
         d'une ligne de favori (deux lignes de texte), pas d'une carte. -->
    <div class="space-y-2 py-2 max-md:space-y-3">
      <div class="skeleton h-16 w-full rounded-lg"></div>
      <div class="skeleton h-16 w-full rounded-lg"></div>
      <div class="skeleton h-16 w-full rounded-lg"></div>
    </div>
  {:else if favoritesView === "failed"}
    <RetryNotice
      message="Impossible de charger les favoris."
      retrying={recipesStore.loading}
      onRetry={() => recipesStore.retry()}
    />
  {:else if favoritesView === "empty"}
    <div class="py-6 text-center">
      <Bookmark class="mx-auto mb-3 h-12 w-12 opacity-20" />
      <p class="text-base-content/60 text-sm">Aucun favori pour l'instant</p>
    </div>
  {:else}
    <div class="space-y-2 max-md:space-y-3">
      {#each latestFavorites as recipe (recipe.id)}
        {const iconInfo = $derived(
          getTypeDisplay(recipe.typeR, recipe.categories ?? undefined),
        )}
        <div
          class="border-line bg-base-100 group hover:border-accent/60 flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors max-md:shadow-sm"
          onclick={() => viewRecipe(recipe.id)}
          role="button"
          tabindex="0"
          onkeydown={(e) => {
            if (e.key === "Enter" || e.key === " ") viewRecipe(recipe.id);
          }}
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div class="text-primary flex flex-wrap items-center gap-x-2">
                <svg class="text-primary h-4 w-4 shrink-0">
                  <use href={`/icons/sprite.svg#${iconInfo.iconId}`} />
                </svg>
                <span class="truncate text-sm font-medium">{recipe.title}</span>
              </div>
              <span class="text-base-content/50 text-xs">
                {recipe.updated
                  ? formatDateRelative(recipe.updated)
                  : recipe.created
                    ? formatDateRelative(recipe.created)
                    : "Date inconnue"}
              </span>
            </div>
          </div>
          <ArrowRight
            class="mt-1 h-4 w-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
          />
        </div>
      {/each}
    </div>
  {/if}
</SectionCard>
