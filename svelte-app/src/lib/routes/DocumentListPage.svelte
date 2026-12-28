<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { navigate } from "$lib/router";
  import { normalizeText } from "$lib/utils/normalize-text";
  import { PlusIcon } from "@lucide/svelte";
  import DocCard from "$lib/components/documents/DocCard.svelte";
  import DocumentsPageShell from "$lib/components/documents/DocumentsPageShell.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ListActionBar from "$lib/components/ui/ListActionBar.svelte";
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import FilterToggles from "$lib/components/ui/FilterToggles.svelte";
  import type {
    SortDirection,
    SortOption,
  } from "$lib/components/ui/SortMenu.svelte";

  // ============================================================================
  // PROPS & ROUTE
  // ============================================================================

  import { route } from "$lib/router";

  let teamId = $derived(route.params.teamId);

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  // État des filtres
  interface Filters {
    tags: string[];
  }

  let searchQuery = $state("");
  let filters = $state<Filters>({
    tags: [],
  });

  // Tri — grammaire commune aux listes : asc pour le texte, desc pour les
  // dates (défaut à l'entrée : modifié récent en premier).
  type SortBy = "title" | "created" | "updated";
  let sortBy = $state<SortBy>("updated");
  let sortOrder = $state<SortDirection>("desc");

  const sortOptions: SortOption[] = [
    { id: "title", label: "Nom" },
    { id: "updated", label: "Modifié" },
    { id: "created", label: "Créé" },
  ];

  // Pagination
  let pageSize = $state(20);
  let currentPage = $state(1);
  let sentinel = $state<HTMLElement | undefined>();

  // Équipe
  let team = $derived.by(() => {
    return teamsStore.myTeams.find((t) => t.id === teamId);
  });

  // Récupérer tous les documents de l'équipe depuis le store. Le bridge
  // Dexie porte le cache : ne pas le masquer derrière `isInitialized`.
  const allDocs = $derived.by(() => {
    if (!teamId) return [];
    return teamdocsStore.getTeamDocuments(teamId);
  });

  // Extraire les valeurs uniques pour les filtres
  const availableTags = $derived.by(() => {
    return teamId ? teamdocsStore.getTeamTags(teamId) : [];
  });

  // Logique de filtrage
  const filteredDocs = $derived.by(() => {
    // Si recherche active (>= 2 chars), ignorer les autres filtres
    if (searchQuery.length >= 2) {
      const normalized = normalizeText(searchQuery);

      return allDocs.filter((doc) => {
        const titleMatch = normalizeText(doc.title ?? "").includes(normalized);
        const contentMatch = normalizeText(doc.content ?? "").includes(
          normalized,
        );

        return titleMatch || contentMatch;
      });
    }

    // Sinon, appliquer les filtres
    return allDocs.filter((doc) => {
      // Tags (OU logique)
      const tagMatch =
        !filters.tags.length || filters.tags.some((t) => doc.tags?.includes(t));

      return tagMatch;
    });
  });

  // Tri des documents filtrés
  const sortedDocs = $derived.by(() => {
    const docs = [...filteredDocs];
    return docs.sort((a, b) => {
      if (sortBy === "title") {
        return sortOrder === "asc"
          ? (a.title ?? "").localeCompare(b.title ?? "", "fr")
          : (b.title ?? "").localeCompare(a.title ?? "", "fr");
      } else if (sortBy === "created") {
        const diff =
          new Date(b.created || 0).getTime() -
          new Date(a.created || 0).getTime();
        return sortOrder === "asc" ? -diff : diff;
      } else {
        const diff =
          new Date(b.updated || 0).getTime() -
          new Date(a.updated || 0).getTime();
        return sortOrder === "asc" ? -diff : diff;
      }
    });
  });

  // Pagination
  const paginatedDocs = $derived(sortedDocs.slice(0, currentPage * pageSize));

  // Désactiver les filtres si recherche active
  const filtersDisabled = $derived(searchQuery.length >= 2);
  // Filtres actifs : les tags cochés, masqués pendant une recherche (la
  // recherche documentaire ignore les tags).
  const activeFilterLabels = $derived(filtersDisabled ? [] : filters.tags);

  function toggleTag(tag: string) {
    if (filters.tags.includes(tag)) {
      filters.tags = filters.tags.filter((t) => t !== tag);
    } else {
      filters.tags = [...filters.tags, tag];
    }
  }

  function resetFilters() {
    filters.tags = [];
  }

  function setSortField(field: string) {
    sortBy = field as SortBy;
    sortOrder = field === "title" ? "asc" : "desc";
  }

  function toggleSortDirection() {
    sortOrder = sortOrder === "asc" ? "desc" : "asc";
  }

  // Lazy loading avec Intersection Observer
  $effect(() => {
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          paginatedDocs.length < filteredDocs.length
        ) {
          currentPage++;
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  // Reset pagination quand les filtres changent
  $effect(() => {
    // Dépendances : filteredDocs, sortBy, sortOrder
    filteredDocs;
    sortBy;
    sortOrder;
    currentPage = 1;
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    if (team) {
      navBarStore.setConfig({
        title: `Documents - ${team.name}`,
        actions: navActions,
        // Barre mobile : [Recherche] [Créer un document]. Pas de panneau sur
        // cette page ; la ligne révélée lit le même état `searchQuery` que la
        // barre d'actions du contenu (une seule source). Le repli sur `actions`
        // porte la création, libellée, à droite.
        dockSearch: {
          placeholder: "Rechercher dans les documents…",
          ariaLabel: "Rechercher dans les documents",
          value: () => searchQuery,
          onInput: (value) => (searchQuery = value),
        },
      });
    }
  });

  onMount(async () => {
    // Note: teamdocsStore est déjà initialisé via App.svelte
    // Mais on s'assure qu'il est bien chargé
    if (!teamdocsStore.isInitialized) {
      try {
        await teamdocsStore.initialize();
      } catch {
        // `syncFailed` porte l'état ; la page affiche la relance.
      }
    }

    // Équipe inconnue : retour au tableau de bord, qui porte les cartes de
    // toutes les équipes de l'utilisateur.
    if (!team) {
      navigate("/dashboard");
    }
  });
</script>

{#snippet navActions()}
  <button
    class="btn btn-primary btn-sm"
    onclick={() => navigate(`/createdocument/${teamId}/new`)}
  >
    <PlusIcon size={18} />
    <span>Créer un document</span>
  </button>
{/snippet}

{#snippet emptyAction(_compact: boolean)}{/snippet}

{#snippet filterRow()}
  <FilterToggles
    options={availableTags.map((tag) => ({
      id: tag,
      facet: "tag",
      value: tag,
      label: tag,
    }))}
    selected={filters.tags}
    onToggle={toggleTag}
    onReset={resetFilters}
    disabled={filtersDisabled}
  />
{/snippet}

<ActiveFiltersIndicator filters={activeFilterLabels} onReset={resetFilters} />

<!-- Contenu principal -->
<div transition:fade>
  <DocumentsPageShell
    docs={allDocs}
    readPath={(id) => `/documents/${teamId}/${id}`}
    listPath={`/documents/${teamId}`}
    createPath={`/createdocument/${teamId}/new`}
    canCreate={true}
    width="full"
    class="max-w-4xl"
  >
    <div class="mb-10 space-y-6">
      <!-- Barre d'actions : recherche, tri, ligne de filtres togglables -->
      <ListActionBar
        search={searchQuery}
        onSearch={(value) => (searchQuery = value)}
        searchPlaceholder="Rechercher dans les documents…"
        searchAriaLabel="Rechercher dans les documents"
        sortField={sortBy}
        direction={sortOrder}
        {sortOptions}
        onSortField={setSortField}
        onDirection={toggleSortDirection}
        {filterRow}
        contextAction={emptyAction}
      />
    </div>

    {#if allDocs.length === 0 && teamdocsStore.syncFailed === null}
      <div class="flex justify-center py-12">
        <div class="text-center">
          <div class="loading loading-lg loading-spinner text-primary"></div>
          <p class="text-base-content/60 mt-4 text-sm">
            Chargement des documents...
          </p>
        </div>
      </div>
    {:else if allDocs.length === 0 && teamdocsStore.syncFailed === true}
      <RetryNotice
        message="Impossible de charger les documents."
        retrying={teamdocsStore.loading}
        onRetry={() => teamdocsStore.retry()}
      />
    {:else}
      <!-- Liste des documents -->
      <div class="my-8 space-y-3">
        {#each paginatedDocs as doc (doc.id)}
          <DocCard
            {doc}
            {teamId}
            highlightedTags={filters.tags}
            bgClass="bg-base-100"
          />
        {/each}
      </div>

      <!-- Sentinelle pour lazy loading -->
      {#if paginatedDocs.length < filteredDocs.length}
        <div bind:this={sentinel} class="py-8 text-center">
          <span class="loading loading-md loading-spinner"></span>
        </div>
      {/if}

      <!-- Message si aucun résultat dans une liste non vide -->
      {#if allDocs.length > 0 && filteredDocs.length === 0}
        <div class="py-12 text-center">
          <p class="text-base-content/60 text-lg">
            Aucun document ne correspond aux critères...
          </p>
        </div>
      {/if}

      <!-- Vide vérifié : la dernière passe a réussi. -->
      {#if allDocs.length === 0 && !teamdocsStore.loading}
        <div class="py-12 text-center">
          <p class="text-base-content/60 mb-4 text-lg">
            Aucun document dans cette équipe
          </p>
          <button
            class="btn btn-primary"
            onclick={() => navigate(`/createdocument/${teamId}/new`)}
          >
            <PlusIcon size={18} />
            Créer le premier document
          </button>
        </div>
      {/if}
    {/if}
  </DocumentsPageShell>
</div>
