<script lang="ts">
  /**
   * Surface desktop du panneau documents : en-tête local + corps et pied
   * partagés avec la modale mobile. Aperçu par défaut, aucune acquisition de
   * bail tant que l'éditeur n'est pas monté.
   */
  import { X } from "@lucide/svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentsPanelBody from "./DocumentsPanelBody.svelte";
  import DocumentsPanelFooter from "./DocumentsPanelFooter.svelte";

  const title = $derived(documentsAccess.config?.tagLabel || "Documents");
</script>

<div class="bg-base-100 flex h-full min-h-0 flex-col">
  <div
    class="border-line flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3"
  >
    <h2 class="text-base font-semibold">{title}</h2>
    <button
      type="button"
      class="btn btn-ghost btn-sm btn-circle"
      aria-label="Fermer les documents"
      onclick={() => void documentsAccess.requestClose()}
    >
      <X class="size-5 shrink-0" />
    </button>
  </div>

  <DocumentsPanelBody />

  <DocumentsPanelFooter />
</div>
