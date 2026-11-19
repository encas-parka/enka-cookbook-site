<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { deriveOrientationBadges } from "$lib/recipes/recipe-version-derive";
  import {
    diffRecipes,
    formatChangedItem,
    formatPresenceItem,
    type RecipeDiff,
  } from "$lib/recipes/recipe-diff";
  import type {
    RecipeForDisplay,
    RecipeIndexEntry,
  } from "$lib/types/recipes.types";
  import { navigate, p } from "$lib/router";

  import { SvelteSet } from "svelte/reactivity";
  import { onMount } from "svelte";
  import {
    ArrowUpDown,
    ChevronDown,
    CircleMinus,
    CirclePlus,
    Copy,
    GitBranch,
  } from "@lucide/svelte";

  interface Props {
    recipeId: string;
  }

  let { recipeId }: Props = $props();

  let variants = $state<RecipeIndexEntry[]>([]);
  let root = $state<RecipeIndexEntry | null>(null);
  let loading = $state(true);
  /**
   * Détails (ingrédients + plate) par id — base du diff, chargée en masse
   * après la liste ; leur absence dégrade silencieusement en liste sans diff.
   */
  let detailsById = $state<Record<string, RecipeForDisplay>>({});
  /** Dépliements indépendants : chaque variante se compare sans replier les autres. */
  const expandedIds = new SvelteSet<string>();

  // Charger les variantes
  async function loadVariants() {
    loading = true;
    try {
      const group = await recipesStore.getVariantGroup(recipeId, 2);
      root = group.root;
      variants = group.variants.sort((a, b) =>
        a.title.localeCompare(b.title, "fr-FR"),
      );
      void loadDiffBasis([recipeId, ...variants.map((v) => v.id)]);
    } catch (error) {
      console.error("[RecipeVariants] Erreur chargement:", error);
    } finally {
      loading = false;
    }
  }

  async function loadDiffBasis(ids: string[]) {
    try {
      const details = await recipesStore.getRecipesByUuidsBulk(ids);
      const byId: Record<string, RecipeForDisplay> = {};
      for (const [id, recipe] of details) byId[id] = recipe;
      detailsById = byId;
    } catch (error) {
      console.error(
        "[RecipeVariants] Erreur chargement détails (diff):",
        error,
      );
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

  /**
   * Diff ingrédients d'une variante vs la fiche en cours, ramené aux couverts
   * de cette fiche. Null tant que les détails ne sont pas chargés.
   */
  function diffFor(variant: RecipeIndexEntry): RecipeDiff | null {
    const current = detailsById[recipeId];
    const variantDetails = detailsById[variant.id];
    if (!current || !variantDetails) return null;
    return diffRecipes(
      {
        ingredients: current.ingredients,
        plate: current.plate ?? 1,
      },
      {
        ingredients: variantDetails.ingredients,
        plate: variantDetails.plate ?? 1,
      },
    );
  }

  function toggleExpanded(id: string) {
    if (expandedIds.has(id)) {
      expandedIds.delete(id);
    } else {
      expandedIds.add(id);
    }
  }

  function identicalChipLabel(count: number): string {
    return count > 1 ? "ingrédients identiques" : "ingrédient identique";
  }

  function identicalSummaryLine(count: number): string {
    return count > 1
      ? `les ${count} ingrédients sont identiques`
      : "l'ingrédient est identique";
  }

  function identicalFooterLine(count: number): string {
    return count > 1
      ? `Les ${count} autres ingrédients sont identiques.`
      : "L'autre ingrédient est identique.";
  }

  // Base de comparaison affichée dans le header du diff : couverts de la fiche en cours.
  const basisPlate = $derived(detailsById[recipeId]?.plate ?? null);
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

      <div class="flex flex-col gap-1">
        {#each displayVariants as variant (variant.id)}
          {@const originEventName = resolveOriginEventName(variant)}
          {@const orientationBadges = deriveOrientationBadges(variant)}
          {@const diff = diffFor(variant)}
          {@const isOpen = expandedIds.has(variant.id)}
          <div class="rounded-box px-1 py-0.5" data-variant-id={variant.id}>
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button
                type="button"
                class="btn btn-ghost btn-circle btn-xs -ms-1"
                aria-expanded={isOpen}
                aria-label={`Comparer les ingrédients avec ${variant.title}`}
                title="Comparer les ingrédients"
                data-role="diff-toggle"
                onclick={() => toggleExpanded(variant.id)}
              >
                <ChevronDown
                  class="size-4 transition-transform {isOpen
                    ? 'rotate-180'
                    : ''}"
                  aria-hidden="true"
                />
              </button>

              <a
                class="link link-hover font-medium"
                href={p(`/recipe/${variant.id}`)}
              >
                {variant.title}
              </a>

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

              {#if diff}
                {#if diff.totalChanges === 0}
                  <span
                    class="badge badge-ghost badge-xs"
                    data-role="diff-summary"
                    data-diff-state="identical"
                  >
                    {identicalChipLabel(diff.identicalCount)}
                  </span>
                {:else}
                  {#if diff.added.length > 0}
                    <span
                      class="badge badge-soft badge-success badge-xs"
                      data-role="diff-summary"
                      data-diff-zone="added"
                      aria-label="Ingrédients en plus : {diff.added.length}"
                    >
                      +{diff.added.length}
                    </span>
                  {/if}
                  {#if diff.removed.length > 0}
                    <span
                      class="badge badge-soft badge-error badge-xs"
                      data-role="diff-summary"
                      data-diff-zone="removed"
                      aria-label="Ingrédients en moins : {diff.removed.length}"
                    >
                      -{diff.removed.length}
                    </span>
                  {/if}
                  {#if diff.changed.length > 0}
                    <span
                      class="badge badge-soft badge-warning badge-xs"
                      data-role="diff-summary"
                      data-diff-zone="changed"
                      aria-label="Quantités ajustées : {diff.changed.length}"
                    >
                      {diff.changed.length} quantité{diff.changed.length > 1
                        ? "s"
                        : ""}
                    </span>
                  {/if}
                {/if}
              {/if}
            </div>

            {#if isOpen}
              <div
                class="border-base-200 ms-7 mt-1 border-s ps-3"
                data-role="variant-diff"
              >
                {#if !diff || basisPlate === null}
                  <div
                    class="text-base-content/60 flex items-center gap-2 py-1 text-xs"
                  >
                    <span class="loading loading-xs loading-spinner"></span>
                    Comparaison en cours…
                  </div>
                {:else if diff.totalChanges === 0}
                  <p class="text-base-content/60 py-1 text-xs">
                    Aucune différence d'ingrédient :
                    {identicalSummaryLine(diff.identicalCount)} (pour
                    {basisPlate} couverts).
                  </p>
                {:else}
                  <p class="text-base-content/60 pt-1 text-xs">
                    Ce qui change dans cette version, pour {basisPlate}
                    couverts :
                  </p>
                  {#if diff.added.length > 0}
                    <div
                      class="mt-1 flex flex-wrap items-center gap-1"
                      data-diff-zone="added"
                    >
                      <span
                        class="badge badge-soft badge-sm badge-success gap-1"
                      >
                        <CirclePlus class="size-3" aria-hidden="true" />
                        En plus · {diff.added.length}
                      </span>
                      {#each diff.added as item (item.ref + item.name)}
                        <span
                          class="badge badge-ghost badge-sm"
                          data-diff-kind="added"
                        >
                          {formatPresenceItem(item)}
                        </span>
                      {/each}
                    </div>
                  {/if}
                  {#if diff.removed.length > 0}
                    <div
                      class="mt-1 flex flex-wrap items-center gap-1"
                      data-diff-zone="removed"
                    >
                      <span class="badge badge-soft badge-sm badge-error gap-1">
                        <CircleMinus class="size-3" aria-hidden="true" />
                        En moins · {diff.removed.length}
                      </span>
                      {#each diff.removed as item (item.ref + item.name)}
                        <span
                          class="badge badge-ghost badge-sm"
                          data-diff-kind="removed"
                        >
                          {formatPresenceItem(item)}
                        </span>
                      {/each}
                    </div>
                  {/if}
                  {#if diff.changed.length > 0}
                    <div
                      class="mt-1 flex flex-wrap items-center gap-1"
                      data-diff-zone="changed"
                    >
                      <span
                        class="badge badge-soft badge-sm badge-warning gap-1"
                      >
                        <ArrowUpDown class="size-3" aria-hidden="true" />
                        Quantités ajustées · {diff.changed.length}
                      </span>
                      {#each diff.changed as item (item.ref + item.name)}
                        <span
                          class="badge badge-ghost badge-sm"
                          data-diff-kind="changed"
                        >
                          {formatChangedItem(item)}
                        </span>
                      {/each}
                    </div>
                  {/if}
                  {#if diff.identicalCount > 0}
                    <p class="text-base-content/50 py-1 text-xs">
                      {identicalFooterLine(diff.identicalCount)}
                    </p>
                  {/if}
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
{/if}
