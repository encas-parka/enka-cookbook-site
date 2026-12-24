<script lang="ts">
  import { route } from "$lib/router";
  import ContactRequestsPage from "./ContactRequestsPage.svelte";

  // sv-router réutilise le composant entre deux équipes du même motif :
  // la page suppose « un montage = une boîte de réception d'équipe ».
  const pageKey = $derived(route.params.teamId ?? "");
</script>

{#key pageKey}
  <ContactRequestsPage />
{/key}
