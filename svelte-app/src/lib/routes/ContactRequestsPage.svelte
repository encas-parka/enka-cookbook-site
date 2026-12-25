<script lang="ts">
  /**
   * Boîte de réception des demandes de contact d'une équipe (liste drill-in).
   * Lecture filtrée par équipe via `contactRequestsStore` (hors sync, TTL
   * 60 s) : recherche, filtre de statut, tri et pagination 20 côté client.
   * L'accès aux demandes est borné aux membres par les règles serveur.
   */
  import { untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { MessageSquare } from "@lucide/svelte";
  import { navigate, p, route } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { contactRequestsStore } from "$lib/stores/ContactRequestsStore.svelte";
  import type { ContactRequestStatus } from "$lib/services/pb-contact-requests";
  import {
    contactRequestStatusBadgeClass,
    contactRequestStatusLabel,
    contactRequestTypeLabel,
    formatContactRequestDate,
  } from "$lib/utils/contact-request-status";
  import { normalizeText } from "$lib/utils/normalize-text";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ListActionBar from "$lib/components/ui/ListActionBar.svelte";
  import type { SortDirection } from "$lib/components/ui/SortMenu.svelte";

  const PAGE_SIZE = 20;
  const SEARCH_MIN_LENGTH = 2;

  type StatusFilter = "all" | ContactRequestStatus;
  type SortField = "updated" | "created";

  const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
    { value: "all", label: "Tous les statuts" },
    { value: "new", label: "Nouvelles" },
    { value: "read", label: "Lues" },
    { value: "answered", label: "Répondues" },
    { value: "archived", label: "Archivées" },
  ];

  const SORT_OPTIONS = [
    { id: "updated", label: "Dernière activité" },
    { id: "created", label: "Réception" },
  ];

  const teamId = $derived(String(route.params.teamId ?? ""));
  const team = $derived(teamId ? teamsStore.getTeamById(teamId) : undefined);

  let searchQuery = $state("");
  let statusFilter = $state<StatusFilter>("all");
  let sortBy = $state<SortField>("updated");
  let sortOrder = $state<SortDirection>("desc");
  let currentPage = $state(1);

  // L'identité est notifiée au store (le store ne lit ni globalState ni
  // pb.authStore) : un changement vide son cache. Le chargement suit
  // l'identité pour relire sous la nouvelle.
  $effect(() => {
    const userId = globalState.userId ?? null;
    untrack(() => contactRequestsStore.setIdentity(userId));
  });

  $effect(() => {
    const id = teamId;
    const userId = globalState.userId ?? null;
    if (!id || !userId) return;
    untrack(() => {
      void contactRequestsStore.load(id);
    });
  });

  // Titre navbar sans le nom d'équipe : le PageHeader N0 porte déjà le nom en
  // meta — une seule fois chaque information à l'écran.
  $effect(() => {
    navBarStore.setConfig({
      title: "Demandes de contact",
      dockSearch: {
        placeholder: "Rechercher une demande…",
        ariaLabel: "Rechercher dans les demandes de contact",
        value: () => searchQuery,
        onInput: (value: string) => {
          searchQuery = value;
          currentPage = 1;
        },
      },
    });
  });

  const rawItems = $derived(teamId ? contactRequestsStore.items(teamId) : []);
  const loaded = $derived(
    teamId ? contactRequestsStore.isLoaded(teamId) : false,
  );
  const loading = $derived(
    teamId ? contactRequestsStore.isLoading(teamId) : false,
  );
  const readError = $derived(
    teamId ? contactRequestsStore.readError(teamId) : null,
  );

  function timestamp(value: string | null | undefined): number {
    if (!value) return 0;
    const iso = value.includes("T") ? value : value.replace(" ", "T");
    const parsed = Date.parse(iso);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  const filteredItems = $derived.by(() => {
    const query = normalizeText(searchQuery.trim());
    const searchActive = query.length >= SEARCH_MIN_LENGTH;

    const filtered = rawItems.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!searchActive) return true;
      const haystack = normalizeText(
        `${item.senderName} ${item.senderEmail} ${item.subject ?? ""} ${item.message}`,
      );
      return haystack.includes(query);
    });

    const direction = sortOrder === "asc" ? 1 : -1;
    return [...filtered].sort((left, right) => {
      const leftValue =
        sortBy === "created"
          ? timestamp(left.created)
          : timestamp(left.updated);
      const rightValue =
        sortBy === "created"
          ? timestamp(right.created)
          : timestamp(right.updated);
      if (leftValue !== rightValue) return (leftValue - rightValue) * direction;
      return String(left.id).localeCompare(String(right.id));
    });
  });

  const totalPages = $derived(
    Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE)),
  );
  const safePage = $derived(Math.min(currentPage, totalPages));
  const paginatedItems = $derived(
    filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
  );

  $effect(() => {
    const pages = totalPages;
    untrack(() => {
      if (currentPage > pages) currentPage = pages;
    });
  });

  function resetFilters() {
    searchQuery = "";
    statusFilter = "all";
    currentPage = 1;
  }

  function goBack() {
    navigate("/dashboard");
  }
</script>

