<script lang="ts">
  import { route } from "$lib/router";
  import ContactRequestDetailPage from "./ContactRequestDetailPage.svelte";

  // Un montage = une demande : changer d'équipe ou de demande remonte la page
  // (état local, marquage `read` déjà tenté, formulaire de réponse).
  const pageKey = $derived(
    `${route.params.teamId ?? ""}/${route.params.requestId ?? ""}`,
  );
</script>

{#key pageKey}
  <ContactRequestDetailPage />
{/key}
