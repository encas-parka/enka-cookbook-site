<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { deriveOrientationBadges } from "$lib/recipes/recipe-version-derive";
  import type { RecipeIndexEntry } from "$lib/types/recipes.types";
  import { navigate, p } from "$lib/router";

  import { onMount } from "svelte";
  import { Copy, GitBranch } from "@lucide/svelte";

  interface Props {
    recipeId: string;
  }

  let { recipeId }: Props = $props();

  let variants = $state<RecipeIndexEntry[]>([]);
  let root = $state<RecipeIndexEntry | null>(null);
  let loading = $state(true);

  // Charger les variantes
  async function loadVariants() {
    loading = true;
    try {
      const group = await recipesStore.getVariantGroup(recipeId, 2);
      root = group.root;
      variants = group.variants.sort((a, b) =>
        a.title.localeCompare(b.title, "fr-FR"),
      );
    } catch (error) {
      console.error("[RecipeVariants] Erreur chargement:", error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loadVariants();
  });

  // Filtrer pour ne pas afficher la recette actuelle
  let displayVariants = $derived.by(() => {
    return variants.filter((v) => v.id !== recipeId);
  });

  /**
   * Boucle qualité V1 (pull) : la fiche originale signale qu'une correction a
   * été proposée, avec un lien vers la première (par date de création). Une
   * fiche qui est elle-même une variante n'affiche pas le bandeau.
   */
  let correctionVariant = $derived.by(() => {
    if (!root || root.id !== recipeId) return null;
    return (
      displayVariants
        .filter((variant) => variant.forkReason === "corriger")
        .sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""))[0] ??
      null
    );
  });

  /**
   * Event d'origine d'une alternative (US 33), résolu depuis `eventIds[0]`.
   * Repli silencieux : les events ne sont pas tous lisibles par tous
   * (règle participant), l'absence de nom ne doit pas casser la liste.
   */
  function resolveOriginEventName(variant: RecipeIndexEntry): string | null {
    const eventId = variant.eventIds?.[0];
    if (!eventId) return null;
    return eventsStore.getEventById(eventId)?.name ?? null;
  }
</script>

{#if loading}
  <div class="card bg-base-100 mt-4 shadow-sm">
    <div class="card-body p-4">
      <div class="loading loading-sm loading-spinner"></div>
    </div>
  </div>
{:else if displayVariants.length > 0}
  <div class="card bg-base-100 mt-4 shadow-sm">
    <div class="card-body p-4">
      {#if correctionVariant}
        <div
          class="alert alert-soft alert-info items-center py-2 text-sm"
          data-role="correction-banner"
        >
          <GitBranch class="size-4 shrink-0" aria-hidden="true" />
          <span>
            Une correction a été proposée —
            <a
              class="link link-primary"
              href={p(`/recipe/${correctionVariant.id}`)}
            >
              voir
            </a>
          </span>
        </div>
      {/if}

      <h4 class="card-title flex items-center gap-2">
        <Copy class="h-4 w-4" />
        {displayVariants.length} variante{displayVariants.length > 1 ? "s" : ""}
        de cette recette
      </h4>

      <div class="flex flex-wrap gap-x-4 gap-y-2">
        {#each displayVariants as variant}
          {@const originEventName = resolveOriginEventName(variant)}
          {@const orientationBadges = deriveOrientationBadges(variant)}
          <a
            class="btn btn-ghost h-auto"
            href={p(`/recipe/${variant.id}`)}
            data-variant-id={variant.id}
          >
            <div class="flex flex-wrap items-center gap-2 text-sm text-wrap">
              {variant.title}

              {#if variant.versionLabel}
                <span class="badge badge-ghost badge-xs">
                  {variant.versionLabel}
                </span>
              {/if}
              {#each orientationBadges as badge (badge.value)}
                <span
                  class="badge badge-soft badge-xs badge-secondary"
                  data-orientation={badge.value}>{badge.label}</span
                >
              {/each}
              {#if originEventName}
                <span class="text-base-content/60 text-xs">
                  depuis {originEventName}
                </span>
              {/if}
              {#if variant.id === root?.id}
                <span class="badge badge-soft badge-xs badge-primary"
                  >Originale</span
                >
              {/if}
            </div>
          </a>
        {/each}
      </div>
    </div>
  </div>
{/if}
