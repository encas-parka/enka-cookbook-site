<script module lang="ts">
  /**
   * Callbacks partagés avec le test : un clic dans le menu d'overflow doit les
   * atteindre par le snippet réel monté dans la barre.
   */
  export const productsDockProbe = {
    exportText: (): void => {},
    exportExcel: (): void => {},
    print: (): void => {},
  };
</script>

<script lang="ts">
  /**
   * Sonde de test : la page Produits compose ses actions de barre
   * (`ProductsDockActions`) et son mode compact exactement comme
   * `EventProductsPage`, puis monte la barre réelle à côté.
   *
   * Le mode de vue vit ici comme il vit dans la page : `bind:viewMode` entre
   * l'état du propriétaire et le composant d'actions.
   */
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
  import ProductsDockActions from "../ProductsDockActions.svelte";

  let viewMode = $state<"card" | "compact">("card");

  $effect(() => {
    navBarStore.setConfig({
      dockMode: "compact",
      dockActions,
    });
  });
</script>

{#snippet dockActions()}
  <ProductsDockActions
    bind:viewMode
    onExportText={() => productsDockProbe.exportText()}
    onExportExcel={() => productsDockProbe.exportExcel()}
    onPrint={() => productsDockProbe.print()}
  />
{/snippet}

<PageActionDock />
