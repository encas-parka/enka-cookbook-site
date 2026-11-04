<script lang="ts">
  import { ArrowRight, Calendar, Plus, Users } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { p } from "$lib/router";
  import ListEventCard from "./ListEventCard.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";

  interface Props {
    currentEvents: EnrichedEvent[]; // Déjà triés et filtrés (date >= aujourd'hui)
    userTeamIds: string[];
    loading?: boolean;
  }

  let { currentEvents, userTeamIds, loading = false }: Props = $props();

  // État : false = événements externes uniquement, true = tous les événements
  let showAllEvents = $state(true);

  // Événements externes : utilisateur est contributor mais pas dans ses équipes
  // currentEvents est déjà trié par dateStart croissant dans le store
  const externalEvents = $derived.by(() => {
    const userId = globalState.user?.id;
    if (!userId) return [];

    return currentEvents.filter((event) => {
      // L'événement n'appartient pas aux équipes de l'utilisateur
      // (la relation teams porte des ids PocketBase)
      const belongsToUserTeams = event.teams?.some((id) =>
        userTeamIds.includes(id),
      );

      if (belongsToUserTeams) return false;

      // L'utilisateur est dans les contributors
      const isContributor = event.contributors?.some((c) => c.id === userId);

      return isContributor;
    });
  });

  // Événements des équipes de l'utilisateur
  const teamEvents = $derived.by(() => {
    return currentEvents.filter((event) => {
      return event.teams?.some((id) => userTeamIds.includes(id));
    });
  });

  // Événements à afficher selon le toggle
  const displayedEvents = $derived.by(() => {
    return showAllEvents ? [...externalEvents, ...teamEvents] : externalEvents;
  });

  // Sous-titre du header selon l'état vide / le toggle
  const subtitle = $derived.by(() => {
    if (currentEvents.length === 0) return "Aucun événement à venir";
    if (showAllEvents) {
      const count = displayedEvents.length;
      return `${count} événement${count > 1 ? "s" : ""} à venir`;
    }
    return `${externalEventsCount} événement${externalEventsCount > 1 ? "s" : ""} hors équipe`;
  });

  // Statistiques pour le badge
  const totalEventsCount = $derived.by(
    () => externalEvents.length + teamEvents.length,
  );
  const externalEventsCount = $derived.by(() => externalEvents.length);

  // Handler pour le toggle
  function toggleEventsView() {
    showAllEvents = !showAllEvents;
  }
</script>

<!-- Carte toujours rendue : les états vides parlent (alertes), les actions
     restent accessibles (historique, création) quel que soit le contenu. -->
<div
  class="card border-base-200 bg-base-100 max-sm:card-sm mb-6 border shadow-md"
>
  <div class="card-body">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-3">
        <Calendar class="text-primary h-6 w-6 stroke-3" />
        <div>
          <h2 class="card-title mb-1">
            {showAllEvents ? "Tous mes événements" : "Invitations externes"}
          </h2>
          <p class="text-base-content/60 text-sm">{subtitle}</p>
        </div>
      </div>

      <!-- Actions : toggle invitations + accès à l'historique + création -->
      <div class="ms-auto flex flex-wrap items-center gap-1">
        {#if teamEvents.length > 0}
          <button
            class="btn btn-link btn-secondary btn-sm"
            onclick={toggleEventsView}
          >
            {#if showAllEvents}
              Voir les invitations externes uniquement
            {:else}
              Voir tous mes événements
              <div class="badge badge-soft badge-sm badge-secondary">
                {totalEventsCount}
              </div>
            {/if}
          </button>
        {/if}
        <a class="btn btn-link btn-sm" href={p("/eventList")}>
          Voir les événements passés
          <ArrowRight class="ml-2 h-4 w-4" />
        </a>
        <a
          class="btn btn-soft btn-primary sm:btn-sm"
          href={p("/dashboard/eventCreate")}
        >
          <Plus class="h-4 w-4" />
          Créer un événement
        </a>
      </div>
    </div>

    {#if !loading && currentEvents.length === 0}
      {#if eventsStore.count === 0 && eventsStore.syncFailed === null}
        <div class="flex justify-center py-6">
          <div class="text-center">
            <div class="loading loading-lg loading-spinner text-primary"></div>
            <p class="text-base-content/60 mt-4 text-sm">
              Chargement des événements...
            </p>
          </div>
        </div>
      {:else if eventsStore.count === 0 && eventsStore.syncFailed === true}
        <RetryNotice
          message="Impossible de charger les événements."
          retrying={eventsStore.loading}
          onRetry={() => eventsStore.retry()}
        />
      {:else}
        <!-- Pas d'événements du tout : alerte + portes de sortie (ci-dessus) -->
        <div class="alert alert-info" role="status">
          <Calendar class="size-5 shrink-0" />
          <span>
            Aucun événement à venir. Créez-en un pour préparer votre prochaine
            cantine, ou retrouvez votre historique via « Événements passés ».
          </span>
        </div>
      {/if}
    {:else if !loading && !showAllEvents && externalEvents.length === 0}
      <!-- Toggle "invitations externes" actif, mais aucune invitation -->
      <div class="alert alert-info" role="status">
        <Users class="size-5 shrink-0" />
        <span>
          Aucune invitation à participer à un événement hors de vos équipes.
        </span>
      </div>
    {:else}
      <!-- Liste des événements -->
      <ListEventCard
        events={displayedEvents}
        {loading}
        cardClass={showAllEvents ? "" : "border-l-4 border-info"}
      />
    {/if}
  </div>
</div>
