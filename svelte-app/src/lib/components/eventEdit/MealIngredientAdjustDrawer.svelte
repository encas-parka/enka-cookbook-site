<script module lang="ts">
  export const DISCARD_ADJUSTMENTS_MESSAGE =
    "Vous avez des ajustements non enregistrés. Voulez-vous fermer sans enregistrer ?";

  /**
   * Garde de fermeture sur brouillon modifié : confirmation native,
   * `true` quand la fermeture peut procéder (propre ou confirmée).
   * Partagée entre les boutons du drawer et la page (overlay/Échap).
   */
  export function confirmDiscardAdjustments(dirty: boolean): boolean {
    return !dirty || confirm(DISCARD_ADJUSTMENTS_MESSAGE);
  }
</script>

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
   * Les gestes ne font que modifier un brouillon local : rien n'est
   * écrit avant « Enregistrer », qui émet la liste complète des
   * ajustements via `onSaveAdjustments` (fourni par la page : le write
   * path du store ; le toast est émis par la page). « Annuler » jette
   * le brouillon. Toute fermeture avec un brouillon modifié est gardée
   * côté page (confirmation native). La clé d'appariement est la `ref`
   * de la ligne — une ligne sans ref n'est pas ajustable, un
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
  import { Pencil, Search, Trash2, X } from "@lucide/svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { applyMealIngredientAdjustments } from "$lib/recipes/meal-adjustments";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import { scaleAndFormatIngredient } from "$lib/utils/QuantityFormatter";
  import { UnitConverter } from "$lib/utils/UnitConverter";
  import { getProductTypeInfo } from "$lib/utils/products-display";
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
    /**
     * Écrit la liste complète des ajustements (vide/absente = effacement).
     * Résout `false` quand l'écriture a échoué (le drawer reste ouvert).
     */
    onSaveAdjustments: (
      adjustments: MealIngredientAdjustment[] | undefined,
    ) => void | Promise<void | boolean>;
    /**
     * Ferme le drawer (l'état d'ouverture vit côté page) : `true` après
     * un enregistrement réussi, `false` pour un abandon — la page garde
     * les fermetures sur brouillon modifié.
     */
    onClose: (saved: boolean) => void;
    /** Signale le caractère modifié du brouillon (gardes de fermeture). */
    onDirtyChange?: (dirty: boolean) => void;
  }

  let {
    recipe,
    meal,
    mealRecipe,
    onSaveAdjustments,
    onClose,
    onDirtyChange = undefined,
  }: Props = $props();

  // svelte-ignore state_referenced_locally -- lu au montage, remonté à chaque ouverture par l'appelant
  const initialAdjustments = cloneAdjustments(mealRecipe.adjustments ?? []);
  const initialSerialized = JSON.stringify(sortForPayload(initialAdjustments));

  // Brouillon local : les gestes le modifient sans rien écrire.
  let draft = $state<MealIngredientAdjustment[]>(initialAdjustments);
  let saving = $state(false);

  const dirty = $derived(
    JSON.stringify(sortForPayload(draft)) !== initialSerialized,
  );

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

  $effect(() => {
    onDirtyChange?.(dirty);
  });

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

  function upsert(adjustment: MealIngredientAdjustment) {
    const existing = draft.find((a) => keyOf(a.ref) === keyOf(adjustment.ref));
    const withNote =
      adjustment.note === undefined && existing?.note
        ? { ...adjustment, note: existing.note }
        : adjustment;
    draft = [
      ...draft.filter((a) => keyOf(a.ref) !== keyOf(adjustment.ref)),
      withNote,
    ];
  }

  function restore(ref: string) {
    draft = draft.filter((a) => keyOf(a.ref) !== keyOf(ref));
  }

  /**
   * Enregistre le brouillon puis ferme ; en cas d'échec d'écriture le
   * drawer reste ouvert avec le brouillon intact. Sans modification,
   * ferme sans écrire.
   */
  async function save() {
    if (saving) return;
    if (!dirty) {
      onClose(true);
      return;
    }
    saving = true;
    try {
      const payload = cloneAdjustments(sortForPayload(draft));
      const result = await onSaveAdjustments(
        payload.length ? payload : undefined,
      );
      if (result !== false) onClose(true);
    } catch {
      // L'appelant surface déjà l'erreur (toast) : on reste ouvert.
    } finally {
      saving = false;
    }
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

  /** Recalcule la normalisation de la quantité éditée (brouillon seul). */
  function normalizeEditedQuantity(ref: string) {
    const adjustment = draft.find((a) => keyOf(a.ref) === keyOf(ref));
    if (!isSubstituted(adjustment)) return;
    adjustment.replacement = normalizeQuantity(adjustment.replacement);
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

  /** Focus le champ de recherche dès son apparition (clic « Substituer »). */
  function focusOnMount(node: HTMLInputElement) {
    node.focus();
  }
</script>

<div class="flex h-full min-h-0 min-w-0 flex-col">
  <!-- Header et barre d'actions hors zone scrollée : toujours visibles,
       collés aux bords du drawer (la page ne fournit qu'un conteneur
       pleine hauteur sans scroll ; la marge haute y dégage la HeaderNav). -->
  <header
    class="border-base-200 flex shrink-0 items-start justify-between gap-3 border-b py-3"
  >
    <div class="min-w-0">
      <h2 class="text-lg font-semibold">Ajuster les ingrédients</h2>
      <p class="text-base-content/70 text-sm">
        {recipeDisplayName(recipe)} — {plates}
        {plates > 1 ? "couverts" : "couvert"}
      </p>
    </div>
    <button
      type="button"
      class="btn btn-circle btn-ghost btn-sm shrink-0"
      onclick={() => {
        if (confirmDiscardAdjustments(dirty)) onClose(false);
      }}
      aria-label="Fermer"
    >
      <X class="h-5 w-5" />
    </button>
  </header>

  <div class="min-h-0 min-w-0 flex-1 overflow-y-auto py-3">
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
      <div>
        <!-- Clé composite ref+index : une même ref peut porter plusieurs
           lignes (le domaine pur les ajuste toutes ensemble) — la ref
           seule violerait l'unicité des clés Svelte. -->
        {#each recipe.ingredients as line, i (`${line.ref || "ligne"}#${i}`)}
          {@const key = keyOf(line.ref)}
          {@const adjustment = key ? adjustmentFor(line) : undefined}
          {@const displayedType = isSubstituted(adjustment)
            ? adjustment.replacement.type
            : line.type}
          {@const TypeIcon = getProductTypeInfo(displayedType ?? "").icon}

          <div
            data-line-ref={key || `ligne-${i}`}
            class="border-base-200 border-b px-1 py-2"
          >
            <div class="flex items-center gap-2">
              <TypeIcon
                class="text-base-content/50 size-4 shrink-0"
                aria-hidden="true"
              />
              {#if adjustment?.mode === "omitted"}
                <span
                  class="min-w-0 truncate font-medium line-through opacity-60"
                  >{line.name}</span
                >
              {:else if isSubstituted(adjustment)}
                <span class="min-w-0 truncate font-medium"
                  >{adjustment.replacement.name}</span
                >
                <span class="text-base-content/60 min-w-0 truncate text-xs">
                  remplace {line.name}
                </span>
              {:else}
                <span class="min-w-0 truncate font-medium">{line.name}</span>
              {/if}

              <span
                class="text-base-content/70 shrink-0 text-sm {adjustment?.mode ===
                'omitted'
                  ? 'line-through opacity-60'
                  : ''}"
              >
                {isSubstituted(adjustment)
                  ? formatScaled(adjustment.replacement)
                  : formatScaled(line)}
              </span>

              <div class="ms-auto flex shrink-0 items-center gap-1">
                {#if key && adjustment}
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    data-action="restore"
                    data-ref={key}
                    onclick={() => restore(key)}
                  >
                    Rétablir
                  </button>
                {:else if key}
                  <button
                    type="button"
                    class="btn btn-circle btn-ghost btn-sm"
                    data-action="substitute"
                    data-ref={key}
                    title="Substituer"
                    aria-label="Substituer {line.name}"
                    onclick={() => (substitutingRef = key)}
                  >
                    <Pencil class="size-4" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-circle btn-ghost text-error btn-sm"
                    data-action="omit"
                    data-ref={key}
                    title="Écarter"
                    aria-label="Écarter {line.name}"
                    onclick={() => omit(line)}
                  >
                    <Trash2 class="size-4" />
                  </button>
                {/if}
              </div>
            </div>

            {#if key && adjustment}
              <div class="mt-2 flex flex-wrap items-end gap-2 ps-6">
                {#if isSubstituted(adjustment)}
                  <!-- min-w-0 sur le fieldset de QuantityInput (min-content
                       par défaut) : sans lui, la ligne déborde du drawer. -->
                  <div
                    class="min-w-0 [&_fieldset]:min-w-0"
                    onfocusout={() => normalizeEditedQuantity(key)}
                  >
                    <QuantityInput
                      bind:quantity={adjustment.replacement.originalQuantity}
                      bind:unit={adjustment.replacement.originalUnit}
                    />
                  </div>
                {/if}

                <label class="input input-sm min-w-40 flex-1">
                  <span class="label">Note</span>
                  <input
                    type="text"
                    data-action="note"
                    data-ref={key}
                    bind:value={adjustment.note}
                    placeholder="Pour les cuistots du repas…"
                  />
                </label>
              </div>
            {:else if key}
              {#if substitutingRef === key}
                {@const results = resultsFor(line)}
                <div class="mt-2 space-y-2 ps-6">
                  <label class="input w-full">
                    <Search class="h-4 w-4 opacity-50" />
                    <input
                      type="text"
                      data-action="search-input"
                      data-ref={key}
                      bind:value={searchQueries[key]}
                      placeholder="Rechercher un ingrédient…"
                      autocomplete="off"
                      use:focusOnMount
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
        {/each}
      </div>

      {#if orphaned.length > 0}
        <section class="mt-4">
          <h3 class="text-base-content/70 px-1 text-sm font-semibold">
            La recette n'a plus cette ligne
          </h3>
          {#each orphaned as adjustment (adjustment.ref)}
            {@const OrphanTypeIcon = getProductTypeInfo(
              isSubstituted(adjustment) ? adjustment.replacement.type : "",
            ).icon}
            <div
              data-line-ref={`orphelin-${adjustment.ref}`}
              class="border-base-200 border-b px-1 py-2"
            >
              <div class="flex items-center gap-2">
                <OrphanTypeIcon
                  class="text-base-content/50 size-4 shrink-0"
                  aria-hidden="true"
                />
                {#if isSubstituted(adjustment)}
                  <span class="min-w-0 truncate font-medium"
                    >{adjustment.replacement.name}</span
                  >
                  <span class="text-base-content/60 min-w-0 truncate text-xs">
                    remplaçait une ligne retirée
                  </span>
                  <span class="text-base-content/70 shrink-0 text-sm">
                    {formatScaled(adjustment.replacement)}
                  </span>
                {:else}
                  <span
                    class="min-w-0 truncate font-medium line-through opacity-60"
                    >{adjustment.ref}</span
                  >
                {/if}

                <button
                  type="button"
                  class="btn btn-ghost btn-sm ms-auto shrink-0"
                  data-action="restore-orphan"
                  data-ref={adjustment.ref}
                  onclick={() => restore(adjustment.ref)}
                >
                  Rétablir
                </button>
              </div>

              {#if adjustment.note}
                <p class="text-base-content/70 ps-6 text-sm italic">
                  {adjustment.note}
                </p>
              {/if}
            </div>
          {/each}
        </section>
      {/if}
    {/if}
  </div>

  <!-- Barre d'actions hors zone scrollée, collée au bas du drawer : les
       deux boutons ferment (annuler après confirmation si brouillon
       modifié, gardée côté page). -->
  <div
    class="border-base-200 flex shrink-0 items-center justify-end gap-2 border-t py-3"
  >
    <button
      type="button"
      class="btn btn-ghost"
      data-action="cancel"
      disabled={saving}
      onclick={() => {
        if (confirmDiscardAdjustments(dirty)) onClose(false);
      }}
    >
      Annuler
    </button>
    <button
      type="button"
      class="btn btn-primary"
      data-action="save"
      disabled={saving}
      onclick={save}
    >
      {saving ? "Enregistrement…" : "Enregistrer"}
    </button>
  </div>
</div>
