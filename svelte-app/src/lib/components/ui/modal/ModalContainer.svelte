<script lang="ts">
  import type { Snippet } from "svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  type ModalSize = "sm" | "md" | "lg" | "xl";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    fullscreenOnMobile?: boolean;
    closeOnBackdropClick?: boolean;
    hasUnsavedChanges?: boolean;
    confirmCloseMessage?: string;
    maxWidth?: ModalSize;
    maxHeight?: ModalSize;
    /**
     * Hauteur fixe de la boîte hors plein écran mobile (ex. `"h-10/12"`) : la
     * boîte ne change plus de hauteur avec son contenu ou l'onglet actif.
     * Ignorée en plein écran mobile, où la primitive impose `h-dvh`.
     */
    heightClass?: string;
    children: Snippet;
  }

  let {
    isOpen,
    onClose,
    fullscreenOnMobile = true,
    closeOnBackdropClick = false,
    hasUnsavedChanges = false,
    confirmCloseMessage = "Vous avez des modifications non sauvegardées. Voulez-vous vraiment fermer ?",
    maxWidth = "lg",
    maxHeight = "xl",
    heightClass = "",
    children,
  }: Props = $props();

  // Fonctions utilitaires pour contourner le tree-shaking de Tailwind
  // Toutes les classes doivent être mentionnées explicitement
  // max-w : taille maximale (le modal ne peut pas dépasser cette taille)
  // max-h : hauteur maximale (le modal ne peut pas dépasser cette hauteur)
  function getSizeClass(size: ModalSize, dimension: "max-w" | "max-h"): string {
    const sizeMap: Record<ModalSize, Record<typeof dimension, string>> = {
      sm: {
        "max-w": "max-w-[28rem]", // ~448px maximum
        "max-h": "max-h-[85dvh]",
      },
      md: {
        "max-w": "max-w-[48rem]", // ~768px maximum
        "max-h": "max-h-[85dvh]",
      },
      lg: {
        "max-w": "max-w-[64rem]", // ~1024px maximum
        "max-h": "max-h-[85dvh]",
      },
      xl: {
        "max-w": "max-w-[90vw]", // 90% de l'écran maximum
        "max-h": "max-h-[85dvh]",
      },
    };

    return sizeMap[size][dimension];
  }

  const isFullscreenMobile = $derived(
    fullscreenOnMobile && globalState.isMobile,
  );

  const modalBoxClass = $derived(
    isFullscreenMobile
      ? "fixed inset-0 m-0 grid h-dvh w-dvw grid-rows-[auto_1fr_auto] rounded-none"
      : [
          "fixed top-10 m-auto flex flex-col",
          getSizeClass(maxWidth, "max-w"),
          "max-h-[85dvh]",
          heightClass,
        ].join(" "),
  );

  let showConfirmDialog = $state(false);

  function handleClose() {
    if (hasUnsavedChanges) {
      showConfirmDialog = true;
    } else {
      onClose();
    }
  }

  function confirmClose() {
    showConfirmDialog = false;
    onClose();
  }

  function cancelClose() {
    showConfirmDialog = false;
  }

  // Gestion de la touche ESC
  $effect(() => {
    if (!isOpen) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showConfirmDialog) {
        handleClose();
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  });
</script>

<div class="modal {isOpen && 'modal-open'} ">
  <!-- Modal box -->
  {#if isOpen}
    <div
      class="modal-box min-w-0 p-0 {modalBoxClass}"
      role="dialog"
      aria-modal="true"
    >
      {@render children()}
    </div>
  {/if}
</div>

<!-- Confirmation Dialog -->
{#if showConfirmDialog}
  <div class="modal modal-open" style="z-index: 1100">
    <div class="modal-box max-w-md">
      <h3 class="text-lg font-bold">Confirmer la fermeture</h3>
      <p class="py-4">{confirmCloseMessage}</p>
      <div class="modal-action">
        <button class="btn btn-ghost" onclick={cancelClose}>Annuler</button>
        <button class="btn btn-error" onclick={confirmClose}>
          Fermer sans sauvegarder
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  /* S'assurer que le modal est au-dessus de tout */
  :global(.modal) {
    z-index: 1050;
  }
</style>
