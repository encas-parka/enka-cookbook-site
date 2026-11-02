<script lang="ts">
  import { fade } from "svelte/transition";
  import { SvelteSet } from "svelte/reactivity";
  import { untrack } from "svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { route } from "$lib/router";
  import { getContributors } from "$lib/utils/event-stats-helpers";
  import EventTodoList from "$lib/components/eventTodo/EventTodoList.svelte";
  import EventDocumentsBloc from "$lib/components/documents/EventDocumentsBloc.svelte";
  import { ListTodo } from "@lucide/svelte";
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

  // Permissions
  const canEdit = $derived(
    online.current &&
      eventsStore.canUserEditEvent(eventId || "", globalState.userId || "") &&
      currentEvent?.status !== "canceled",
  );

  // Unique taskOn types in event todos (depuis le store, plus currentEvent.todos)
  const uniqueTaskOnTypes = $derived.by(() => {
    const types = new SvelteSet<string>();
    eventTodosStore.todos.forEach((todo) => {
      if (todo.taskOn) types.add(todo.taskOn);
    });
    return Array.from(types);
  });

  // Init keyée sur l'id — « init par id, jamais par montage » : sv-router
  // réutilise le composant entre /event/A et /event/B, l'effet rejoue donc
  // l'initialisation au changement d'id (le store reset son bridge seul).
  let initialisedFor = $state<string | null>(null);
  // Non réactif : anti-doublon pendant l'init, sans déclencher de re-run.
  let initInFlightFor: string | null = null;

  $effect(() => {
    if (!eventId || !currentEvent) return;
    if (initialisedFor === eventId || initInFlightFor === eventId) return;

    initInFlightFor = eventId;
    const id = eventId;
    void untrack(async () => {
      try {
        await eventTodosStore.initializeForEvent(id);
        // Succès seul marque l'init faite : un échec laisse l'id « non fait »
        // et le prochain re-run de l'effet (changement d'event, arrivée de la
        // donnée) retente.
        initialisedFor = id;
      } catch (error) {
        console.error(
          "[EventTodosPage] Erreur lors de l'initialisation:",
          error,
        );
      } finally {
        if (initInFlightFor === id) initInFlightFor = null;
      }
    });
  });

  // Max-width based on number of types
  const maxWidthClass = $derived(
    uniqueTaskOnTypes.length >= 3
      ? "max-w-5xl"
      : uniqueTaskOnTypes.length >= 2
        ? "max-w-4xl"
        : "max-w-3xl",
  );

  // Navbar configuration
  $effect(() => {
    if (currentEvent) {
      navBarStore.setConfig({
        title: `Tâches : ${currentEvent.name}`,
        actions: navActions,
      });
    }
  });
</script>

{#snippet navActions()}
  <!-- Pas d'actions spécifiques pour cette page -->
{/snippet}

<div class="bg-base-200 min-h-lvh px-4 pt-4 pb-20 md:px-20" transition:fade>
  <!-- Header -->

  <!-- Bloc Documents attachés -->
  {#if eventId}
    <div class="mx-auto mt-4 {maxWidthClass}">
      <EventDocumentsBloc
        {eventId}
        tag="tache"
        tagLabel="Tâches"
        canEdit={!!canEdit}
      />
    </div>
  {/if}

  <!-- Todo List -->
  {#if currentEvent}
    <div class="mx-auto mt-6 {maxWidthClass}">
      <div class="mb-4 flex items-center gap-4">
        <ListTodo class="text-primary size-5" />
        <h2 class="text-xl font-bold">
          Tâches ({eventTodosStore.todos.length}) - {currentEvent.name}
        </h2>
      </div>
      <EventTodoList
        eventId={currentEvent.id}
        todos={eventTodosStore.todos}
        {contributors}
        disabled={!canEdit}
      />
    </div>
  {:else}
    <div class="flex items-center justify-center py-20">
      <span class="loading loading-lg loading-spinner text-primary"></span>
    </div>
  {/if}
</div>
