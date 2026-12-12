<script lang="ts">
  /**
   * Filet de l'ancienne URL `/editdocument/:teamId/:docId`. Le hook de route
   * redirige avant montage ; ce composant couvre le cas où la navigation
   * initiale aurait déjà résolu le composant avant le hook.
   */
  import { onMount } from "svelte";
  import { navigateTo, route, searchParams } from "$lib/router";

  onMount(() => {
    const target =
      searchParams.get("mode") === "edit"
        ? `/documents/${route.params.teamId}/${route.params.docId}/edit`
        : `/documents/${route.params.teamId}/${route.params.docId}`;
    void navigateTo(target, { replace: true });
  });
</script>
