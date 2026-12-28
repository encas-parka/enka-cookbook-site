<script lang="ts">
  /**
   * Coquille des pages documents : `LeftPanel` sticky portant le menu des
   * documents de l'équipe / de l'événement, et colonne de contenu. Canon de
   * mise en page partagé par toutes les surfaces documents (lecture, création,
   * édition, liste) — `PageBack` est remplacé par ce menu.
   */
  import type { Snippet } from "svelte";
  import { FileText } from "@lucide/svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import DocumentsNavPanel from "./DocumentsNavPanel.svelte";
  import type { Teamdocs } from "$lib/types/pb";

  interface Props {
    docs: Teamdocs[];
    currentDocId?: string;
    readPath: (docId: string) => string;
    listPath: string;
    createPath?: string;
    canCreate?: boolean;
    width?: "reading" | "work" | "wide" | "full";
    class?: string;
    children: Snippet;
  }

  let {
    docs,
    currentDocId,
    readPath,
    listPath,
    createPath,
    canCreate = false,
    width = "reading",
    class: className = "",
    children,
  }: Props = $props();
</script>

<div class="flex">
  <div class="shrink-0 print:hidden">
    <LeftPanel sticky={true} icon={FileText} label="Documents">
      <DocumentsNavPanel
        {docs}
        {currentDocId}
        {readPath}
        {listPath}
        {createPath}
        {canCreate}
      />
    </LeftPanel>
  </div>

  <div class="min-w-0 flex-1">
    <PageContent {width} class={className}>
      {@render children()}
    </PageContent>
  </div>
</div>
