<script lang="ts">
  import MaterielCard from "$lib/components/teamMatos/MaterielCard.svelte";
  import MaterielTypeGroup from "$lib/components/teamMatos/MaterielTypeGroup.svelte";
  import MaterielFilters, {
    type MaterielFiltersType,
  } from "$lib/components/teamMatos/MaterielFilters.svelte";
  import MaterielModal from "$lib/components/teamMatos/MaterielModal.svelte";
  import QuickAddCatalogModal from "$lib/components/teamMatos/QuickAddCatalogModal.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import ActionList from "$lib/components/ui/ActionList.svelte";
  import ActionRow from "$lib/components/ui/ActionRow.svelte";
  import HelpAction from "$lib/components/ui/HelpAction.svelte";
  import InfoCollapse from "$lib/components/ui/InfoCollapse.svelte";
  import MaterielTabs from "$lib/components/teamMatos/MaterielTabs.svelte";
  import BorrowerLinkModal from "$lib/components/teams/BorrowerLinkModal.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { navigate, route } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { groupByTypeOrder } from "$lib/utils/materiel-list.utils";
  import {
    getMaterielDisplayStateShortLabel,
    getMaterielTypeLabel,
  } from "$lib/utils/materiel.utils";
  import type { MaterielDisplayState } from "$lib/types/materiel.types";
  import { Funnel, Package, Plus, QrCode } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import { navBarStore } from "../stores/NavBarStore.svelte";

  // État de la page
  let materielModalOpen = $state(false);
  let materielModalEditId = $state<string | null>(null);
  let catalogModalOpen = $state(false);
  let borrowerLinkOpen = $state(false);
  let activeTeamId = $state<string | null>(null);
  let isRedirecting = $state(false);

  let filters = $state<MaterielFiltersType>({
    types: [],
    locations: [],
    statuses: [],
  });

  function openEditModal(materielId: string) {
    materielModalEditId = materielId;
    materielModalOpen = true;
  }

  function closeMaterielModal() {
    materielModalOpen = false;
    materielModalEditId = null;
  }

  /** Création de réservation depuis l'inventaire (action navbar). */
  function openCreateLoan() {
    if (!activeTeamId) return;
    navigate(`/dashboard/loans/${activeTeamId}/new`);
  }

  // Types disponibles
  const availableTypes = [
    "electronic",
    "manual",
    "other",
    "tools",
    "dish",
    "cooking",
    "gaz",
    "hygiene",
  ];

  // États d'affichage dérivés proposés au filtre (jamais persistés)
  const availableDisplayStates: MaterielDisplayState[] = [
    "complete",
    "partial",
    "repair",
    "depleted",
    "loan",
    "reserved",
  ];

  // Équipes de l'utilisateur
  const userTeams = $derived(teamsStore.myTeams);

  // Équipe active
  const activeTeam = $derived(
    activeTeamId ? userTeams.find((t) => t.id === activeTeamId) : null,
  );

  // Le Lien emprunteur est un geste de responsable : bouton masqué sinon.
  const isOwner = $derived(
    activeTeamId ? globalState.isTeamOwner(activeTeamId) : false,
  );

  // Matériel filtré pour l'équipe active
  const teamMateriels = $derived.by(() => {
    if (!activeTeamId) return [];
    return materielStore.materiels.filter((m) => {
      return (
        m.teamId === activeTeamId || m.shareableWith?.includes(activeTeamId!)
      );
    });
  });

  // Localisations uniques (dérivées du matériel de l'équipe)
  const availableLocations = $derived.by(() => {
    const materiels = teamMateriels;
    const locations = new Set<string>();
    materiels.forEach((m) => {
      if (m.location) locations.add(m.location);
    });
    return Array.from(locations).sort();
  });

  // Liste des matériels filtrés
  const hasActiveFilters = $derived(
    filters.types.length > 0 ||
      filters.locations.length > 0 ||
      filters.statuses.length > 0,
  );

  // Libellés des filtres actifs, dans l'ordre du panneau : types, lieux, états.
  const activeFilterLabels = $derived([
    ...filters.types.map((type) => getMaterielTypeLabel(type)),
    ...filters.locations,
    ...filters.statuses.map((status) =>
      getMaterielDisplayStateShortLabel(status),
    ),
  ]);

  const filteredMateriels = $derived.by(() => {
    const materiels = teamMateriels;

    if (!hasActiveFilters) return materiels;

    return materiels.filter((materiel) => {
      // Type (OU logique)
      const typeMatch =
        filters.types.length === 0 ||
        (materiel.type && filters.types.includes(materiel.type));

      // Localisation (OU logique)
      const locationMatch =
        filters.locations.length === 0 ||
        (materiel.location && filters.locations.includes(materiel.location));

      // État dérivé (OU logique)
      const displayStateMatch =
        filters.statuses.length === 0 ||
        filters.statuses.includes(materiel.displayState);

      return typeMatch && locationMatch && displayStateMatch;
    });
  });

  /** Regroupement par type, ordre canonique (MATERIEL_TYPE_ORDER). */
  const groupedMateriels = $derived(
    groupByTypeOrder(filteredMateriels, (m) => m.type),
  );

  /** Groupe déplié en mobile (accordéon, partagé entre groupes). */
  let openType = $state<string | null>(null);

  // Fonction reset des filtres
  function resetFilters() {
    filters = {
      types: [],
      locations: [],
      statuses: [],
    };
  }

  // Surveiller les changements de teamId dans l'URL pour mettre à jour activeTeamId
  $effect(() => {
    const teamIdFromParams = route.params.teamId;

    if (teamIdFromParams && teamIdFromParams !== activeTeamId) {
      // Vérifier que l'utilisateur appartient à cette équipe
      const team = userTeams.find((t) => t.id === teamIdFromParams);
      if (team) {
        activeTeamId = teamIdFromParams;
      }
    } else if (
      !teamIdFromParams &&
      !activeTeamId &&
      !isRedirecting &&
      userTeams.length > 0
    ) {
      // Premier chargement sans teamId : rediriger vers la première équipe
      isRedirecting = true;
      navigate(`/dashboard/materiel/${userTeams[0].id}`);
    }
  });

  // =============================================================================
  // NAVBAR CONFIGURATION
  // =============================================================================

  $effect(() => {
    const team = activeTeamId
      ? userTeams.find((t) => t.id === activeTeamId)
      : null;
    const teamName = team?.name || "Matériel";

    navBarStore.setConfig({
      title: teamName,
      actions: navActions,
      dockActions,
    });
  });
