<script module lang="ts">
  /**
   * Callbacks et équipes partagés avec le test : un clic dans le menu
   * d'overflow doit atteindre les handlers par le composant réel monté dans la
   * barre, et le slot de recherche doit écrire la valeur annoncée.
   */
  export interface DockTeamProbe {
    id: string;
    name: string;
    hasReservation?: boolean;
  }

  export const eventMaterielDockProbe = {
    teams: [] as DockTeamProbe[],
    /** Droit d'édition simulé, lu au montage comme `canEdit` dans la page. */
    canEdit: true,
    exportText: (): void => {},
    exportExcel: (): void => {},
    print: (): void => {},
    addItem: (): void => {},
    openCatalog: (): void => {},
    importTeam: (_teamId?: string): void => {},
    search: (_value: string): void => {},
  };
</script>

<script lang="ts">
  /**
   * Sonde de test : la page Matériel compose son mode compact, son slot de
   * recherche et son menu « Plus d'actions » (`EventMaterielDockActions`)
   * exactement comme `EventMaterielPage`, puis monte la barre réelle à côté.
   *
   * `teams` est relu au montage : le test choisit le cas mono-équipe ou
   * multi-équipes avant `mountSvelte`, comme la page le dérive de `myTeams`.
   */
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
  import EventMaterielDockActions from "../EventMaterielDockActions.svelte";

  const teams = eventMaterielDockProbe.teams;
  let searchValue = $state("");

  $effect(() => {
    navBarStore.setConfig({
      dockMode: "compact",
      dockActions,
      dockSearch: {
        placeholder: "Rechercher du matériel…",
        ariaLabel: "Rechercher dans le matériel",
        value: () => searchValue,
        onInput: (value) => {
          searchValue = value;
          eventMaterielDockProbe.search(value);
        },
      },
    });
  });
</script>

{#snippet dockActions()}
  <EventMaterielDockActions
    {teams}
    canEdit={eventMaterielDockProbe.canEdit}
    onExportText={() => eventMaterielDockProbe.exportText()}
    onExportExcel={() => eventMaterielDockProbe.exportExcel()}
    onPrint={() => eventMaterielDockProbe.print()}
    onAddItem={() => eventMaterielDockProbe.addItem()}
    onOpenCatalog={() => eventMaterielDockProbe.openCatalog()}
    onImportTeam={(teamId) => eventMaterielDockProbe.importTeam(teamId)}
  />
{/snippet}

<PageActionDock />
