<script lang="ts">
  import { route } from "$lib/router";
  import EventEditPage from "./EventEditPage.svelte";

  // sv-router réutilise le composant entre deux urls du même motif : la page
  // suppose « un montage = un event » (shadow draft, verrou event_*, heartbeat,
  // autosave). Remonter l'instance au changement d'id restaure cette sémantique :
  // onDestroy libère le verrou quitté avant que le nouveau bail ne s'ouvre.
  const pageKey = $derived(route.params.id);
</script>

{#key pageKey}
  <EventEditPage />
{/key}
