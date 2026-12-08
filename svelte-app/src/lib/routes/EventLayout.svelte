<script lang="ts">
  import type { Snippet } from "svelte";
  import { route } from "$lib/router";
  import EventInvitationBanner from "$lib/components/EventInvitationBanner.svelte";
  import EventShareModal from "$lib/components/EventShareModal.svelte";
  import EventTabs from "$lib/components/eventEdit/EventTabs.svelte";
  import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  /**
   * Layout de la branche /event/:id — la barre d'onglets est un chrome de
   * section pleine largeur, au-dessus des panneaux latéraux contextuels.
   *
   * Il enregistre aussi le slot transverse « Inviter » (bouton de barre +
   * modale), une fois pour toute la branche : les pages d'événement n'ont rien
   * à monter.
   */

  let { children }: { children: Snippet } = $props();

  const eventId = $derived(route.params.id);
  const shareUserId = $derived(globalState.userId || "");
  const canEditEvent = $derived(
    !!eventId && eventsStore.canUserEditEvent(eventId, shareUserId),
  );

  // Ré-enregistre à chaque changement d'événement ou de droit d'édition ; le
  // jeton du store garde un nettoyage tardif sans effet.
  $effect(() => {
    if (!eventId) return;
    return eventShareStore.register({
      eventId,
      canEdit: canEditEvent,
      userId: shareUserId,
    });
  });
</script>

{#if eventId}
  <!-- Barre d'onglets : pleine largeur, au-dessus des sidebars de page.
       Masquée sous md — le dropdown central de la navbar fait sélecteur. -->
  <div class="px-4 py-2 max-md:hidden print:hidden">
    <EventTabs {eventId} />
  </div>
{/if}

<EventInvitationBanner />
<EventShareModal />
{@render children()}
