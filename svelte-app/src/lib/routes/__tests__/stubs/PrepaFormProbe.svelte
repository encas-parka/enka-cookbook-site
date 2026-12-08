<script lang="ts">
  /**
   * Sonde du formulaire « Ingrédients et Préparation » pour le test des
   * estimations à la demande.
   *
   * Elle rend le snippet d'en-tête — c'est là que la page pose son lien
   * d'ancre — et offre les seules mutations dont le câblage a besoin : ajouter
   * un ingrédient, changer une quantité, vider le nombre de couverts. Le rendu
   * réel du formulaire est hors contrat ici.
   */
  import type { Snippet } from "svelte";

  interface Props {
    recipe: any;
    canEdit?: boolean;
    headerAction?: Snippet;
  }

  let { recipe = $bindable(), headerAction }: Props = $props();

  function addIngredient(): void {
    recipe.ingredients = [
      ...recipe.ingredients,
      {
        ref: "courgette",
        name: "Courgette",
        originalQuantity: 300,
        originalUnit: "gr.",
        normalizedQuantity: 0,
        normalizedUnit: "",
        comment: "",
        allergens: [],
        type: "legumes",
      },
    ];
  }

  function changeFirstQuantity(): void {
    recipe.ingredients = recipe.ingredients.map(
      (ingredient: any, index: number) =>
        index === 0 ? { ...ingredient, originalQuantity: 999 } : ingredient,
    );
  }

  function emptyQuantities(): void {
    recipe.ingredients = recipe.ingredients.map((ingredient: any) => ({
      ...ingredient,
      originalQuantity: 0,
    }));
  }

  function clearPlate(): void {
    recipe.plate = null;
  }

  function changePlate(): void {
    recipe.plate = 8;
  }
</script>

<section data-testid="prepa-probe">
  <div data-testid="prepa-header">{@render headerAction?.()}</div>
  <button type="button" data-testid="add-ingredient" onclick={addIngredient}>
    ajouter
  </button>
  <button
    type="button"
    data-testid="change-quantity"
    onclick={changeFirstQuantity}>modifier</button
  >
  <button type="button" data-testid="empty-quantities" onclick={emptyQuantities}
    >vider les quantités</button
  >
  <button type="button" data-testid="clear-plate" onclick={clearPlate}
    >vider les couverts</button
  >
  <button type="button" data-testid="change-plate" onclick={changePlate}
    >changer les couverts</button
  >
</section>
