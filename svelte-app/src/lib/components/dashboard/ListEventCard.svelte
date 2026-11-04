<script lang="ts">
  import { Calendar } from "@lucide/svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import EventCard from "./EventCard.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  interface Props {
    events: EnrichedEvent[];
    cardClass?: string;
    loading?: boolean;
  }

  let { events = [], loading = false, cardClass = "" }: Props = $props();

  function hasInvitation(eventId: string) {
    return eventsStore.getRsvpStatus(eventId) === "invited";
  }
</script>

{#if loading}
  <!-- Skeleton loader -->
  <div class="space-y-6 py-4">
    <div class="skeleton h-40 w-full rounded-lg"></div>
    <div class="skeleton h-40 w-full rounded-lg"></div>
    <div class="skeleton h-40 w-full rounded-lg"></div>
  </div>
{:else if events.length === 0}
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
    <div class="py-6 text-center">
      <Calendar size={32} class="text-base-content/20 mx-auto mb-3" />
      <p class="text-base-content/60 mb-4 text-sm">Aucun événement prévu</p>
    </div>
  {/if}
{:else}
  <!-- Événements à venir -->
  {#if events.length > 0}
    <div class="my-4">
      <div class="space-y-6">
        {#each events as event (event.id)}
          <EventCard
            {event}
            {cardClass}
            contributorStatus={hasInvitation(event.id) ? "invited" : null}
          />
        {/each}
      </div>
    </div>
  {/if}
{/if}
