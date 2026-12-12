<script lang="ts">
  import { route } from "$lib/router";
  import TeamDocumentPage from "./TeamDocumentPage.svelte";

  // Lecture : un montage par document. L'observation du verrou vit au bail,
  // sans acquisition ; remonter l'instance au changement d'id évite qu'une
  // souscription survive au document quitté.
  const pageKey = $derived(`${route.params.teamId}/${route.params.docId}`);
</script>

{#key pageKey}
  <TeamDocumentPage />
{/key}
