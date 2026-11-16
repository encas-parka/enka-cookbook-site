<script lang="ts">
  /**
   * Sonde de formulaire pour les tests de cycle de vie du verrou recette.
   *
   * Remplace `RecipeHeaderForm` : la page n'a besoin que d'un chemin d'édition
   * réel pour devenir dirty (le rendu du formulaire complet est hors contrat
   * du verrou). Le bouton n'est actif que si la page est éditable — il épingle
   * au passage le gate de `canEdit`.
   */
  interface Props {
    recipe: any;
    canEdit?: boolean;
  }

  let { recipe = $bindable(), canEdit = false }: Props = $props();
</script>

<div data-testid="recipe-probe">
  <button
    data-testid="recipe-dirty"
    disabled={!canEdit}
    onclick={() => {
      recipe.title = "Tarte revisitée";
    }}
  >
    Modifier le titre
  </button>
  <button
    data-testid="recipe-link-event"
    disabled={!canEdit}
    onclick={() => {
      recipe.eventIds = [...(recipe.eventIds ?? []), "event000000001"];
    }}
  >
    Lier un événement
  </button>
</div>
