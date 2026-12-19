<script lang="ts">
  import { untrack } from "svelte";
  import {
    Plus,
    X,
    TriangleAlert,
    Thermometer,
    Snowflake,
    Refrigerator,
    PackagePlus,
  } from "@lucide/svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import type { FuzzyIngredientResult } from "$lib/types/recipes.types";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { getProductTypeInfo } from "$lib/utils/products-display";

  /** Vie de la modale : une création resoumise garde son id. */
  const createIntent = new IntentKey("ingredient:create");
  import type { Ingredient } from "$lib/types/recipes.types";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  // ============================================================================
  // PROPS
  // ============================================================================

  interface Props {
    open: boolean;
    initialName?: string;
    onIngredientCreated?: (ingredient: Ingredient) => void;
    onUseExisting?: (ingredient: Ingredient) => void;
  }

  let {
    open = $bindable(false),
    initialName = "",
    onIngredientCreated,
    onUseExisting,
  }: Props = $props();

  // ============================================================================
  // ÉTAT DU FORMULAIRE
  // ============================================================================

  let formData = $state<{
    name: string;
    type: string;
    allergens: string[];
    pF: boolean | null;
    pS: boolean | null;
    saisons: string[];
  }>({
    // svelte-ignore state_referenced_locally
    name: initialName,
    type: "",
    allergens: [],
    pF: null,
    pS: null,
    saisons: [],
  });

  let loading = $state(false);
  let showErrors = $state(false);
  let serverError = $state<string | null>(null);
  let validationErrors = $state<{
    name?: string;
    type?: string;
    allergens?: string;
    pF?: string;
    pS?: string;
  }>({});

  // Guard anti-doublon : ingrédients similaires détectés en temps réel
  let similarIngredients = $derived.by<FuzzyIngredientResult[]>(() => {
    const name = formData.name.trim();
    if (name.length < 2) return [];
    return recipeDataStore.findSimilarIngredients(name);
  });

  // ============================================================================
  // CONSTANTES
  // ============================================================================

  const INGREDIENT_TYPES = [
    { value: "frais", label: "Produits Frais (beurre, fromage, yahourt..." },
    {
      value: "legumes",
      label: "Fruits et Légumes (frais, concerves, surgelés, etc.",
    },
    { value: "lof", label: "LOF : Laits, oeuf, farines, huiles..." },
    { value: "sucres", label: "Sucrés (jus, sirop, confiture ...)" },
    { value: "epices", label: "Assaisonnements (épices, herbes, sauces...)" },
    { value: "sec", label: "Sec (riz, pâtes, lentilles...)" },
    { value: "animaux", label: "Viandes et Poissons" },
    { value: "autres", label: "Autres" },
    {
      value: "non-alimentaire",
      label: "Non-alimentaire (papier alu, brochette en bois…)",
    },
  ];

  const ALLERGENS = [
    "Aucun",
    "Produit laitier",
    "Gluten",
    "Crustacé",
    "Oeuf",
    "Poisson",
    "Viande",
    "Porc",
    "Arachides",
    "Soja",
    "Fruit à coque",
    "Céleri",
    "Moutarde",
    "Sésame",
    "Sulfites",
    "Lupin",
    "Mollusque",
    "Alcool",
    "Vérifier emballage",
  ];

  const SAISONS = [
    { value: "printemps", label: "Printemps" },
    { value: "ete", label: "Eté" },
    { value: "automne", label: "Automne" },
    { value: "hiver", label: "Hiver" },
  ];

  // ============================================================================
  // VALIDATION
  // ============================================================================

  function validateForm(): {
    name?: string;
    type?: string;
    allergens?: string;
    pF?: string;
    pS?: string;
  } {
    const errors: {
      name?: string;
      type?: string;
      allergens?: string;
      pF?: string;
      pS?: string;
    } = {};

    if (!formData.name.trim()) {
      errors.name = "Le nom est requis";
    }
    if (!formData.type.trim()) {
      errors.type = "Le type est requis";
    }
    if (formData.allergens.length === 0) {
      errors.allergens =
        "Cochez 'Aucun' si l'ingrédient ne contient aucun allergène";
    }
    if (formData.pF === null) {
      errors.pF = "Indiquez si c'est un produit frais";
    }
    if (formData.pS === null) {
      errors.pS = "Indiquez si c'est un produit surgelé";
    }

    return errors;
  }

  // ============================================================================
  // FONCTIONS
  // ============================================================================

  /**
   * Gestion spécial "Aucun" pour allergènes
   * Si "Aucun" est sélectionné, désélectionne tous les autres allergènes
   */
  function toggleAllergen(allergen: string) {
    if (allergen === "Aucun") {
      // Si "Aucun" est coché, désélectionner tous les autres
      formData.allergens = ["Aucun"];
    } else {
      // Si un allergène est coché, désélectionner "Aucun"
      formData.allergens = formData.allergens.filter((a) => a !== "Aucun");

      // Toggle l'allergène
      if (formData.allergens.includes(allergen)) {
        formData.allergens = formData.allergens.filter((a) => a !== allergen);
      } else {
        formData.allergens.push(allergen);
      }
    }
  }

  /**
   * Création de l'ingrédient
   */
  async function handleSubmit() {
    if (!allowWrite()) return;
    if (loading) return;

    // Afficher les erreurs de validation
    showErrors = true;

    // Vérifier la validation
    validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    loading = true;
    serverError = null;

    try {
      // Préparer les données
      const ingredientData = {
        name: formData.name.trim(),
        type: formData.type,
        allergens: formData.allergens.includes("Aucun")
          ? []
          : formData.allergens,
        pF: formData.pF === true,
        pS: formData.pS === true,
        saisons: formData.saisons.length > 0 ? formData.saisons : undefined,
      };

      // Appeler le store
      const newIngredient = await recipeDataStore.addIngredient(
        ingredientData,
        createIntent,
      );
      createIntent.clear();

      // Success
      toastService.success(
        `Ingrédient "${newIngredient.name}" créé avec succès`,
      );

      // Callback parent
      if (onIngredientCreated) {
        onIngredientCreated(newIngredient);
      }

      // Reset et fermeture
      resetForm();
      open = false;
    } catch (err) {
      serverError = reportActionError(err, {
        context: "CreateIngredientModal",
      });
    } finally {
      loading = false;
    }
  }

  function resetForm() {
    formData = {
      name: "",
      type: "",
      allergens: [],
      pF: null,
      pS: null,
      saisons: [],
    };
    showErrors = false;
    serverError = null;
    validationErrors = {};
  }

  function handleClose() {
    open = false;
    resetForm();
  }

  /**
   * Utilise un ingrédient existant au lieu d'en créer un nouveau
   */
  function useExistingIngredient(ingredient: Ingredient) {
    toastService.success(`Ingrédient "${ingredient.name}" sélectionné`);
    if (onUseExisting) {
      onUseExisting(ingredient);
    } else if (onIngredientCreated) {
      onIngredientCreated(ingredient);
    }
    handleClose();
  }

  // Reset du formulaire à l'ouverture du modal. Le modal est rendu
  // conditionnellement (`{#if isOpen}`), donc l'effet se rejoue à chaque ouverture.
  $effect(() => {
    if (!open) return;
    untrack(() => {
      resetForm();
      // Appliquer initialName si fourni
      if (initialName) {
        formData.name = initialName;
      }
    });
  });

  // Focus à l'attachement du champ : rejoué à chaque ouverture du modal.
  function focusOnAttach(node: HTMLInputElement) {
    node.focus();
  }
