<script lang="ts">
  import type { RecipeIngredient } from "$lib/types/recipes.types";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import IngredientQuantityFields from "./IngredientQuantityFields.svelte";
  import IngredientNoteField from "./IngredientNoteField.svelte";
  import { getNormalizedPreview, getUnitHint } from "./ingredient-fields";

  /**
   * Modale d'ajout d'un ingrédient à la recette : quantité, unité et note au
   * moment de l'ajout (les trois restent facultatifs — Entrée valide à vide).
   * Entrée valide, Échap / croix / Annuler annulent sans insertion.
   *
   * Montée par le parent à chaque ouverture (`{#if}`) : le brouillon est une
   * copie locale initialisée au montage, donc la quantité est connue du champ
   * avant le focus (sélection de « 0 » fiable au premier comme au n-ième ajout).
   */
  interface Props {
    ingredient: RecipeIngredient;
    onValidate: (ingredient: RecipeIngredient) => void;
    onCancel: () => void;
  }

  let { ingredient, onValidate, onCancel }: Props = $props();

  // Une seule ouverture par instance (parent `{#if}`) : figer la prop à
  // l'initialisation du brouillon est le comportement voulu.
  // svelte-ignore state_referenced_locally
  let draft = $state<RecipeIngredient>({
    ...ingredient,
    allergens: [...ingredient.allergens],
  });

  const preview = $derived(getNormalizedPreview(draft));
  const unitHint = $derived(getUnitHint(draft.originalUnit || ""));

  function handleConfirm() {
    onValidate(draft);
  }
</script>

<ModalContainer
  isOpen={true}
  onClose={onCancel}
  fullscreenOnMobile={false}
  maxWidth="sm"
>
  <ModalHeader
    title={draft.name}
    subtitle="Quantité et unité (facultatif)"
    onClose={onCancel}
    presentation="dialog"
  />
  <ModalContent>
    <!-- Entrée est gérée sur les champs eux-mêmes (jamais window) :
         l'Entrée qui a ouvert la modale ne peut pas la valider. -->
    <div class="space-y-3">
      <IngredientQuantityFields
        bind:quantity={draft.originalQuantity}
        bind:unit={draft.originalUnit}
        size="md"
        autofocusQuantity={true}
        onEnter={handleConfirm}
      />
      {#if preview}
        <div class="text-base-content/60 text-xs italic">{preview}</div>
      {/if}
      {#if unitHint}
        <p class="text-warning text-xs" role="status">{unitHint}</p>
      {/if}
      <IngredientNoteField
        bind:comment={draft.comment}
        name={draft.name}
        onEnter={handleConfirm}
      />
      <p class="text-base-content/50 text-xs">
        Entrée pour valider · Échap pour annuler
      </p>
    </div>
  </ModalContent>
  <ModalFooter>
    <button type="button" class="btn btn-ghost" onclick={onCancel}>
      Annuler
    </button>
    <button type="button" class="btn btn-primary" onclick={handleConfirm}>
      Ajouter
    </button>
  </ModalFooter>
</ModalContainer>
