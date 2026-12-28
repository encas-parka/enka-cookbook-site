<script lang="ts">
  /**
   * Coquille d'accès aux documents : drawer droit sur desktop, modale plein
   * écran sur mobile. Le choix est structurel (deux composants aux DOM et
   * cycles de vie différents — `@abhivarde/svelte-drawer` vs ModalContainer),
   * pas un simple placement CSS : `globalState.isMobile` est donc la source.
   * Corps et pied sont partagés ; seule l'enveloppe change.
   *
   * Offset desktop : `HeaderNav` pose `min-h-12` (3rem) et `LeftPanel` s'aligne
   * en `top-12 h-[calc(100dvh-3rem)]` — même source pour le contenu du tiroir,
   * l'overlay restant plein écran. Pas de resize ni de snap points dans ce lot.
   *
   * Aucune écriture d'URL : ni ouverture, ni changement de document sélectionné.
   */
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentsPanel from "./DocumentsPanel.svelte";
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
    <ModalHeader
      {title}
      onClose={() => void documentsAccess.requestClose()}
    />
    <ModalContent>
      <DocumentsPanelBody padded={false} />
    </ModalContent>
    <ModalFooter>
      <DocumentsPanelFooter bare={true} />
    </ModalFooter>
  </ModalContainer>
{/if}