</script>

<ModalContainer isOpen={open} onClose={handleClose}>
  <ModalHeader title="Créer un nouvel ingrédient" onClose={handleClose} />

  <ModalContent>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      class="flex flex-col space-y-6"
    >
      <!-- Erreur -->
      {#if serverError}
        <div class="alert alert-error max-md:alert-vertical text-sm">
          <TriangleAlert size={18} />
          <span>{serverError}</span>
        </div>
      {/if}

      <div class="alert alert-outline alert-warning">
        Faites attention à ne pas créer d'ingrédients qui existent déjà (avec
        une orthographe différente, synonymes) : cela fausse les agrégations des
        listes de courses, les estimations de prix et de nutrition... C'est
        relou.
      </div>

      <fieldset disabled={loading} class="space-y-4">
        <!-- Nom -->
        <div class="fieldset">
          <legend class="required fieldset-legend">Nom</legend>
          <label
            class="input w-full {showErrors && validationErrors.name
              ? 'input-error'
              : ''}"
          >
            <PackagePlus class="text-base-content/50 h-5 w-5" />
            <input
              id="ingredient-name-input"
              type="text"
              placeholder="Nom de l'ingrédient"
              bind:value={formData.name}
              required
              aria-required="true"
              minlength="2"
              maxlength="60"
              {@attach focusOnAttach}
            />
          </label>
          {#if showErrors && validationErrors.name}
            <p class="text-error text-xs">{validationErrors.name}</p>
          {/if}

          <!-- Guard anti-doublon : ingrédients similaires -->
          {#if similarIngredients.length > 0}
            {const similar = $derived(similarIngredients)}
            <div class="alert alert-soft alert-warning text-sm">
              <div class="flex flex-col gap-2">
                <span class="font-medium"
                  >Cet ingrédient ressemble à des ingrédients existants :</span
                >
                <div class="flex flex-wrap gap-1">
                  {#each similar as result}
                    <button
                      type="button"
                      class="btn btn-outline btn-primary btn-sm justify-start text-left"
                      onclick={() => useExistingIngredient(result.ingredient)}
                    >
                      <span class="fuzzysort-highlight"
                        >{@html result.highlighted}</span
                      >
                      <span class="text-base-content/50 ml-auto text-xs"
                        >{getProductTypeInfo(result.ingredient.type)
                          .displayName}</span
                      >
                    </button>
                  {/each}
                </div>
                <span class="text-base-content/60 text-xs"
                  >Cliquez sur un ingrédient ci-dessus pour l'utiliser, ou
                  continuez la création.</span
                >
              </div>
            </div>
          {/if}
        </div>

        <!-- Type -->
        <div class="fieldset">
          <legend class="required fieldset-legend">Type</legend>
          <select
            class="select w-full {showErrors && validationErrors.type
              ? 'select-error'
              : ''}"
            bind:value={formData.type}
            required
            aria-required="true"
          >
            <option value="">Sélectionner un type...</option>
            {#each INGREDIENT_TYPES as type (type.value)}
              <option value={type.value}>{type.label}</option>
            {/each}
          </select>
          {#if showErrors && validationErrors.type}
            <p class="text-error text-xs">{validationErrors.type}</p>
          {/if}
        </div>

        <!-- Allergènes -->
        <div class="fieldset">
          <legend class="required fieldset-legend">Allergènes</legend>
          <p class="text-base-content/60 mb-2 text-xs">
            Précisez les allergènes présents dans l'ingrédient et/ou la nature
            de l'ingrédients (ou cochez "Aucun"). Sert notamment à la
            classification des recettes comme végétarienne, sans-gluten, etc.)
          </p>
          <div class="flex flex-wrap gap-2">
            {#each ALLERGENS as allergen (allergen)}
              <label
                class="label border-base-300 cursor-pointer gap-2 rounded-lg border px-3 py-1 {formData.allergens.includes(
                  allergen,
                )
                  ? 'border-primary bg-primary/20'
                  : 'bg-base-200'} {showErrors &&
                validationErrors.allergens &&
                !formData.allergens.length
                  ? 'border-error'
                  : ''}"
              >
                <input
                  type="checkbox"
                  class="checkbox bg-base-100 checkbox-sm"
                  checked={formData.allergens.includes(allergen)}
                  onchange={() => toggleAllergen(allergen)}
                />
                <span class="text-sm">{allergen}</span>
              </label>
            {/each}
          </div>
          {#if showErrors && validationErrors.allergens}
            <p class="text-error text-xs">
              {validationErrors.allergens}
            </p>
          {/if}
        </div>

        <!-- pF / pS -->
        <div class="grid gap-4 md:grid-cols-2">
          <!-- Produit Frais -->
          <div class="fieldset">
            <legend class="fieldset-legend"
              ><div class="flex items-center gap-2">
                <Refrigerator class="size-4 opacity-50" />
                <span class="required">frais ?</span>
              </div></legend
            >
            <p class="text-base-content/60 mb-2 text-xs">
              Fruits et légumes frais, ou ingrédients qui se conservent au frigo
            </p>
            <div class="join w-full">
              <button
                type="button"
                class="btn join-item flex-1 {formData.pF === true
                  ? 'btn-success'
                  : ''}"
                onclick={() => (formData.pF = true)}
              >
                Oui
              </button>
              <button
                type="button"
                class="btn join-item flex-1 {formData.pF === false
                  ? 'btn-error'
                  : ''}"
                onclick={() => (formData.pF = false)}
              >
                Non
              </button>
            </div>
            {#if showErrors && validationErrors.pF}
              <p class="text-error text-xs">{validationErrors.pF}</p>
            {/if}
          </div>

          <!-- Produit Surgelé -->
          <div class="fieldset">
            <legend class="fieldset-legend">
              <div class="flex items-center gap-2">
                <Snowflake class="size-4 opacity-50" />
                <span class="required">Produit surgelé ?</span>
              </div></legend
            >
            <p class="text-base-content/60 mb-2 text-xs">
              Ingrédients qui se conservent au congélateur
            </p>
            <div class="join w-full">
              <button
                type="button"
                class="btn join-item flex-1 {formData.pS === true
                  ? 'btn-info'
                  : ''}"
                onclick={() => (formData.pS = true)}
              >
                Oui
              </button>
              <button
                type="button"
                class="btn join-item flex-1 {formData.pS === false
                  ? 'btn-error'
                  : ''}"
                onclick={() => (formData.pS = false)}
              >
                Non
              </button>
            </div>
            {#if showErrors && validationErrors.pS}
              <p class="text-error text-xs">
                {validationErrors.pS}
              </p>
            {/if}
          </div>
        </div>

        <!-- Saisons -->
        <div class="fieldset">
          <legend class="fieldset-legend">Saisons (optionnel)</legend>
          <p class="text-base-content/60 mb-2 text-xs">
            Si l'ingrédient se trouve surtout à certaines saisons
          </p>
          <div class="flex flex-wrap gap-2">
            {#each SAISONS as saison (saison.value)}
              <label
                class="label border-base-300 cursor-pointer gap-2 rounded-lg px-3 py-1 {formData.saisons.includes(
                  saison.value,
                )
                  ? 'border-success bg-success/20'
                  : 'bg-base-200'}"
              >
                <input
                  type="checkbox"
                  class="checkbox bg-base-100 checkbox-sm"
                  checked={formData.saisons.includes(saison.value)}
                  onchange={(e) => {
                    if (e.currentTarget.checked) {
                      formData.saisons = [...formData.saisons, saison.value];
                    } else {
                      formData.saisons = formData.saisons.filter(
                        (s) => s !== saison.value,
                      );
                    }
                  }}
                />
                <span class="label-text">{saison.label}</span>
              </label>
            {/each}
          </div>
        </div>
      </fieldset>
    </form>
  </ModalContent>

  <ModalFooter>
    <button
      type="button"
      class="btn btn-ghost"
      onclick={handleClose}
      disabled={loading}
    >
      Annuler
    </button>
    <button
      type="submit"
      class="btn btn-primary"
      onclick={handleSubmit}
      disabled={loading}
    >
      {#if loading}
        <span class="loading loading-spinner"></span>
      {:else}
        <Plus size={18} />
      {/if}
      Créer l'ingrédient
    </button>
  </ModalFooter>
</ModalContainer>
