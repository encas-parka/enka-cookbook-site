<script lang="ts">
  /**
   * Sonde du parcours d'invitation : le layout réel (qui enregistre le slot et
   * monte la modale) et la vraie barre d'actions, dans la même cible. La
   * sous-page est inerte — seul le chrome porte le contrat.
   */
  import EventLayout from "$lib/routes/EventLayout.svelte";
  import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
</script>

<EventLayout>
  {#snippet children()}
    <p data-testid="event-subpage">Sous-page</p>
  {/snippet}
</EventLayout>

<PageActionDock />
