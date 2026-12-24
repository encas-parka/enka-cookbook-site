<script lang="ts">
  import { route } from "$lib/router";
  import TeamPublicPageEdit from "./TeamPublicPageEdit.svelte";

  // sv-router réutilise le composant entre deux équipes du même motif :
  // la page suppose « un montage = une page publique d'équipe ».
  const pageKey = $derived(route.params.teamId ?? "");
</script>

{#key pageKey}
  <TeamPublicPageEdit />
{/key}
