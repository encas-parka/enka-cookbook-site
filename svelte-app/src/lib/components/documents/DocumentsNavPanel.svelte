<script lang="ts">
  /**
   * Menu latéral des documents d'une équipe ou d'un événement, monté dans le
   * `LeftPanel` des pages documents (lecture, création, édition, liste).
   * Aucun état de sélection propre : le document courant vient de la route,
   * les signaux « non lu » viennent du store partagé `documentsSeen`.
   */
  import { FileText, Plus } from "@lucide/svelte";
  import { navigateTo } from "$lib/router";
  import { documentsSeen } from "$lib/documents/seen.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { formatDateRelativeShort } from "$lib/utils/date-helpers";
  import type { Teamdocs } from "$lib/types/pb";

  interface Props {
    docs: Teamdocs[];
    currentDocId?: string;
    readPath: (docId: string) => string;
    listPath: string;
    createPath?: string;
    canCreate?: boolean;
  }

  let {
    docs,
    currentDocId,
    readPath,
    listPath,
    createPath,
    canCreate = false,
  }: Props = $props();

  const sortedDocs = $derived(
    [...docs].sort(
      (a, b) =>
        new Date(b.updated || 0).getTime() - new Date(a.updated || 0).getTime(),
    ),
  );

  function go(event: MouseEvent, path: string): void {
    event.preventDefault();
    void navigateTo(path);
  }
</script>

<div class="space-y-2">
  <div class="flex items-center justify-between gap-2">
    <h2 class="text-sm font-semibold">Documents</h2>
    {#if canCreate && createPath}
      <a
        class="btn btn-primary btn-sm"
        href={createPath}
        onclick={(event) => go(event, createPath!)}
      >
        <Plus class="size-4 shrink-0" aria-hidden="true" />
        <span>Nouveau</span>
      </a>
    {/if}
  </div>

  {#if sortedDocs.length === 0}
    <p class="text-base-content/60 text-xs">Aucun document</p>
  {:else}
    <nav aria-label="Documents" class="flex flex-col gap-1">
      {#each sortedDocs as doc (doc.id)}
        {const path = $derived(readPath(doc.id))}
        {const active = $derived(doc.id === currentDocId)}
        {const unread = $derived(
          !active && documentsSeen.isUnread(doc, globalState.userId || ""),
        )}
        <a
          href={path}
          data-doc-id={doc.id}
          class={[
            "btn btn-ghost btn-sm h-auto min-h-9 justify-start gap-2 py-1",
            { "btn-active": active },
          ]}
          aria-current={active ? "page" : undefined}
          onclick={(event) => {
            if (active) event.preventDefault();
            else go(event, path);
          }}
        >
          <FileText class="text-primary size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-start text-xs font-medium">
            {doc.title}
          </span>
          {#if unread}
            <span
              class="bg-accent size-1.5 shrink-0 rounded-full"
              aria-hidden="true"
            ></span>
            <span class="sr-only">Non lu</span>
          {/if}
          <span class="text-base-content/60 shrink-0 text-[0.65rem]">
            {formatDateRelativeShort(doc.updated)}
          </span>
        </a>
      {/each}
    </nav>
  {/if}

  <a
    class="btn btn-link btn-sm"
    href={listPath}
    onclick={(event) => go(event, listPath)}
  >
    Voir tout
  </a>
</div>
