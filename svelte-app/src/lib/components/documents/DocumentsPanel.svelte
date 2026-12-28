<script lang="ts">
  /**
   * Surface desktop du panneau documents : en-tête local + corps et pied
   * partagés avec la modale mobile. Aperçu par défaut, aucune acquisition de
   * bail tant que l'éditeur n'est pas monté.
   */
  import { ArrowUpRight, X } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { navigate } from "$lib/router";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentsPanelBody from "./DocumentsPanelBody.svelte";
  import DocumentsPanelFooter from "./DocumentsPanelFooter.svelte";

  const title = $derived(documentsAccess.title);
  const selected = $derived(documentsAccess.selectedDoc);
  const config = $derived(documentsAccess.config);
  const creating = $derived(documentsAccess.creating);

  // Lien vers la page du document : en édition, la garde de sortie du panneau
  // décide (brouillon sale → confirmation) avant de quitter la page.
  async function openDocumentPage(event: MouseEvent): Promise<void> {
    event.preventDefault();
    if (!selected || !config) return;
    const proceed = await documentsAccess.requestExit();
    if (!proceed) return;
    navigate(`/event/${config.eventId}/document/${selected.id}`);
  }
</script>

<div class="bg-base-100 flex h-full min-h-0 flex-col">
  <div class="border-line flex shrink-0 items-center gap-2 border-b px-2 py-2">
    <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>

    {#if selected && config && !creating}
      <a
        class="btn btn-ghost btn-sm btn-circle"
        href={`/event/${config.eventId}/document/${selected.id}`}
        aria-label="Ouvrir la page du document"
        data-action="panel-open-page"
        {@attach tooltip({
          text: "Ouvrir la page du document",
          placement: "bottom",
        })}
        onclick={openDocumentPage}
      >
        <ArrowUpRight class="size-5 shrink-0" aria-hidden="true" />
      </a>
    {/if}
    <button
      type="button"
      class="btn btn-ghost btn-sm btn-circle"
      aria-label="Replier le panneau des documents"
      onclick={() => void documentsAccess.requestClose()}
    >
      <X class="size-5 shrink-0" />
    </button>
  </div>

  <DocumentsPanelBody />

  <DocumentsPanelFooter />
</div>
