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
  import DocumentSearchBar from "$lib/components/documents/DocumentSearchBar.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { online } from "svelte/reactivity/window";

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
      const normalized = searchQuery
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "");
      return allDocs.filter((doc) => {
        const titleMatch = (doc.title ?? "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .includes(normalized);
        const contentMatch = doc.content
          ?.toLowerCase()
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .includes(normalized);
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

  // Navbar
  $effect(() => {
    navBarStore.setConfig({
      title: `Documents - ${currentEvent?.name || "Événement"}`,
      actions: navActions,
    });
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

{#snippet navActions()}{/snippet}

<div class="bg-base-200 min-h-lvh" transition:fade>
  <PageContent width="reading">
    <!-- Header -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-4">
      {#if currentEvent}
        <h2 class="text-xl font-bold">
          {paginatedDocs?.length} Documents - {currentEvent.name}
        </h2>
      {/if}
      {#if canEdit}
        <button
          class="btn btn-primary btn-sm ms-auto"
          onclick={() => navigate(`/event/${eventId}/document/create`)}
        >
          <PlusIcon class="mr-1 size-4" />
          Créer un document
        </button>
      {/if}
    </div>

    <div class="mb-6">
      <DocumentSearchBar
        bind:searchQuery
        onReset={() => (searchQuery = "")}
        placeholder="Rechercher dans les documents..."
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
  </PageContent>
</div>
