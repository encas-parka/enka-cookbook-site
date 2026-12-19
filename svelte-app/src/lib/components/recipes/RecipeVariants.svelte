<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { deriveOrientationBadges } from "$lib/recipes/recipe-version-derive";
  import {
    diffRecipes,
    formatChangedItem,
    formatPresenceItem,
    type IngredientDiff,
    type RecipeDiff,
  } from "$lib/recipes/recipe-diff";
  import type {
    RecipeForDisplay,
    RecipeIndexEntry,
  } from "$lib/types/recipes.types";
  import { navigate, p } from "$lib/router";

  import RecipeRegimeBadges from "./RecipeRegimeBadges.svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { onMount } from "svelte";
  import {
    ArrowUpDown,
    ChevronDown,
    CircleMinus,
    CirclePlus,
    ExternalLink,
    GitBranch,
    GitFork,
  } from "@lucide/svelte";

  interface Props {
    recipeId: string;
    /**
     * Sans chrome de carte : le composant est monté dans le panneau dépliant
     * d'une RecipeCard, qui porte déjà le décompte et l'habillage.
     */
    embedded?: boolean;
    /**
     * Compte des variantes affichées (hors recette courante), remonté une fois
     * le groupe chargé — le rail d'ancres n'ouvre son entrée « Variantes » que
     * s'il est non nul. Aucun effet sur le rendu, embarqué compris : un
     * appelant sans rail le laisse absent.
     */
    onCountChange?: (count: number) => void;
  }

  let {
    recipeId,
    embedded = false,
    onCountChange = undefined,
  }: Props = $props();

  let variants = $state<RecipeIndexEntry[]>([]);
  let root = $state<RecipeIndexEntry | null>(null);
  let loading = $state(true);
  /**
   * Détails (ingrédients + plate) par id — base du diff, chargée en masse
   * après la liste ; leur absence dégrade silencieusement en liste sans diff.
   */
  let detailsById = $state<Record<string, RecipeForDisplay>>({});
  /**
   * Dépliements indépendants : chaque variante se compare sans replier les
   * autres. Tout est déplié par défaut, la bascule du header replie l'ensemble.
   */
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
      expandedIds.clear();
      for (const entry of variants) {
        if (entry.id !== recipeId) expandedIds.add(entry.id);
      }
      onCountChange?.(variants.filter((entry) => entry.id !== recipeId).length);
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

  const allExpanded = $derived(
    displayVariants.length > 0 &&
      displayVariants.every((v) => expandedIds.has(v.id)),
  );

  function toggleExpanded(id: string) {
    if (expandedIds.has(id)) {
      expandedIds.delete(id);
    } else {
      expandedIds.add(id);
    }
  }

  function toggleAll() {
    if (allExpanded) {
      expandedIds.clear();
    } else {
      for (const entry of displayVariants) expandedIds.add(entry.id);
    }
  }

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

  /**
   * Couleurs directionnelles : vert = en hausse, orange = en baisse, neutre
   * quand les unités sont incommensurables (pas de delta).
   */
  function changedDirection(item: IngredientDiff): "up" | "down" | "flat" {
    if (item.unitMismatch || item.delta === undefined || item.delta === 0) {
      return "flat";
    }
    return item.delta > 0 ? "up" : "down";
  }

  function changedItemClass(item: IngredientDiff): string {
    const direction = changedDirection(item);
    if (direction === "up") return "badge badge-soft badge-sm badge-success";
    if (direction === "down") return "badge badge-soft badge-sm badge-warning";
    return "badge badge-ghost badge-sm";
  }

  function changedUpCount(diff: RecipeDiff): number {
    return diff.changed.filter((i) => changedDirection(i) === "up").length;
  }

  function changedDownCount(diff: RecipeDiff): number {
    return diff.changed.filter((i) => changedDirection(i) === "down").length;
  }

  function directionChipLabel(count: number, direction: "up" | "down"): string {
    const plural = count > 1 ? "s" : "";
    return direction === "up"
      ? `${count} quantité${plural} en hausse`
      : `${count} quantité${plural} en baisse`;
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

{#snippet correctionBanner()}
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
{/snippet}

{#snippet variantList()}
  <div class="flex flex-col gap-1">
    {#each displayVariants as variant (variant.id)}
      {const originEventName = $derived(resolveOriginEventName(variant))}
      {const orientationBadges = $derived(deriveOrientationBadges(variant))}
      {const diff = $derived(diffFor(variant))}
      {const isOpen = $derived(expandedIds.has(variant.id))}
      <div
        class="rounded-box bg-base-100 px-1 py-0.5"
        data-variant-id={variant.id}
      >
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="btn btn-ghost h-auto min-h-0 flex-1 flex-wrap justify-start gap-x-2 gap-y-1 px-1 py-1 text-left font-normal"
            aria-expanded={isOpen}
            aria-label={`Comparer les ingrédients avec ${variant.title}`}
            data-role="diff-toggle"
            onclick={() => toggleExpanded(variant.id)}
          >
            <ChevronDown
              class="size-4 shrink-0 transition-transform {isOpen
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            />
            <span class="font-medium">{variant.title}</span>

            {#if variant.versionLabel}
              <span class="badge badge-ghost badge-sm">
                {variant.versionLabel}
              </span>
            {/if}
            {#each orientationBadges as badge (badge.value)}
              <span
                class="badge badge-soft badge-sm badge-secondary"
                data-orientation={badge.value}>{badge.label}</span
              >
            {/each}
            {#if originEventName}
              <span class="text-base-content/60 text-xs">
                depuis {originEventName}
              </span>
            {/if}
            {#if variant.id === root?.id}
              <span class="badge badge-soft badge-sm badge-primary"
                >Originale</span
              >
            {/if}

            {#if diff}
              {#if diff.totalChanges === 0}
                <span
                  class="badge badge-ghost badge-sm"
                  data-role="diff-summary"
                  data-diff-state="identical"
                >
                  {identicalChipLabel(diff.identicalCount)}
                </span>
              {:else}
                {const upCount = $derived(changedUpCount(diff))}
                {const downCount = $derived(changedDownCount(diff))}
                {#if diff.added.length > 0}
                  <span
                    class="badge badge-soft badge-success badge-sm"
                    data-role="diff-summary"
                    data-diff-zone="added"
                    aria-label="Ingrédients en plus : {diff.added.length}"
                  >
                    +{diff.added.length}
                  </span>
                {/if}
                {#if diff.removed.length > 0}
                  <span
                    class="badge badge-soft badge-error badge-sm"
                    data-role="diff-summary"
                    data-diff-zone="removed"
                    aria-label="Ingrédients en moins : {diff.removed.length}"
                  >
                    -{diff.removed.length}
                  </span>
                {/if}
                {#if upCount > 0}
                  <span
                    class="badge badge-soft badge-success badge-sm"
                    data-role="diff-summary"
                    data-diff-zone="changed"
                    data-diff-dir="up"
                    aria-label="Quantités en hausse : {upCount}"
                  >
                    {directionChipLabel(upCount, "up")}
                  </span>
                {/if}
                {#if downCount > 0}
                  <span
                    class="badge badge-soft badge-warning badge-sm"
                    data-role="diff-summary"
                    data-diff-zone="changed"
                    data-diff-dir="down"
                    aria-label="Quantités en baisse : {downCount}"
                  >
                    {directionChipLabel(downCount, "down")}
                  </span>
                {/if}
              {/if}
            {/if}

            <RecipeRegimeBadges
              regimes={variant.regime ?? []}
              iconOnly={true}
            />
          </button>

          <a
            class="btn btn-ghost btn-circle btn-sm"
            href={p(`/recipe/${variant.id}`)}
            aria-label={`Ouvrir la fiche ${variant.title}`}
            title="Ouvrir la fiche"
            data-role="variant-open"
          >
            <ExternalLink class="size-4" aria-hidden="true" />
          </a>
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
                  class="bg-success/5 mt-1 flex flex-wrap items-center gap-1 p-1"
                  data-diff-zone="added"
                >
                  <span class="text-success flex gap-1 text-sm font-medium">
                    <CirclePlus class="size-4" aria-hidden="true" />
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
                  class="bg-error/5 mt-1 flex flex-wrap items-center gap-1 rounded p-1"
                  data-diff-zone="removed"
                >
                  <span
                    class="text-error flex items-center gap-1 text-sm font-medium"
                  >
                    <CircleMinus class="inline size-4" aria-hidden="true" />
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
                  class="mt-1 flex flex-wrap items-center gap-1 rounded p-1"
                  data-diff-zone="changed"
                >
                  <span class="text-neutral/80 flex gap-1 text-sm font-medium">
                    <ArrowUpDown class="size-4" aria-hidden="true" />
                    Quantités ajustées · {diff.changed.length}
                  </span>
                  {#each diff.changed as item (item.ref + item.name)}
                    <span
                      class={changedItemClass(item)}
                      data-diff-kind="changed"
                      data-diff-dir={changedDirection(item)}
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
{/snippet}

{#snippet toggleAllButton()}
  <button
    type="button"
    class="btn btn-link btn-xs"
    data-role="diff-toggle-all"
    onclick={toggleAll}
  >
    {allExpanded ? "Tout replier" : "Tout déplier"}
  </button>
{/snippet}

{#if loading}
  {#if embedded}
    <div class="py-2 text-center">
      <div class="loading loading-sm loading-spinner"></div>
    </div>
  {:else}
    <section
      class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
      data-section="recipe-variants"
    >
      <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3
          class="text-primary flex items-center gap-2 text-base font-semibold"
        >
          <GitFork class="size-4 shrink-0" /> Variantes
        </h3>
      </header>
      <div class="py-2 text-center">
        <div class="loading loading-sm loading-spinner"></div>
      </div>
    </section>
  {/if}
{:else if displayVariants.length > 0}
  {#if embedded}
    <div class="flex flex-col gap-2" data-role="variants-embedded">
      {@render correctionBanner()}
      {@render variantList()}
    </div>
  {:else}
    <section
      class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
      data-section="recipe-variants"
    >
      <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3
          class="text-primary flex items-center gap-2 text-base font-semibold"
        >
          <GitFork class="size-4 shrink-0" />
          {displayVariants.length} variante{displayVariants.length > 1
            ? "s"
            : ""}
        </h3>
        {@render toggleAllButton()}
      </header>
      {@render correctionBanner()}
      {@render variantList()}
    </section>
  {/if}
{/if}