{#snippet filterRow()}
  <div class="flex flex-wrap items-center gap-2">
    <select
      class="select select-sm w-auto min-w-40"
      data-role="status-filter"
      aria-label="Filtrer par statut"
      value={statusFilter}
      onchange={(event) => {
        statusFilter = event.currentTarget.value as StatusFilter;
        currentPage = 1;
      }}
    >
      {#each STATUS_OPTIONS as option (option.value)}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
  </div>
{/snippet}

{#snippet countAction(_compact: boolean)}
  <span class="text-base-content/60 text-sm" data-role="contact-count">
    {filteredItems.length}
    {filteredItems.length > 1 ? "demandes" : "demande"}
  </span>
{/snippet}

<PageContent width="work">
  <PageBack label="Retour au tableau de bord" go={goBack} />

  <PageHeader title="Demandes de contact">
    {#snippet meta()}
      {#if team}
        <p class="text-base-content/70 text-sm" data-role="contact-team-name">
          {team.name}
        </p>
      {/if}
    {/snippet}
  </PageHeader>

  {#if !teamId}
    <div class="alert alert-warning" role="alert">
      <span>Équipe introuvable.</span>
    </div>
    <div class="mt-4">
      <button class="btn btn-primary btn-sm" onclick={goBack}>
        Retour au tableau de bord
      </button>
    </div>
  {:else}
    <ListActionBar
      search={searchQuery}
      onSearch={(value) => {
        searchQuery = value;
        currentPage = 1;
      }}
      searchPlaceholder="Rechercher une demande…"
      searchAriaLabel="Rechercher dans les demandes de contact"
      sortField={sortBy}
      direction={sortOrder}
      sortOptions={SORT_OPTIONS}
      onSortField={(field) => {
        sortBy = field === "created" ? "created" : "updated";
        sortOrder = "desc";
        currentPage = 1;
      }}
      onDirection={() => {
        sortOrder = sortOrder === "asc" ? "desc" : "asc";
        currentPage = 1;
      }}
      {filterRow}
      contextAction={countAction}
    />

    {#if !loaded && !readError}
      <div class="flex justify-center py-12" data-role="contact-loading">
        <div class="text-center">
          <div class="loading loading-lg loading-spinner text-primary"></div>
          <p class="text-base-content/60 mt-4 text-sm">
            Chargement des demandes de contact...
          </p>
        </div>
      </div>
    {:else if readError}
      <RetryNotice
        message="Impossible de charger les demandes de contact."
        retrying={loading}
        onRetry={() => {
          void contactRequestsStore.load(teamId, { force: true });
        }}
      />
    {:else if rawItems.length === 0}
      <div
        class="rounded-box border-base-200 bg-base-200 border-2 border-dashed py-16 text-center"
        data-role="contact-empty"
      >
        <MessageSquare size={40} class="mx-auto mb-4 opacity-40" />
        <p class="text-base-content/70 text-sm">
          Aucune demande de contact pour le moment.
        </p>
      </div>
    {:else if filteredItems.length === 0}
      <div
        class="rounded-box border-base-200 bg-base-200 border-2 border-dashed py-16 text-center"
        data-role="contact-filtered-empty"
      >
        <p class="text-base-content/70 mb-4 text-sm">
          Aucune demande ne correspond à ces filtres.
        </p>
        <button class="btn btn-sm" onclick={resetFilters}>
          Réinitialiser les filtres
        </button>
      </div>
    {:else}
      <div class="my-4 space-y-3" transition:fade>
        {#each paginatedItems as request (request.id)}
          <a
            class="rounded-box border-line bg-base-100 hover:border-accent/60 block border p-4 text-sm shadow-sm transition"
            href={p(`/dashboard/teams/${teamId}/contact/${request.id}`)}
            data-role="contact-row"
            data-request-id={request.id}
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-semibold">{request.senderName}</p>
                {#if request.subject}
                  <p
                    class="text-base-content/80 text-sm"
                    data-role="contact-subject"
                  >
                    {request.subject}
                  </p>
                {/if}
                <p class="text-base-content/70 text-xs break-all">
                  {request.senderEmail}
                </p>
              </div>
              <div class="flex shrink-0 flex-wrap items-center gap-2">
                {#if contactRequestTypeLabel(request.requestType)}
                  <span
                    class="badge badge-outline text-xs whitespace-nowrap"
                    data-role="contact-type"
                  >
                    {contactRequestTypeLabel(request.requestType)}
                  </span>
                {/if}
                <span
                  class="badge badge-soft whitespace-nowrap {contactRequestStatusBadgeClass(
                    request.status,
                  )}"
                  data-role="contact-status"
                >
                  {contactRequestStatusLabel(request.status)}
                </span>
                <span class="text-base-content/60 text-xs">
                  {formatContactRequestDate(request.updated)}
                </span>
              </div>
            </div>
            <p class="text-base-content/70 mt-2 line-clamp-2">
              {request.message}
            </p>
          </a>
        {/each}
      </div>

      {#if totalPages > 1}
        <div
          class="mt-6 flex flex-wrap items-center justify-between gap-2"
          data-role="contact-pagination"
        >
          <button
            class="btn btn-sm"
            data-action="previous-page"
            disabled={safePage <= 1}
            onclick={() => (currentPage = safePage - 1)}
          >
            Précédent
          </button>
          <span class="text-sm" data-role="contact-page">
            Page {safePage} sur {totalPages}
          </span>
          <button
            class="btn btn-sm"
            data-action="next-page"
            disabled={safePage >= totalPages}
            onclick={() => (currentPage = safePage + 1)}
          >
            Suivant
          </button>
        </div>
      {/if}
    {/if}
  {/if}
</PageContent>
