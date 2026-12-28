<script lang="ts">
  /**
   * Coquille d'accès aux documents sur mobile : modale plein écran. Sur
   * desktop, le panneau est rendu par la page événement dans
   * `ResizableSidePanel` (panneau latéral redimensionnable, largeur
   * persistée) — ce composant n'y rend rien. `globalState.isMobile` reste la
   * source du choix. Corps et pied sont partagés.
   *
   * Aucune écriture d'URL : ni ouverture, ni changement de document sélectionné.
   */
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentsPanelBody from "./DocumentsPanelBody.svelte";
  import DocumentsPanelFooter from "./DocumentsPanelFooter.svelte";

  const title = $derived(documentsAccess.config?.tagLabel || "Documents");
</script>

{#if documentsAccess.active && globalState.isMobile}
  <ModalContainer
    isOpen={documentsAccess.isOpen}
    onClose={() => void documentsAccess.requestClose()}
    closeOnBackdropClick={true}
    fullscreenOnMobile={true}
    maxWidth="xl"
  >
    <ModalHeader {title} onClose={() => void documentsAccess.requestClose()} />
    <ModalContent>
      <DocumentsPanelBody padded={false} />
    </ModalContent>
    <ModalFooter>
      <DocumentsPanelFooter bare={true} />
    </ModalFooter>
  </ModalContainer>
{/if}
