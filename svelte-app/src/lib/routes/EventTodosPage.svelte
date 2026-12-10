<script lang="ts">
  import { fade } from "svelte/transition";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { route } from "$lib/router";
  import { getContributors } from "$lib/utils/event-stats-helpers";
  import { createScopedInit } from "$lib/utils/scoped-init.svelte";
  import EventTodoList from "$lib/components/eventTodo/EventTodoList.svelte";
  import EventDocumentsBloc from "$lib/components/documents/EventDocumentsBloc.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import BadgeEventStatus from "$lib/components/ui/BadgeEventStatus.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { formatDateRange, toInputDate } from "$lib/utils/date-helpers";
  import { online } from "svelte/reactivity/window";

  // Event data — le guard matérialise l'event (ensureEvent) ; la lecture
  // reste réactive : currentEvent repeuple la page quand la donnée arrive,
  // le rendu conditionnel plus bas n'a pas besoin d'init propre.
  let eventId = $derived(route.params.id);
  const currentEvent = $derived(
    eventId ? eventsStore.getEventById(eventId) : null,
  );

  // Contributors derived from currentEvent
  const contributors = $derived(getContributors(currentEvent));
  // Journées de l'événement pour la cohérence échéance/moment des tâches
  // (normalisées ici, source unique du tuyau vers liste, items et modale).
  const eventStartDay = $derived(
    toInputDate(currentEvent?.dateStart) || undefined,
  );
  const eventEndDay = $derived(toInputDate(currentEvent?.dateEnd) || undefined);
  const todoCount = $derived(eventTodosStore.todos.length);

  // Permissions
  const canEdit = $derived(
    online.current &&
      eventsStore.canUserEditEvent(eventId || "", globalState.userId || "") &&
      currentEvent?.status !== "canceled",
  );

  // Init keyée sur l'id — « init par id, jamais par montage » : sv-router
  // réutilise le composant entre /event/A et /event/B. Le verdict décide du
  // marquage : ready/stale seulement ; failed ouvre « Réessayer » sans
  // marquer (ADR 0009 — init d'une page event).
  const eventInit = createScopedInit({
    key: () => (eventId && currentEvent ? eventId : null),
    init: (id) => eventTodosStore.initializeForEvent(id),
    retry: (id) => eventTodosStore.retry(id),
    onError: (error) =>
      console.error("[EventTodosPage] Erreur lors de l'initialisation:", error),
  });

  // Navbar : la page n'expose aucune action ; la config vide remplace celle
  // de la route précédente.
  $effect(() => {
    if (currentEvent) {
      navBarStore.setConfig({});
    }
  });
</script>

<div class="min-h-lvh" transition:fade>
  <PageContent class="space-y-6">
    <!-- Todo List -->
    {#if currentEvent}
      <PageHeader
        title={currentEvent.name}
        dateRange={formatDateRange(
          currentEvent.dateStart,
          currentEvent.dateEnd,
        )}
      >
        {#snippet badge()}
          <BadgeEventStatus status={currentEvent.status} />
        {/snippet}

        {#snippet meta()}
          <span class="text-sm">
            {todoCount} tâche{todoCount > 1 ? "s" : ""}
          </span>
        {/snippet}
      </PageHeader>
      {#if eventInit.failedFor === eventId && eventTodosStore.todos.length === 0}
        <div class="mb-4">
          <RetryNotice
            message="Impossible de charger les tâches et aucune copie locale n'est disponible."
            retrying={eventInit.retrying}
            onRetry={() => eventInit.retry()}
          />
        </div>
      {/if}
      <!-- Bloc Documents attachés -->
      {#if eventId}
        <EventDocumentsBloc
          {eventId}
          tag="tache"
          tagLabel="Tâches"
          canEdit={!!canEdit}
        />
      {/if}
      <EventTodoList
        eventId={currentEvent.id}
        todos={eventTodosStore.todos}
        {contributors}
        {eventStartDay}
        {eventEndDay}
        disabled={!canEdit}
      />
    {:else}
      <div class="flex items-center justify-center py-20">
        <span class="loading loading-lg loading-spinner text-primary"></span>
      </div>
    {/if}
  </PageContent>
</div>
