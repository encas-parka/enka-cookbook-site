<script lang="ts">
  /**
   * Corps du panneau documents : liste des docs de la page puis aperçu,
   * éditeur ou création du document. Partagé par le panneau desktop et la
   * modale mobile ; ni URL, ni navbar, ni status bar.
   */
  import { FileText, ArrowRight } from "@lucide/svelte";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import { documentsSeen } from "$lib/documents/seen.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { formatDateRelativeShort } from "$lib/utils/date-helpers";
  import DocumentPreview from "./DocumentPreview.svelte";
  import DocumentPanelEditor from "./DocumentPanelEditor.svelte";
  import DocumentPanelCreator from "./DocumentPanelCreator.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  interface Props {
    /** La modale fournit déjà son padding ; le panneau garde le sien. */
    padded?: boolean;
  }

  let { padded = true }: Props = $props();

  const rootClass = $derived(
    padded
      ? "flex min-h-0 flex-1 flex-col gap-2 px-3 py-1"
      : "flex h-full min-h-0 flex-1 flex-col gap-2",
  );

  const config = $derived(documentsAccess.config);
  const docs = $derived(documentsAccess.docs);
  const selected = $derived(documentsAccess.selectedDoc);
  const editingDocId = $derived(documentsAccess.editingDocId);
  const creating = $derived(documentsAccess.creating);
  // Convention des cartes dashboard : le bridge Dexie porte le cache, le
  // spinner ne masque jamais des documents présents et l'état vide n'est
  // affirmé qu'après une passe tranchée.
  const isLoading = $derived(
    docs.length === 0 && teamdocsStore.syncFailed === null,
  );
  const eventName = $derived(
    config ? eventsStore.getEventById(config.eventId)?.name || "" : "",
  );
</script>

<div class={rootClass}>
  {#if creating && config}
    <!-- La création occupe tout le corps : la liste des documents n'a pas de
         rôle pendant la saisie (Annuler rend la surface à l'aperçu). -->
    <DocumentPanelCreator
      eventId={config.eventId}
      tag={config.tag}
      canEdit={config.canEdit}
      onCreated={(doc) => documentsAccess.finishCreate(doc)}
      onExit={() => documentsAccess.exitCreate()}
    />
  {:else if isLoading}
    <div class="flex justify-center" role="status">
      <span class="loading loading-spinner loading-md"></span>
    </div>
  {:else}
    <fieldset class="fieldset py-0">
      <legend
        class="fieldset-legend flex w-full items-center justify-between gap-2 pt-0"
      >
        <span>Documents de cette page</span>
        <a
          class="btn btn-link btn-primary btn-sm"
          data-action="panel-all"
          href={`/event/${config?.eventId}/documents`}
        >
          Voir tout
          <ArrowRight class="size-4 shrink-0" />
        </a>
      </legend>
      {#if docs.length === 0 && teamdocsStore.syncFailed === true}
        <RetryNotice
          message="Impossible de charger les documents."
          retrying={teamdocsStore.loading}
          onRetry={() => teamdocsStore.retry()}
        />
      {:else if docs.length === 0}
        <p class="text-base-content/60 text-sm" data-state="empty">
          Aucun document lié
        </p>
      {:else}
        <div class="flex flex-wrap gap-1">
          {#each docs as doc (doc.id)}
            <button
              type="button"
              class={[
                "btn btn-ghost btn-sm justify-start gap-2",
                { "btn-active": selected?.id === doc.id },
              ]}
              data-doc-id={doc.id}
              aria-pressed={selected?.id === doc.id}
              onclick={() => void documentsAccess.requestSelect(doc.id)}
            >
              <FileText class="text-primary size-4 shrink-0" />
              <span
                class="min-w-0 flex-1 truncate text-start text-sm font-medium"
              >
                {doc.title}
              </span>
              {#if documentsSeen.isUnread(doc, globalState.userId || "")}
                <span
                  class="bg-accent size-1.5 shrink-0 rounded-full"
                  aria-hidden="true"
                ></span>
                <span class="sr-only">Non lu</span>
              {/if}
              <span class="text-base-content/60 shrink-0 text-xs">
                {formatDateRelativeShort(doc.updated)}
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </fieldset>
    <div class="divider my-0"></div>
    {#if docs.length > 0}
      {#if editingDocId && selected?.id === editingDocId}
        {#key editingDocId}
          <DocumentPanelEditor
            docId={editingDocId}
            canEdit={config?.canEdit ?? false}
            onExit={() => documentsAccess.exitEdit()}
          />
        {/key}
      {:else if selected}
        <div class="flex min-h-0 flex-1 flex-col">
          <DocumentPreview
            title={selected.title || ""}
            content={selected.content || ""}
            contextLabel="Événement"
            contextName={eventName}
            compact={true}
          />
        </div>
      {/if}
    {/if}
  {/if}
</div>
