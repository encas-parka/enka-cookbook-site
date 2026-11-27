<script module lang="ts">
  /**
   * Callback partagé entre la page doublée et le test : le clic dans la barre
   * doit l'atteindre par le snippet réel monté dans la coquille, pas par un
   * écouteur posé sur le DOM.
   */
  export const routeActionsStub = {
    onSave: (): void => {},
  };
</script>

<script lang="ts">
  /**
   * Page de route doublée pour les tests de coquille : elle confie un snippet
   * `navActions` au vrai `NavBarStore`, exactement comme une page (`$effect`
   * d'instance, snippet déclaré en markup). Le `Router` du test la monte à la
   * place de la route courante.
   */
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";

  $effect(() => {
    navBarStore.setConfig({ actions: navActions });
  });
</script>

{#snippet navActions()}
  <div class="flex items-center gap-2">
    <button
      type="button"
      class="btn btn-primary"
      aria-label="Enregistrer"
      onclick={() => routeActionsStub.onSave()}
    >
      Enregistrer
    </button>
  </div>
{/snippet}

<div data-testid="route-actions-stub"></div>
