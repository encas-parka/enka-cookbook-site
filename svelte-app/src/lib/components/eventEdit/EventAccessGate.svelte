<script lang="ts">
  import type { Snippet } from "svelte";
  import { navigate } from "$lib/router";
  import {
    EVENT_DENIED_TARGET,
    notifyEventDenied,
  } from "$lib/router/event-access";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  /**
   * Porte d'accès de la branche `/event/:id` : ne rend les pages qu'une fois
   * l'événement matérialisé. Le guard a déjà tranché le refus définitif
   * (403/404 → redirection) ; ici on porte l'attente (spinner) et son échec
   * temporaire (transport, 5xx, timeout) avec une relance explicite, au lieu
   * de laisser chaque page sur un chargement sans fin.
   */
  let { eventId, children }: { eventId: string; children: Snippet } = $props();

  let retrying = $state(false);
  let deniedHandled = false;

  const currentEvent = $derived(eventsStore.getEventById(eventId));
  const ensureOutcome = $derived(eventsStore.getEnsureOutcome(eventId));
  const unavailable = $derived(
    !currentEvent && ensureOutcome?.status === "unavailable",
  );

  // Un refus peut devenir connu après le montage (lecture tardive, retry) : la
  // porte redirige elle-même, sans dépendre d'un rendu de page.
  $effect(() => {
    if (!currentEvent && ensureOutcome?.status === "denied") redirectDenied();
  });

  function redirectDenied() {
    if (deniedHandled) return;
    deniedHandled = true;
    notifyEventDenied(eventId, "EventAccessGate");
    navigate(EVENT_DENIED_TARGET, { replace: true });
  }

  async function retryEvent() {
    if (retrying) return;
    retrying = true;
    try {
      const outcome = await eventsStore.ensureEvent(eventId);
      if (outcome.status === "denied") redirectDenied();
    } finally {
      retrying = false;
    }
  }
</script>

{#if currentEvent}
  {@render children()}
{:else if unavailable}
  <div class="mx-auto w-full max-w-xl px-4 py-16">
    <RetryNotice
      message="Impossible de charger cet événement."
      {retrying}
      onRetry={retryEvent}
    />
  </div>
{:else}
  <div
    class="flex items-center justify-center py-20"
    role="status"
    aria-label="Chargement de l'événement"
  >
    <span class="loading loading-lg loading-spinner text-primary"></span>
  </div>
{/if}
