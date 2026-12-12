<script lang="ts">
  /**
   * Drawer d'ajustement des ingrédients d'une recette pour un repas.
   *
   * Le geste est « ajuster », pas « lire » : ce composant dédié liste les
   * lignes de la recette source aux couverts du repas et permet, par
   * ligne, de substituer (recherche dans le catalogue existant — la
   * création d'ingrédient reste l'affaire de l'éditeur de recette),
   * d'écarter, de rétablir, et d'annoter. La préparation n'est jamais
   * touchée et la recette source non plus : l'ajustement vit sur
   * l'occurrence dans le repas de l'événement.
   *
   * Chaque geste écrit immédiatement la liste complète des ajustements
   * via `onSaveAdjustments` (fourni par la page : le write path du
   * store ; le toast est émis par la page). La clé d'appariement est la
   * `ref` de la ligne — une ligne sans ref n'est pas ajustable, un
   * ajustement sans ligne correspondante est orphelin : il est signalé
   * dans sa propre section et reste rétablissable.
   *
   * Le snapshot du remplaçant porte la quantité pré-remplie depuis la
   * ligne d'origine (quantité « originale » de la ligne, normalisée
   * pour le remplaçant), éditable ensuite via `QuantityInput`. Les
   * couverts scalent à l'affichage comme les lignes sources.
   *
   * L'état initial est lu au montage : l'appelant remonte ce composant
   * à chaque ouverture (une ouverture = des ajustements relus depuis
   * l'occurrence), comme pour les modales de la page.
   */
  import { Search, X } from "@lucide/svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { applyMealIngredientAdjustments } from "$lib/recipes/meal-adjustments";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import { scaleAndFormatIngredient } from "$lib/utils/QuantityFormatter";
  import { UnitConverter } from "$lib/utils/UnitConverter";
  import QuantityInput from "$lib/components/ui/QuantityInput.svelte";
  import type {
    EventMeal,
    EventMealRecipe,
    MealIngredientAdjustment,
  } from "$lib/types/events.d";
  import type {
    Ingredient,
    RecipeForDisplay,
    RecipeIngredient,
  } from "$lib/types/recipes.types";

  interface Props {
    /** Recette source de l'occurrence (ses lignes portent les ajustements). */
    recipe: RecipeForDisplay;
    /** Repas portant l'occurrence. */
    meal: EventMeal;
    /** Occurrence de la recette dans le repas, ajustements actuels inclus. */
    mealRecipe: EventMealRecipe;
    /** Écrit la liste complète des ajustements (vide/absente = effacement). */
    onSaveAdjustments: (
      adjustments: MealIngredientAdjustment[] | undefined,
    ) => void | Promise<void>;
    /** Ferme le drawer (l'état d'ouverture vit côté page). */
    onClose: () => void;
  }

  let { recipe, meal, mealRecipe, onSaveAdjustments, onClose }: Props =
    $props();

  // svelte-ignore state_referenced_locally -- lu au montage, remonté à chaque ouverture par l'appelant
  const initialAdjustments = cloneAdjustments(mealRecipe.adjustments ?? []);

  // Brouillon local : chaque geste le met à jour puis l'écrit aussitôt.
  let draft = $state<MealIngredientAdjustment[]>(initialAdjustments);
  let lastCommitted = $state(JSON.stringify(initialAdjustments));

  let substitutingRef = $state<string | null>(null);
  let searchQueries = $state<Record<string, string>>({});

  const plates = $derived(mealRecipe.plates || recipe.plate || 1);
  const basePlate = $derived.by(() => {
    const plate = recipe.plate ?? 0;
    return plate > 0 ? plate : 1;
  });
  const scaleFactor = $derived(plates / basePlate);

  const orphaned = $derived(
    applyMealIngredientAdjustments(recipe.ingredients, draft).orphaned,
  );

  // Catalogue prêt à la recherche (même garde que l'éditeur de recette).
  $effect(() => {
    if (!recipeDataStore.isInitialized && !recipeDataStore.loading) {
      recipeDataStore.initialize().catch((err) => {
        console.error(
          "[MealIngredientAdjustDrawer] Erreur lors de l'initialisation du catalogue:",
          err,
        );
      });
    }
  });

  function cloneAdjustments(
    list: MealIngredientAdjustment[],
  ): MealIngredientAdjustment[] {
    return JSON.parse(JSON.stringify(list)) as MealIngredientAdjustment[];
  }

  function keyOf(ref: string | undefined): string {
    return ref?.trim() ?? "";
  }

  function adjustmentFor(
    line: RecipeIngredient,
  ): MealIngredientAdjustment | undefined {
    const key = keyOf(line.ref);
    if (!key) return undefined;
    return draft.find((a) => keyOf(a.ref) === key);
  }

  function isSubstituted(
    adjustment: MealIngredientAdjustment | undefined,
  ): adjustment is Extract<MealIngredientAdjustment, { mode: "substituted" }> {
    return adjustment?.mode === "substituted";
  }

  /** Même normalisation qu'à l'enregistrement d'une recette. */
  function normalizeQuantity(line: RecipeIngredient): RecipeIngredient {
    if (!line.originalQuantity || line.originalQuantity <= 0) {
      return {
        ...line,
        normalizedQuantity: 0,
        normalizedUnit: line.originalUnit || "gr.",
      };
    }
    const conversion = UnitConverter.normalize(
      line.originalQuantity,
      line.originalUnit || "",
      line.name,
    );
    return {
      ...line,
      normalizedQuantity: conversion.quantity,
      normalizedUnit: conversion.unit,
    };
  }

  function buildReplacement(
    ingredient: Ingredient,
    line: RecipeIngredient,
  ): RecipeIngredient {
    return normalizeQuantity({
      ref: ingredient.ref,
      name: ingredient.name,
      originalQuantity: line.originalQuantity,
      originalUnit: line.originalUnit,
      normalizedQuantity: 0,
      normalizedUnit: line.originalUnit || "gr.",
      comment: "",
      allergens: [...(ingredient.allergens ?? [])],
      type: ingredient.type || "",
      ...(ingredient.pF !== undefined ? { pF: ingredient.pF } : {}),
      ...(ingredient.pS !== undefined ? { pS: ingredient.pS } : {}),
    });
  }

  /** Lignes sources d'abord (dans leur ordre), orphelins ensuite. */
  function sortForPayload(
    list: MealIngredientAdjustment[],
  ): MealIngredientAdjustment[] {
    const indexOfRef = (ref: string) => {
      const idx = recipe.ingredients.findIndex(
        (line) => keyOf(line.ref) === keyOf(ref),
      );
      return idx === -1 ? recipe.ingredients.length : idx;
    };
    return [...list].sort((a, b) => indexOfRef(a.ref) - indexOfRef(b.ref));
  }

  function commit(next: MealIngredientAdjustment[]) {
    const sorted = sortForPayload(next);
    const payload = cloneAdjustments(sorted);
    const serialized = JSON.stringify(payload);
    if (serialized === lastCommitted) return;
    lastCommitted = serialized;
    draft = sorted;
    void onSaveAdjustments(payload.length ? payload : undefined);
  }

  function commitDraft() {
    commit(draft);
  }

  function upsert(adjustment: MealIngredientAdjustment) {
    const existing = draft.find((a) => keyOf(a.ref) === keyOf(adjustment.ref));
    const withNote =
      adjustment.note === undefined && existing?.note
        ? { ...adjustment, note: existing.note }
        : adjustment;
    commit([
      ...draft.filter((a) => keyOf(a.ref) !== keyOf(adjustment.ref)),
      withNote,
    ]);
  }

  function restore(ref: string) {
    commit(draft.filter((a) => keyOf(a.ref) !== keyOf(ref)));
  }

  function substitute(line: RecipeIngredient, ingredient: Ingredient) {
    upsert({
      ref: line.ref,
      mode: "substituted",
      replacement: buildReplacement(ingredient, line),
    });
    substitutingRef = null;
    searchQueries[line.ref] = "";
  }

  function omit(line: RecipeIngredient) {
    upsert({ ref: line.ref, mode: "omitted" });
  }

  function commitQuantity(ref: string) {
    const adjustment = draft.find((a) => keyOf(a.ref) === keyOf(ref));
    if (!isSubstituted(adjustment)) return;
    adjustment.replacement = normalizeQuantity(adjustment.replacement);
    commit(draft);
  }

  function resultsFor(line: RecipeIngredient) {
    if (substitutingRef !== line.ref) return [];
    return recipeDataStore.searchIngredientsFuzzy(
      searchQueries[line.ref] ?? "",
    );
  }

  function formatScaled(line: RecipeIngredient): string {
    return scaleAndFormatIngredient(
      line.normalizedQuantity,
      line.normalizedUnit,
      scaleFactor,
    ).formatted;
  }
