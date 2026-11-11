<script lang="ts">
  import type { Snippet } from "svelte";
  import { route } from "$lib/router";
  import EventInvitationBanner from "$lib/components/EventInvitationBanner.svelte";
  import EventTabs from "$lib/components/eventEdit/EventTabs.svelte";

  /**
   * Layout de la branche /event/:id — la barre d'onglets est un chrome de
   * section pleine largeur, au-dessus des panneaux latéraux contextuels.
   */

  let { children }: { children: Snippet } = $props();

  const eventId = $derived(route.params.id);
</script>

{#if eventId}
  <!-- Barre d'onglets : pleine largeur, au-dessus des sidebars de page.
       Masquée sous md — le dropdown central de la navbar fait sélecteur. -->
  <div class="px-4 py-2 max-md:hidden print:hidden">
    <EventTabs {eventId} />
  </div>
{/if}

<EventInvitationBanner />
{@render children()}