</script>

{#snippet navActions()}
  {#if isOwner}
    <button
      type="button"
      class="btn btn-secondary btn-sm gap-2"
      data-action="open-borrower-link"
      onclick={() => (borrowerLinkOpen = true)}
    >
      <QrCode class="h-4 w-4" />
      <span>Lien emprunteur</span>
    </button>
  {/if}
  <button
    class="btn btn-primary btn-sm gap-2"
    onclick={openCreateLoan}
    disabled={!activeTeamId}
  >
    <Plus class="h-4 w-4" />
    <span>Nouvelle réservation</span>
  </button>
{/snippet}

{#snippet dockActions()}
  {@render navActions()}
  <button
    type="button"
    class="btn btn-primary"
    disabled={!activeTeamId}
    onclick={() => (catalogModalOpen = true)}
  >
    <Plus class="h-4 w-4" />
    <span>Ajouter matériel</span>
  </button>
{/snippet}

{#if activeTeamId}
  <MaterielTabs teamId={activeTeamId} />
  <BorrowerLinkModal
    teamId={activeTeamId}
    teamName={activeTeam?.name ?? ""}
    isOpen={borrowerLinkOpen}
    onClose={() => (borrowerLinkOpen = false)}
  />
{/if}

<ActiveFiltersIndicator filters={activeFilterLabels} onReset={resetFilters} />

<div class="overflow-x-clip">
  <div class="flex">
    <!-- Filtres - Sidebar Desktop / Drawer Mobile -->
    <div class="shrink-0 print:hidden">
      <LeftPanel sticky={true}>
        <MaterielFilters
          bind:filters
          disabled={false}
          {availableTypes}
          {availableLocations}
          {availableDisplayStates}
          onReset={resetFilters}
        />
      </LeftPanel>
    </div>

    <!-- Contenu principal -->
    <div class="min-w-0 flex-1" transition:fade>
      <PageContent>
        <InfoCollapse
          summary="Inventaire du matériel de l'équipe : ce qu'elle possède, son état et sa disponibilité. Les états sont calculés à partir du stock et des réservations."
          class="mb-6"
        >
          <h3>Ajouter du matériel</h3>
          <ul>
            <li>
              <strong>Une seule voie d'ajout</strong> via la rangée
              <HelpAction icon={Plus} label="Ajouter du matériel" /> en haut de la
              page : choisissez les items du catalogue qui vous manquent. Lieu, description
              et type se renseignent pour chaque création.
            </li>
            <li>
              <strong>Hors catalogue</strong> : saisissez le nom voulu (au moins deux
              caractères) dans la recherche et créez la ligne proposée. Un rattachement
              au catalogue est suggéré quand le nom évoque une famille connue ; vous
              pouvez le retirer.
            </li>
            <li>
              La <strong>fiche d'un item</strong> sert ensuite à modifier son nom,
              son type, sa quantité, son lieu ou son rattachement.
            </li>
          </ul>

          <h3>Retrouver et modifier</h3>
          <ul>
            <li>
              <strong>Filtrer</strong> par type, lieu ou état
              {#if globalState.isMobile}
                — le bouton filtres
                <HelpAction icon={Funnel} shape="circle" /> en bas à gauche
              {:else}
                — panneau de gauche
              {/if}.
            </li>
            <li>
              <strong>Cliquez sur une carte</strong> pour ouvrir sa fiche et modifier
              le nom, le type, la quantité, le lieu ou le partage.
            </li>
            <li>
              Sur mobile, les groupes par type sont repliés ; les filtres actifs
              les ouvrent tous. Sur desktop, chaque groupe a son en-tête.
            </li>
          </ul>

          <h3>Comprendre les états</h3>
          <ul>
            <li>
              <strong>Complet</strong>, <strong>Partiel</strong> (exemplaires à
              réparer), <strong>En réparation</strong>,
              <strong>Stock épuisé</strong>, <strong>Emprunté</strong> ou
              <strong>Réservé</strong> : ces états sont calculés à partir du stock
              et des réservations, jamais saisis à la main.
            </li>
            <li>
              La carte affiche le stock <strong>disponible</strong> et le nombre
              d'exemplaires <strong>en prêt</strong> sur la période.
            </li>
          </ul>

          <h3>Bon à savoir</h3>
          <ul>
            <li>
              L'inventaire est <strong>propre à l'équipe</strong> ; le matériel partagé
              par une autre équipe y apparaît aussi.
            </li>
            <li>
              L'onglet <strong>Réservation</strong> suit les prêts et retours ; une
              réservation confirmée bloque le matériel sur sa période.
            </li>
            <li>L'édition est désactivée hors ligne.</li>
          </ul>
        </InfoCollapse>
        <ActionList variant="primary" class="ms-auto mb-6 w-full lg:max-w-2/3">
          <ActionRow
            icon={Plus}
            title="Ajouter du matériel"
            description="Completez ou modifiez la liste de matériel de votre équipes."
            onActivate={() => (catalogModalOpen = true)}
            variant="primary"
          />
        </ActionList>
        <!-- Contenu -->
        {#if !globalState.isAuthenticated}
          <div class="alert alert-warning">
            <span>Vous devez être connecté pour voir le matériel.</span>
          </div>
        {:else if !activeTeamId}
          <div class="alert alert-info">
            <span>Sélectionnez une équipe pour voir son matériel.</span>
          </div>
        {:else}
          <!-- Liste du matériel -->
          {#if teamMateriels.length === 0 && materielStore.syncFailed === null}
            <div class="flex justify-center py-12">
              <div class="text-center">
                <div
                  class="loading loading-lg loading-spinner text-primary"
                ></div>
                <p class="text-base-content/60 mt-4 text-sm">
                  Chargement du matériel...
                </p>
              </div>
            </div>
          {:else if teamMateriels.length === 0 && materielStore.syncFailed === true}
            <RetryNotice
              message="Impossible de charger le matériel."
              retrying={materielStore.loading}
              onRetry={() => materielStore.retry()}
            />
          {:else if filteredMateriels.length === 0}
            <!-- Vérifier si c'est à cause des filtres ou vraiment vide -->
            {#if filters.types.length > 0 || filters.locations.length > 0 || filters.statuses.length > 0}
              <!-- Aucun résultat avec les filtres -->
              <div class="py-12 text-center">
                <p class="text-base-content/60 mb-4 text-lg">
                  Aucun matériel ne correspond aux critères de filtrage...
                </p>
                <button
                  class="btn btn-sm btn-warning"
                  onclick={resetFilters}
                  data-action="clear-filters-empty"
                >
                  Effacer les filtres
                </button>
              </div>
            {:else}
              <!-- Empty state -->
              <div
                class="rounded-box border-base-200 bg-base-200 border-2 border-dashed py-20 text-center"
              >
                <div class="bg-base-200 mb-4 inline-block rounded-full p-4">
                  <Package class="h-8 w-8 opacity-50" />
                </div>
                <h3 class="mb-2 text-lg font-bold">Aucun matériel</h3>
                <p class="text-base-content/60 mb-6">
                  Cette équipe n'a pas encore de matériel.
                </p>
              </div>
            {/if}
          {:else}
            <!-- Groupes par type : desktop en-têtes statiques, mobile accordéon
             (replié par défaut, tout ouvert quand des filtres sont actifs) -->
            <div class="space-y-3">
              {#each groupedMateriels as group (group.type)}
                <MaterielTypeGroup
                  type={group.type}
                  count={group.items.length}
                  collapsible
                  forcedOpen={hasActiveFilters}
                  bind:openType
                >
                  {#each group.items as materiel (materiel.id)}
                    <MaterielCard
                      {materiel}
                      onEdit={(materielId) => openEditModal(materielId)}
                    />
                  {/each}
                </MaterielTypeGroup>
              {/each}
            </div>
          {/if}
        {/if}
      </PageContent>
    </div>
  </div>
</div>

{#if activeTeam}
  <MaterielModal
    isOpen={materielModalOpen}
    onClose={closeMaterielModal}
    teamId={activeTeam.id}
    teamName={activeTeam.name}
    {availableLocations}
    materielId={materielModalEditId}
  />
  <QuickAddCatalogModal
    isOpen={catalogModalOpen}
    onClose={() => (catalogModalOpen = false)}
    teamId={activeTeam.id}
    teamName={activeTeam.name}
  />
{/if}