</script>

<div class="space-y-4">
  <div class="flex items-start justify-between gap-3">
    <div>
      <h2 class="text-lg font-semibold">Ajuster les ingrédients</h2>
      <p class="text-base-content/70 text-sm">
        {recipeDisplayName(recipe)} — {plates}
        {plates > 1 ? "couverts" : "couvert"}
      </p>
    </div>
    <button
      type="button"
      class="btn btn-circle btn-ghost btn-sm shrink-0"
      onclick={onClose}
      aria-label="Fermer"
    >
      <X class="h-5 w-5" />
    </button>
  </div>

  {#if recipeDataStore.loading}
    <div class="flex items-center gap-3">
      <span class="loading loading-spinner loading-sm"></span>
      <span class="text-sm">Chargement des ingrédients…</span>
    </div>
  {:else if !recipeDataStore.isInitialized}
    <div class="alert alert-error">
      <span class="text-sm">Impossible de charger les ingrédients.</span>
      <button
        type="button"
        class="btn btn-xs ms-auto"
        onclick={() => void recipeDataStore.initialize().catch(() => {})}
      >
        Réessayer
      </button>
    </div>
  {:else}
    <div class="space-y-3">
      <!-- Clé composite ref+index : une même ref peut porter plusieurs
           lignes (le domaine pur les ajuste toutes ensemble) — la ref
           seule violerait l'unicité des clés Svelte. -->
      {#each recipe.ingredients as line, i (`${line.ref || "ligne"}#${i}`)}
        {@const key = keyOf(line.ref)}
        {@const adjustment = key ? adjustmentFor(line) : undefined}

        <div
          data-line-ref={key || `ligne-${i}`}
          class="card border-base-200 bg-base-100 border shadow-sm"
        >
          <div class="card-body space-y-2 p-3">
            <div class="flex flex-wrap items-center gap-2">
              {#if adjustment?.mode === "omitted"}
                <span class="font-medium line-through opacity-60"
                  >{line.name}</span
                >
                <span class="badge badge-soft badge-warning badge-sm"
                  >Écartée</span
                >
              {:else if isSubstituted(adjustment)}
                <span class="font-medium">{adjustment.replacement.name}</span>
                <span class="text-base-content/60 text-xs">
                  remplace {line.name}
                </span>
                <span class="badge badge-soft badge-info badge-sm"
                  >Substituée</span
                >
              {:else}
                <span class="font-medium">{line.name}</span>
              {/if}

              <span
                class="text-base-content/70 ms-auto text-sm {adjustment?.mode ===
                'omitted'
                  ? 'line-through opacity-60'
                  : ''}"
              >
                {isSubstituted(adjustment)
                  ? formatScaled(adjustment.replacement)
                  : formatScaled(line)}
              </span>
            </div>

            {#if key && adjustment}
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-action="restore"
                  data-ref={key}
                  onclick={() => restore(key)}
                >
                  Rétablir
                </button>
              </div>

              {#if isSubstituted(adjustment)}
                <div onfocusout={() => commitQuantity(key)}>
                  <QuantityInput
                    bind:quantity={adjustment.replacement.originalQuantity}
                    bind:unit={adjustment.replacement.originalUnit}
                  />
                </div>
              {/if}

              <label class="input input-sm w-full">
                <span class="label">Note</span>
                <input
                  type="text"
                  data-action="note"
                  data-ref={key}
                  bind:value={adjustment.note}
                  placeholder="Pour les cuistots du repas…"
                  onfocusout={commitDraft}
                  onchange={commitDraft}
                />
              </label>
            {:else if key}
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-action="substitute"
                  data-ref={key}
                  onclick={() => (substitutingRef = key)}
                >
                  Substituer
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-action="omit"
                  data-ref={key}
                  onclick={() => omit(line)}
                >
                  Écarter
                </button>
              </div>

              {#if substitutingRef === key}
                {@const results = resultsFor(line)}
                <div class="space-y-2">
                  <label class="input w-full">
                    <Search class="h-4 w-4 opacity-50" />
                    <input
                      type="text"
                      data-action="search-input"
                      data-ref={key}
                      bind:value={searchQueries[key]}
                      placeholder="Rechercher un ingrédient…"
                      autocomplete="off"
                    />
                  </label>

                  {#if (searchQueries[key] ?? "").trim()}
                    {#if results.length === 0}
                      <p class="text-base-content/60 px-1 text-sm">
                        Aucun ingrédient trouvé
                      </p>
                    {:else}
                      <div
                        class="border-base-300 max-h-60 overflow-auto rounded-lg border"
                        role="listbox"
                      >
                        {#each results as result (result.ingredient.ref)}
                          <button
                            type="button"
                            class="hover:bg-base-200 flex w-full items-center gap-3 px-3 py-2 text-left"
                            role="option"
                            aria-selected={false}
                            data-action="choose-replacement"
                            data-ref={key}
                            data-candidate-ref={result.ingredient.ref}
                            onclick={() => substitute(line, result.ingredient)}
                          >
                            <span class="text-sm font-medium"
                              >{@html result.highlighted}</span
                            >
                          </button>
                        {/each}
                      </div>
                    {/if}
                  {/if}
                </div>
              {/if}
            {/if}
          </div>
        </div>
      {/each}
    </div>

    {#if orphaned.length > 0}
      <section class="space-y-2">
        <h3 class="text-base-content/70 text-sm font-semibold">
          La recette n'a plus cette ligne
        </h3>
        {#each orphaned as adjustment (adjustment.ref)}
          <div
            data-line-ref={`orphelin-${adjustment.ref}`}
            class="card border-base-300 bg-base-200 border"
          >
            <div class="card-body flex-row flex-wrap items-center gap-2 p-3">
              {#if isSubstituted(adjustment)}
                <span class="font-medium">{adjustment.replacement.name}</span>
                <span class="text-base-content/60 text-xs">
                  remplaçait une ligne retirée
                </span>
                <span class="text-base-content/70 ms-auto text-sm">
                  {formatScaled(adjustment.replacement)}
                </span>
              {:else}
                <span class="font-medium line-through opacity-60"
                  >{adjustment.ref}</span
                >
                <span class="badge badge-soft badge-warning badge-sm"
                  >Écartée</span
                >
              {/if}

              {#if adjustment.note}
                <p class="text-base-content/70 w-full text-sm italic">
                  {adjustment.note}
                </p>
              {/if}

              <button
                type="button"
                class="btn btn-ghost btn-sm ms-auto"
                data-action="restore-orphan"
                data-ref={adjustment.ref}
                onclick={() => restore(adjustment.ref)}
              >
                Rétablir
              </button>
            </div>
          </div>
        {/each}
      </section>
    {/if}
  {/if}
</div>
