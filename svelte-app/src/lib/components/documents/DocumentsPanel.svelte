<script lang="ts">
  /**
   * Surface desktop du panneau documents : en-tête local + corps et pied
   * partagés avec la modale mobile. Aperçu par défaut, aucune acquisition de
   * bail tant que l'éditeur n'est pas monté.
   */
  import { PanelRightClose } from "@lucide/svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentsPanelBody from "./DocumentsPanelBody.svelte";
  import DocumentsPanelFooter from "./DocumentsPanelFooter.svelte";

  const title = $derived(documentsAccess.title);
</script>

<div class="bg-base-100 flex h-full min-h-0 flex-col">
  <div class="border-line flex shrink-0 items-center gap-2 border-b px-2 py-2">
    <button
      type="button"
      class="btn btn-ghost btn-sm btn-circle"
      aria-label="Replier le panneau des documents"
      onclick={() => void documentsAccess.requestClose()}
    >
      <PanelRightClose class="size-5 shrink-0" />
    </button>
    <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
  </div>

  <DocumentsPanelBody />

  <DocumentsPanelFooter />
</div>
