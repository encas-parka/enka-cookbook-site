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
  import {
    Drawer,
    DrawerOverlay,
    DrawerContent,
  } from "@abhivarde/svelte-drawer";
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

  function onOpenChange(next: boolean): void {
    if (next) {
      documentsAccess.open();
    } else {
      void documentsAccess.requestClose();
    }
  }
</script>

{#if documentsAccess.active}
  {#if globalState.isMobile}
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
  {:else}
    <Drawer
      open={documentsAccess.isOpen}
      {onOpenChange}
      direction="right"
      closeOnEscape={true}
    >
      <DrawerOverlay class="fixed inset-0 z-[1050] bg-black/20" />
      <DrawerContent
        class="bg-base-100 fixed top-12 right-0 z-[1060] flex h-[calc(100dvh-3rem)] w-[80vw] max-w-[48rem] flex-col shadow-xl"
      >
        <DocumentsPanel />
      </DrawerContent>
    </Drawer>
  {/if}
{/if}
