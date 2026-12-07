<script module lang="ts">
  /**
   * Callbacks partagés avec le test : le clic dans le menu d'overflow doit les
   * atteindre par le snippet réel monté dans la barre.
   */
  export const dockOverflowProbe = {
    onPrint: (): void => {},
    onExport: (): void => {},
  };
</script>

<script lang="ts">
  /**
   * Sonde de test : la page compose son overflow « Plus d'actions » dans
   * `dockActions`, exactement comme le fera une page réelle (ticket 05), et
   * monte la barre réelle à côté. Le menu est le vrai `ActionMenu`.
   */
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import ActionMenu from "../ActionMenu.svelte";
  import PageActionDock from "../PageActionDock.svelte";

  $effect(() => {
    navBarStore.setConfig({
      dockActions: dockActions,
    });
  });
</script>

{#snippet dockActions()}
  <ActionMenu
    label="Plus d'actions"
    triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}
  >
    {#snippet items(close)}
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            dockOverflowProbe.onPrint();
          }}
        >
          Imprimer
        </button>
      </li>
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            dockOverflowProbe.onExport();
          }}
        >
          Exporter
        </button>
      </li>
    {/snippet}
  </ActionMenu>
{/snippet}

<div data-testid="dock-overflow-probe">
  <PageActionDock />
</div>
