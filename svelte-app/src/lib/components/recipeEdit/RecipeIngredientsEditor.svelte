<script lang="ts">
  import type { RecipeIngredient, Ingredient } from "$lib/types/recipes.types";
  import type { FuzzyIngredientResult } from "$lib/types/recipes.types";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { getProductTypeInfo } from "$lib/utils/products-display";
  import { UnitConverter } from "$lib/utils/UnitConverter";
  import {
    Plus,
    Trash2,
    TriangleAlert,
    Search,
    ChevronDown,
    MessageSquare,
  } from "@lucide/svelte";
  import { nanoid } from "nanoid";
  import CreateIngredientModal from "./CreateIngredientModal.svelte";
  import { toastService } from "@/lib/services/toast.service.svelte";
  import { slide } from "svelte/transition";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";

  // ============================================================================
  // PROPS
  // ============================================================================

  interface Props {
    ingredients: RecipeIngredient[];
    disabled?: boolean;
  }

  let { ingredients = $bindable(), disabled = false }: Props = $props();

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let searchQuery = $state("");
  let selectedIndex = $state(-1);
  let isOpen = $state(false);
  let showAllIngredients = $state(false); // Mode "tout afficher" quand on clique sur toggle
  let containerRef: HTMLDivElement | undefined = $state();
  let inputRef: HTMLInputElement | undefined = $state();

  // Modal de création
  let showCreateModal = $state(false);
  let searchQueryForModal = $state("");

  /** Longueur maximale d'une note d'ingrédient — le détail va dans la préparation. */
  const NOTE_MAX_LENGTH = 54;

  // Éditeurs de note ouverts, par ref d'ingrédient
  let openNoteRefs = $state<Record<string, boolean>>({});
  const noteTriggerRefs: Record<string, HTMLButtonElement | undefined> = {};

  function isNoteOpen(ref: string): boolean {
    return openNoteRefs[ref] === true;
  }

  function toggleNote(ref: string) {
    openNoteRefs[ref] = !openNoteRefs[ref];
  }

  function closeNote(ref: string) {
    openNoteRefs[ref] = false;
  }

  function focusInput(node: HTMLInputElement) {
    node.focus();
  }

  // Recherche fuzzy des ingrédients depuis le store
  let fuzzyResults = $derived.by<FuzzyIngredientResult[]>(() => {
    // Si mode "tout afficher" ou recherche vide, retourner tous les ingrédients sans highlight
    if (showAllIngredients || searchQuery.length === 0) {
      return recipeDataStore.ingredients.map((ing) => ({
        ingredient: ing,
        score: 1,
        highlighted: ing.name,
      }));
    }
    // Sinon recherche fuzzy avec highlight
    return recipeDataStore.searchIngredientsFuzzy(searchQuery);
  });

  // Grouper les ingrédients par type
  let groupedIngredients = $derived.by(() => {
    const groups: Record<string, RecipeIngredient[]> = {};

    ingredients.forEach((ingredient) => {
      const type = ingredient.type || "autres";
      if (!groups[type]) {
        groups[type] = [];
      }
      groups[type].push(ingredient);
    });

    // Trier alphabétiquement dans chaque groupe
    Object.keys(groups).forEach((type) => {
      groups[type].sort((a, b) =>
        a.name.localeCompare(b.name, "fr", { sensitivity: "base" }),
      );
    });

    return groups;
  });

  // Initialiser le recipeDataStore si nécessaire
  $effect(() => {
    if (!recipeDataStore.isInitialized && !recipeDataStore.loading) {
      recipeDataStore.initialize().catch((err) => {
        console.error(
          "[RecipeIngredientsEditor] Erreur lors de l'initialisation du recipeDataStore:",
          err,
        );
      });
    }
  });

  // Gérer le selectedIndex de manière réactive
  $effect(() => {
    const results = fuzzyResults;
    if (results.length > 0 && selectedIndex === -1) {
      selectedIndex = 0;
    } else if (results.length === 0) {
      selectedIndex = -1;
    }
  });

  // Réinitialiser l'index surligné quand les options changent
  $effect(() => {
    const results = fuzzyResults;
    if (results.length > 0 && selectedIndex >= results.length) {
      selectedIndex = 0;
    }
  });

  // Gestion du click outside
  $effect(() => {
    if (isOpen) {
      const handleClickOutside = (event: MouseEvent) => {
        if (containerRef && !containerRef.contains(event.target as Node)) {
          isOpen = false;
          searchQuery = "";
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }
  });

  // ============================================================================
  // FONCTIONS
  // ============================================================================

  function addIngredientFromSearch(ingredientRef: string) {
    const ingredientData = recipeDataStore.getIngredientByRef(ingredientRef);
    if (!ingredientData) return;

    const newIngredient: RecipeIngredient = {
      ref: ingredientRef,
      name: ingredientData.name,
      originalQuantity: 0,
      originalUnit: "gr.",
      normalizedQuantity: 0,
      normalizedUnit: "gr.",
      comment: "",
      allergens: ingredientData.allergens || [],
      type: ingredientData.type || "",
    };

    ingredients = [...ingredients, newIngredient];
    searchQuery = "";
    showAllIngredients = false;
    isOpen = false;
    selectedIndex = -1;

    // Redonner le focus à l'input pour permettre la recherche continue
    inputRef?.focus();

    const typeName = getProductTypeInfo(newIngredient.type).displayName;
    toastService.success(`Ingredient ajouté dans ${typeName}`);
  }

  function openDropdown(showAll = false) {
    if (
      !disabled &&
      !recipeDataStore.loading &&
      recipeDataStore.isInitialized
    ) {
      showAllIngredients = showAll;
      isOpen = true;
      selectedIndex = 0;
    }
  }

  function closeDropdown() {
    isOpen = false;
    searchQuery = "";
    showAllIngredients = false;
    selectedIndex = -1;
  }

  function toggleDropdown() {
    if (isOpen) {
      closeDropdown();
    } else {
      openDropdown(true); // Mode "tout afficher" quand on clique sur toggle
    }
  }

  function removeIngredient(ref: string) {
    ingredients = ingredients.filter((ing) => ing.ref !== ref);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        const results = fuzzyResults;
        if (!isOpen) {
          openDropdown(true);
        } else if (selectedIndex < results.length - 1) {
          selectedIndex++;
        }
        break;

      case "ArrowUp":
        event.preventDefault();
        if (isOpen && selectedIndex > 0) {
          selectedIndex--;
        }
        break;

      case "Enter":
        event.preventDefault();
        const currentResults = fuzzyResults;
        if (isOpen && currentResults.length > 0) {
          addIngredientFromSearch(currentResults[selectedIndex].ingredient.ref);
        } else if (!isOpen) {
          openDropdown(true);
        }
        break;

      case "Escape":
        event.preventDefault();
        closeDropdown();
        inputRef?.blur();
        break;

      case "Tab":
        if (isOpen) {
          closeDropdown();
        }
        break;
    }
  }

  /**
   * Vrai si la quantité est un nombre fini strictement positif.
   * Source unique pour l'alerte du champ et l'aperçu de normalisation.
   */
  function isPositiveQuantity(quantity: number | null | undefined): boolean {
    return (
      typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0
    );
  }

  /**
   * Fonction utilitaire pour obtenir un aperçu de la normalisation
   */
  function getNormalizedPreview(ingredient: RecipeIngredient): string {
    if (!isPositiveQuantity(ingredient.originalQuantity)) {
      return "";
    }

    const conversion = UnitConverter.normalize(
      ingredient.originalQuantity,
      ingredient.originalUnit || "",
      ingredient.name,
    );

    if (!conversion.hasConversion) {
      return "";
    }

    return `≈ ${conversion.quantity} ${conversion.unit}`;
  }

  /**
   * Gère l'événement onBlur pour afficher un aperçu de la normalisation
   */
  function handleQuantityBlur(ingredient: RecipeIngredient) {
    // La normalisation se fera à la sauvegarde, mais on peut afficher un aperçu ici si besoin
    // Cette fonction peut être utilisée pour déclencher des effets visuels si nécessaire
  }

  /**
   * Ouvre la modal de création d'ingrédient
   */
  function openCreateModal() {
    searchQueryForModal = searchQuery.trim();
    showCreateModal = true;
    closeDropdown();
  }

  /**
   * Gère la création d'un ingrédient et l'ajoute à la recette
   */
  function handleIngredientCreated(newIngredient: Ingredient) {
    // Ajouter automatiquement l'ingrédient créé à la recette
    addIngredientFromSearch(newIngredient.ref);
  }
</script>

<div class="space-y-4" id="recipe-ingredients-editor">
  <!-- Indicateur de chargement -->
  {#if recipeDataStore.loading}
    <div class="card border-base-300 bg-base-100 border shadow-sm">
      <div class="card-body p-4">
        <div class="flex items-center gap-3">
          <div class="loading loading-sm loading-spinner"></div>
          <span class="text-sm">Chargement des ingrédients...</span>
        </div>
      </div>
    </div>
  {:else if !recipeDataStore.isInitialized && !recipeDataStore.loading}
    <div class="card border-error/20 bg-error/10 border shadow-sm">
      <div class="card-body p-4">
        <div class="text-error flex items-center gap-3">
          <TriangleAlert class="h-4 w-4" />
          <span class="text-sm">Impossible de charger les ingrédients.</span>
          <button
            type="button"
            class="btn btn-xs ms-auto"
            onclick={() => void recipeDataStore.initialize().catch(() => {})}
          >
            Réessayer
          </button>
        </div>
      </div>
    </div>
  {:else}
    <!-- Recherche et ajout d'ingrédient -->
    <div class="card border-base-300 bg-base-100 border shadow-sm">
      <div class="card-body gap-3 p-3">
        <div class="flex items-center gap-2 font-bold">
          <Plus class="text-primary h-4 w-4" />
          Ajouter un ingrédient
        </div>

        <div class="mt-2" bind:this={containerRef}>
          <div class="relative">
            <!-- Input container -->
            <div
              class="input flex w-full items-center gap-2 pr-10 {disabled
                ? 'input-disabled'
                : ''}"
            >
              <Search class="h-4 w-4 opacity-50" />
              <input
                bind:this={inputRef}
                type="text"
                bind:value={searchQuery}
                placeholder="Rechercher un ingrédient..."
                {disabled}
                class="w-full bg-transparent outline-none"
                oninput={() => {
                  if (!isOpen && searchQuery.length > 0) {
                    openDropdown(false); // Mode filtré pendant la frappe
                  }
                }}
                onkeydown={handleKeydown}
                autocomplete="off"
                role="combobox"
                aria-expanded={isOpen}
                aria-controls="ingredients-list"
                aria-activedescendant={isOpen
                  ? `ingredient-${selectedIndex}`
                  : undefined}
              />
            </div>

            <!-- Dropdown toggle button -->
            <button
              type="button"
              class="btn btn-ghost btn-sm absolute top-1/2 right-1 -translate-y-1/2"
              onclick={toggleDropdown}
              {disabled}
              aria-label={isOpen ? "Fermer le menu" : "Ouvrir le menu"}
            >
              <ChevronDown
                class="h-4 w-4 transition-transform {isOpen
                  ? 'rotate-180'
                  : ''}"
              />
            </button>

            <!-- Dropdown options -->
            {#if isOpen}
              {const results = $derived(fuzzyResults)}

              <div
                id="ingredients-list"
                class="border-base-300 bg-base-100 absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border shadow-lg"
                role="listbox"
              >
                {#if results.length === 0}
                  <div class="text-base-content/50 px-4 py-2 text-sm">
                    Aucun ingrédient trouvé
                  </div>

                  <!-- Option "Créer" -->
                  {#if searchQuery.trim().length > 0}
                    <div class="border-base-300 mt-1 border-t pt-1">
                      <button
                        type="button"
                        class="text-primary hover:bg-primary/20 flex w-full items-center gap-3 px-4 py-3 text-left hover:cursor-pointer"
                        onclick={() => openCreateModal()}
                        {disabled}
                      >
                        <Plus class="h-4 w-4" />
                        <span class="text-sm font-medium"
                          >Créer un nouvel ingrédient...</span
                        >
                        <span class="text-base-content/50 text-xs"
                          >"{searchQuery}"</span
                        >
                      </button>
                    </div>
                  {/if}
                {:else}
                  {#each results as result, index (result.ingredient.ref)}
                    <button
                      type="button"
                      id="ingredient-{index}"
                      class="hover:bg-base-200 flex w-full items-center gap-3 px-4 py-3 text-left hover:cursor-pointer {index ===
                      selectedIndex
                        ? 'bg-base-200'
                        : ''}"
                      onclick={() =>
                        addIngredientFromSearch(result.ingredient.ref)}
                      onmouseenter={() => (selectedIndex = index)}
                      role="option"
                      aria-selected={index === selectedIndex}
                      {disabled}
                    >
                      <div class="flex-1">
                        <span class="fuzzysort-highlight text-sm font-medium"
                          >{@html result.highlighted}</span
                        >
                        {#if result.ingredient.type}
                          <span
                            class="badge badge-outline badge-xs ml-2 align-middle"
                          >
                            {getProductTypeInfo(result.ingredient.type)
                              .displayName}
                          </span>
                        {/if}
                      </div>
                    </button>
                  {/each}

                  <!-- Option "Créer" après les résultats -->
                  {#if searchQuery.trim().length > 0}
                    <div class="border-base-300 mt-1 border-t pt-1">
                      <button
                        type="button"
                        class="text-primary hover:bg-primary/20 flex w-full items-center gap-3 px-4 py-3 text-left hover:cursor-pointer"
                        onclick={() => openCreateModal()}
                        {disabled}
                      >
                        <Plus class="h-4 w-4" />
                        <span class="text-sm font-medium"
                          >Créer un nouvel ingrédient...</span
                        >
                      </button>
                    </div>
                  {/if}
                {/if}
              </div>
            {/if}
          </div>
        </div>
      </div>
    </div>
  {/if}

  <!-- Liste des ingrédients groupés par type -->
  {#if ingredients.length > 0}
    {#each Object.entries(groupedIngredients) as [type, typeIngredients] (type)}
      {const typeInfo = $derived(getProductTypeInfo(type))}
      {const TypeIcon = $derived(typeInfo.icon)}

      <!-- Card pour le type -->
      <div class="card border-base-300 bg-base-300 border shadow-sm">
        <div class="card-body p-2">
          <div
            class="card-title text-secondary/80 flex items-center gap-2 px-4 text-sm font-semibold"
          >
            <TypeIcon class="h-4 w-4" />
            {typeInfo.displayName}
            <span class="badge badge-soft badge-xs badge-primary"
              >{typeIngredients.length}</span
            >
          </div>

          <!-- Liste des ingrédients de ce type -->
          <div class="space-y-3">
            {#each typeIngredients as ingredient, index (index)}
              {const preview = $derived(getNormalizedPreview(ingredient))}
              {const quantityWarning = $derived(
                !isPositiveQuantity(ingredient.originalQuantity),
              )}
              {const noteOpen = $derived(isNoteOpen(ingredient.ref))}
              {const hasNote = $derived(
                (ingredient.comment ?? "").trim().length > 0,
              )}
              {const noteTooLong = $derived(
                (ingredient.comment ?? "").length >= NOTE_MAX_LENGTH,
              )}

              <div
                class={[
                  "card border-base-200 bg-base-100 border shadow-sm",
                  { "ring-warning ring-2": quantityWarning },
                ]}
                transition:slide
              >
                <div class="card-body p-3">
                  <div class="flex items-start justify-between gap-3">
                    <!-- Contenu principal -->
                    <div class="flex-1 space-y-2">
                      <!-- Nom + quantité & unit -->
                      <div class="flex flex-wrap gap-2">
                        <div
                          class="flex flex-1 flex-wrap items-center justify-between gap-2"
                        >
                          <div
                            class="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2"
                          >
                            <div class="text-sm font-medium">
                              {ingredient.name}
                            </div>

                            <div class="flex flex-wrap items-center gap-2">
                              <label
                                class={[
                                  "input input-sm w-fit",
                                  { "input-warning": quantityWarning },
                                ]}
                              >
                                <span class="label text-base-content/80"
                                  >Quantité</span
                                >
                                <div class="flex items-center gap-1">
                                  <input
                                    type="number"
                                    {@attach selectOnFocus}
                                    class="w-16"
                                    bind:value={ingredient.originalQuantity}
                                    min="0"
                                    step="0.1"
                                    placeholder="0"
                                    onblur={() =>
                                      handleQuantityBlur(ingredient)}
                                    disabled={ingredient.originalUnit ===
                                      "au goût"}
                                  />
                                </div>
                              </label>
                              <label class="select select-sm w-fit">
                                <span class="label text-base-content/80"
                                  >unité</span
                                >
                                <select
                                  bind:value={ingredient.originalUnit}
                                  class="text-center"
                                  {disabled}
                                  onblur={() => handleQuantityBlur(ingredient)}
                                  onchange={() => {
                                    if (ingredient.originalUnit === "au goût")
                                      ingredient.originalQuantity = 1;
                                  }}
                                >
                                  <option value="kg">Kg</option>
                                  <option value="gr.">gr.</option>
                                  <option value="unité">unité</option>
                                  <option value="l.">l.</option>
                                  <option value="ml">ml</option>
                                  <option value="c. à soupe">c. à soupe</option>
                                  <option value="c. à café">c. à café</option>
                                  <option value="pincées">pincées</option>
                                  <option value="tête·s">tête·s</option>
                                  <option value="gousse·s">gousse·s</option>
                                  <option value="bottes">bottes</option>
                                  <option value="au goût">au goût</option>
                                </select>
                              </label>
                            </div>
                          </div>
                          <!-- Actions de la ligne : note + supprimer -->
                          <div class="flex shrink-0 items-center gap-1">
                            {#if !disabled}
                              <button
                                type="button"
                                class="btn btn-ghost btn-sm text-base-content/70 hover:text-base-content h-8 min-w-0 px-2 font-normal"
                                aria-expanded={noteOpen}
                                bind:this={noteTriggerRefs[ingredient.ref]}
                                onclick={() => toggleNote(ingredient.ref)}
                              >
                                <MessageSquare class="h-4 w-4 shrink-0" />
                                {#if hasNote}
                                  <span class="sr-only"
                                    >Note de {ingredient.name} :
                                  </span>
                                  <span class="max-w-24 truncate sm:max-w-40"
                                    >{ingredient.comment.trim()}</span
                                  >
                                {:else}
                                  <span>Note</span>
                                  <span class="sr-only"
                                    > pour {ingredient.name}</span
                                  >
                                {/if}
                              </button>
                            {:else if hasNote}
                              <span
                                class="text-base-content/70 flex min-w-0 items-center gap-1 px-2 text-sm"
                              >
                                <MessageSquare class="h-4 w-4 shrink-0" />
                                <span class="max-w-24 truncate sm:max-w-40"
                                  >{ingredient.comment.trim()}</span
                                >
                              </span>
                            {/if}
                            <button
                              class="btn btn-square btn-ghost text-error btn-sm"
                              onclick={() => removeIngredient(ingredient.ref)}
                              title="Supprimer cet ingrédient"
                              {disabled}
                            >
                              <Trash2 class="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <!-- Aperçu de la normalisation -->
                        {#if preview}
                          <div class="text-base-content/60 text-xs italic">
                            {preview}
                          </div>
                        {/if}
                      </div>

                      <!-- Commentaire -->
                      {#if !disabled && noteOpen}
                        <div class="space-y-1">
                          <label
                            class={[
                              "input input-sm w-full",
                              { "input-warning": noteTooLong },
                            ]}
                          >
                            <span class="label">Note</span>
                            <input
                              type="text"
                              {@attach focusInput}
                              bind:value={ingredient.comment}
                              placeholder="Ex: pour la sauce..."
                              maxlength={NOTE_MAX_LENGTH}
                              aria-label={`Note pour ${ingredient.name}`}
                              aria-describedby={noteTooLong
                                ? `note-hint-${ingredient.ref}`
                                : undefined}
                              onkeydown={(e) => {
                                if (e.key !== "Escape") return;
                                e.stopPropagation();
                                closeNote(ingredient.ref);
                                noteTriggerRefs[ingredient.ref]?.focus();
                              }}
                            />
                          </label>
                          {#if noteTooLong}
                            <p
                              id={`note-hint-${ingredient.ref}`}
                              class="text-warning text-xs"
                              role="status"
                            >
                              C'est trop long, indique-le en prépa.
                            </p>
                          {/if}
                        </div>
                      {/if}
                    </div>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        </div>
      </div>
    {/each}
  {/if}
</div>

<!-- Modal de création d'ingrédient -->
<CreateIngredientModal
  bind:open={showCreateModal}
  initialName={searchQueryForModal}
  onIngredientCreated={handleIngredientCreated}
  onUseExisting={handleIngredientCreated}
/>
