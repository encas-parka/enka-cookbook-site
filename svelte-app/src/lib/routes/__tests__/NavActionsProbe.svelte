<script lang="ts">
  /**
   * Sonde de test : rend les actions que la page a confiées à la navbar.
   * Le snippet vit dans la page ; ce composant ne fait que le monter pour
   * rendre le geste cliquable en happy-dom.
   */
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
</script>

{@render navBarStore.actions?.()}
