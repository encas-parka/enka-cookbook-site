<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { navigate } from "$lib/router";
  import { PlusIcon } from "@lucide/svelte";
  import DocCard from "$lib/components/documents/DocCard.svelte";
  import DocumentsPageShell from "$lib/components/documents/DocumentsPageShell.svelte";
  import ListSearchInput from "$lib/components/ui/ListSearchInput.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import BadgeEventStatus from "$lib/components/ui/BadgeEventStatus.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { online } from "svelte/reactivity/window";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import { normalizeText } from "$lib/utils/normalize-text";

  import { route } from "$lib/router";

  let eventId = $derived(route.params.id || "");

  // État local
  let searchQuery = $state("");
  let pageSize = 20;
  let currentPage = $state(1);
  let sentinel = $state<HTMLElement | undefined>();

  // Événement courant
  const currentEvent = $derived(eventsStore.getEventById(eventId));
  const canEdit = $derived(
    currentEvent
      ? online.current &&
          eventsStore.canUserEditEvent(eventId, globalState.userId || "")
      : false,
  );

  // Documents de l'événement. Le bridge Dexie porte le cache : ne pas le
  // masquer derrière `isInitialized`.
  const allDocs = $derived(teamdocsStore.getEventDocuments(eventId));

  // Filtrage par recherche
  const filteredDocs = $derived.by(() => {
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
    return allDocs;
  });

  // Tri par date de modification (plus récent d'abord)
  const sortedDocs = $derived(
    [...filteredDocs].sort(
      (a, b) =>
        new Date(b.updated || 0).getTime() - new Date(a.updated || 0).getTime(),
    ),
  );

  const docCount = $derived(filteredDocs.length);

  const paginatedDocs = $derived(sortedDocs.slice(0, currentPage * pageSize));

  // Lazy loading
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

  // Reset pagination
  $effect(() => {
    filteredDocs;
    currentPage = 1;
  });

  // Navbar : la page n'expose aucune action ; la config vide remplace celle
  // de la route précédente.
  $effect(() => {
    navBarStore.setConfig({});
  });

  onMount(async () => {
    if (!teamdocsStore.isInitialized) {
      try {
        await teamdocsStore.initialize();
      } catch {
        // `syncFailed` porte l'état ; la page affiche la relance.
      }
    }
  });
</script>

<div class="min-h-lvh" transition:fade>
  <DocumentsPageShell
    docs={allDocs}
    readPath={(id) => `/event/${eventId}/document/${id}`}
    listPath={`/event/${eventId}/documents`}
    createPath={canEdit ? `/event/${eventId}/document/create` : undefined}
    canCreate={canEdit}
  >
    <!-- Header -->
    <PageHeader
      title={currentEvent?.name ?? "Documents"}
      dateRange={formatDateRange(
        currentEvent?.dateStart,
        currentEvent?.dateEnd,
      )}
    >
      {#snippet badge()}
        {#if currentEvent}
          <BadgeEventStatus status={currentEvent.status} />
        {/if}
      {/snippet}

      {#snippet meta()}
        {#if allDocs.length > 0}
          <span class="text-sm">
            {docCount} document{docCount > 1 ? "s" : ""}
          </span>
        {/if}
      {/snippet}

      {#snippet actions()}
        {#if canEdit}
          <button
            class="btn btn-primary"
            onclick={() => navigate(`/event/${eventId}/document/create`)}
          >
            <PlusIcon class="size-4" />
            Créer un document
          </button>
        {/if}
      {/snippet}
    </PageHeader>

    <div class="mb-6">
      <ListSearchInput
        value={searchQuery}
        onInput={(value) => (searchQuery = value)}
        placeholder="Rechercher dans les documents..."
        size="lg"
        onKeydown={(event) => {
          if (event.key === "Escape") searchQuery = "";
        }}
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
      <div class="my-4 space-y-3">
        {#each paginatedDocs as doc (doc.id)}
          <DocCard {doc} {eventId} bgClass="bg-base-100" />
        {/each}
      </div>

      {#if paginatedDocs.length < filteredDocs.length}
        <div bind:this={sentinel} class="py-8 text-center">
          <span class="loading loading-md loading-spinner"></span>
        </div>
      {/if}

      {#if filteredDocs.length === 0 && !teamdocsStore.loading}
        <div class="py-12 text-center">
          <p class="text-base-content/60 text-lg">
            {searchQuery.length >= 2
              ? "Aucun document ne correspond à la recherche"
              : "Aucun document pour cet événement"}
          </p>
          {#if canEdit && searchQuery.length < 2}
            <button
              class="btn btn-primary mt-4"
              onclick={() => navigate(`/event/${eventId}/document/create`)}
            >
              <PlusIcon size={18} />
              Créer le premier document
            </button>
          {/if}
        </div>
      {/if}
    {/if}
  </DocumentsPageShell>
</div>
