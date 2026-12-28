<script lang="ts">
  import { ArrowUp } from "@lucide/svelte";
  import { scrollY } from "svelte/reactivity/window";
  import { fade } from "svelte/transition";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  // Le panneau documents occupe la colonne droite : le bouton flottant s'y
  // superposerait. On l'omet tant que le panneau est ouvert (hors mobile, où
  // c'est une modale plein écran).
  const documentsPanelOpen = $derived(
    documentsAccess.isOpen && documentsAccess.active && !globalState.isMobile,
  );

  let showButton = $derived(
    (scrollY.current || 0) > 300 && !documentsPanelOpen,
  );

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
</script>

{#if showButton}
  <button
    onclick={scrollToTop}
    class="btn btn-circle btn-primary fixed right-[2%] bottom-[calc(var(--dock-h)+2.25rem)] z-30 rounded-full shadow-lg"
    aria-label="Retour en haut de page"
    transition:fade
  >
    <ArrowUp class="h-6 w-6" />
  </button>
{/if}
