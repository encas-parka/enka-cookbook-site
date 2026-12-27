<script lang="ts">
  import type { Snippet } from "svelte";
  import { route } from "$lib/router";
  import EventInvitationBanner from "$lib/components/EventInvitationBanner.svelte";
  import EventShareModal from "$lib/components/EventShareModal.svelte";
  import EventTabs from "$lib/components/eventEdit/EventTabs.svelte";
  import EventAccessGate from "$lib/components/eventEdit/EventAccessGate.svelte";
  import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { productsStore } from "$lib/stores/ProductsStore.svelte";
  import { isEventEditClosed } from "$lib/utils/events.utils";

  /**
   * Layout de la branche /event/:id — la barre d'onglets est un chrome de
   * section pleine largeur, au-dessus des panneaux latéraux contextuels.
   *
   * Il enregistre aussi le slot transverse « Inviter » (bouton de barre +
   * modale), une fois pour toute la branche : les pages d'événement n'ont rien
   * à monter. Les pages ne sont rendues qu'une fois l'événement matérialisé
   * (`EventAccessGate`) : l'attente et son échec temporaire n'ont qu'une seule
   * porte, pas un spinner ou un squelette par page.
   */

  let { children }: { children: Snippet } = $props();

  const eventId = $derived(route.params.id);
  const currentEvent = $derived(
    eventId ? eventsStore.getEventById(eventId) : null,
  );
  const shareUserId = $derived(globalState.userId || "");
  // Événement clôturé (surlendemain de dateEnd, jour local) : l'invitation et
  // le lien de partage se ferment avec le reste du cycle de vie.
  const editClosed = $derived(
    currentEvent ? isEventEditClosed(currentEvent) : false,
  );
  const canEditEvent = $derived(
    !!eventId &&
      !editClosed &&
      eventsStore.canUserEditEvent(eventId, shareUserId),
  );

  // Prime du cache produits dès que l'event est matérialisé (ADR 0023 —
  // propriété du scope produits) : les vues en lecture seule de db.products,
  // notamment la mention de fusion sur les cartes recette, sont alimentées
  // même quand la page produits n'a jamais été ouverte. Clé de l'effet :
  // currentEvent?.id, pas route.params.id — le layout réutilisé rejoue au
  // changement d'event, pas à l'arrivée d'un simple paramètre de route.
  $effect(() => {
    const id = currentEvent?.id;
    if (!id) return;
    void productsStore.primeEventProducts(id);
  });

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
  {#if currentEvent}
    <!-- Barre d'onglets : pleine largeur, au-dessus des sidebars de page.
         Masquée sous md — le dropdown central de la navbar fait sélecteur. -->
    <div class="px-4 py-2 max-md:hidden print:hidden">
      <EventTabs {eventId} />
    </div>
  {/if}
{/if}

<EventInvitationBanner />
<EventShareModal />
{#if eventId}
  <EventAccessGate {eventId}>
    {@render children()}
  </EventAccessGate>
{:else}
  {@render children()}
{/if}
