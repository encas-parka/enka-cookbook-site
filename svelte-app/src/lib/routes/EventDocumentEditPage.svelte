<script lang="ts">
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { documentsSeen } from "$lib/documents/seen.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { TEAMDOC_CONTENT_MAX_LENGTH } from "$lib/utils/teamdocs";
  import { navigate, navigateTo, route } from "$lib/router";
  import { onDestroy, onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import {
    Save,
    Lock as LockIcon,
    Download,
    XCircle,
    RotateCcw,
  } from "@lucide/svelte";
  import DocumentEditorForm from "$lib/components/documents/DocumentEditorForm.svelte";
  import DocumentModeSwitch from "$lib/components/documents/DocumentModeSwitch.svelte";
  import DocumentsPageShell from "$lib/components/documents/DocumentsPageShell.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import DocumentTagsFieldset from "$lib/components/documents/DocumentTagsFieldset.svelte";
  import {
    createDocumentEditSession,
    type SessionOutcome,
  } from "$lib/documents/document-edit-session.svelte";

  let eventId = $derived(route.params.id || "");
  let docId = $derived(route.params.docId || "");
  /** Parent canonique : la lecture, pas la liste des documents. */
  const readPath = $derived(`/event/${eventId}/document/${docId}`);

  // Gate d'autorisation (RSVP, ADR 0002) : créateur ou participant confirmé.
  const canEditEvent = $derived(
    eventsStore.canUserEditEvent(eventId, globalState.userId || ""),
  );

  const storeDoc = $derived(teamdocsStore.getDocumentById(docId));
  // Ouvrir le document efface son point « non lu » sur toutes les surfaces.
  $effect(() => {
    if (storeDoc) documentsSeen.markSeen(storeDoc, globalState.userId || "");
  });

  // Une session par montage : le wrapper {#key} gère le changement d'id.
  // La route /edit est l'intention explicite d'ouvrir le bail au montage.
  const session = createDocumentEditSession({
    docId: untrack(() => docId),
    canWrite: () => canEditEvent,
    autosave: true,
    waitForStore: true,
    onLoadError: (error) =>
      reportReadError(error, { context: "EventDocumentEditPage.load" }),
    onAutosaved: () => toastService.info("Sauvegarde automatique effectuée"),
    onAutosaveError: (error) =>
      console.error("[EventDocumentEditPage] Erreur autosave:", error),
    onDeferredSave: () => {
      void handleSave();
    },
  });

  let showCancelModal = $state(false);
  let beginIssued = $state(false);
  let editFailed = $state(false);

  const isLoading = $derived(session.loading);
  const isSaving = $derived(session.saving);
  const isDirty = $derived(session.dirty);
  const contentError = $derived(session.contentError);
  const isValid = $derived(session.valid);
  const canEdit = $derived(session.canEdit);
  const isLockedByOthers = $derived(session.lockedByOthers);
  const isLockedByMe = $derived(session.held);
  const isBlocked = $derived(
    !canEditEvent || isLockedByOthers || session.blockedByLease || editFailed,
  );

  // -- cycle de vie ---------------------------------------------------------

  onMount(async () => {
    const result = await session.load();
    if (!result.found && result.reason === "missing") {
      toastService.error("Document introuvable");
      navigate(`/event/${eventId}/documents`);
      return;
    }
    if (!canEditEvent || isLockedByOthers || session.blockedByLease) return;
    beginIssued = true;
    void startEditSession();
  });

  onDestroy(() => {
    session.destroy();
    statusBarStore.clearLockStatus();
  });

  async function startEditSession(): Promise<void> {
    editFailed = false;
    const result = await session.enterEdit();
    if (result.unmounted) return;
    if (!result.acquired) {
      // Pas de redirection silencieuse : on reste sur la route d'édition.
      editFailed = true;
      beginIssued = false;
      toastService.warning(
        result.holderName
          ? `Ce document est en cours de modification par ${result.holderName}`
          : "Impossible d'obtenir le verrou du document",
      );
      return;
    }
    session.scheduleAutosave();
  }

  function retryEdit(): void {
    if (beginIssued) return;
    beginIssued = true;
    void startEditSession();
  }

  function goToRead(): void {
    navigateTo(readPath);
  }

  // -- issues et navigation : la session ne connaît ni l'une ni l'autre -----

  function presentOutcome(outcome: SessionOutcome): void {
    if (outcome.invalid) {
      toastService.warning(
        "Le document n'est pas valide : aperçu sans enregistrement",
      );
    } else if (outcome.action === "saved") {
      toastService.success("Document enregistré");
    } else if (outcome.error) {
      reportActionError(outcome.error, {
        context: "EventDocumentEditPage.save",
      });
    }
  }

  async function handleSave(): Promise<boolean> {
    const outcome = await session.save();
    presentOutcome(outcome);
    if (outcome.action === "saved") goToRead();
    return outcome.action === "saved";
  }

  function requestCancelEdit() {
    if (isDirty) {
      showCancelModal = true;
      return;
    }
    void handleCancelEdit();
  }

  async function handleCancelEdit() {
    showCancelModal = false;
    await session.cancel();
    goToRead();
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  }

  function handleExport() {
    const md = session.content || "";
    shareOrDownload(
      md,
      `${toSlug(session.title || storeDoc?.title || "document")}.md`,
    );
  }

  const exportEntry: ExportEntry = {
    id: "document-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: handleExport,
  };

  // -- navbar / status bar --------------------------------------------------

  $effect(() => {
    navBarStore.setConfig({
      title: storeDoc?.title || "Document",
      actions: navActions,
      // Barre mobile : export en outline, l'accent reste au CTA d'enregistrement.
      dockActions,
    });
  });

  $effect(() => {
    if (isLockedByOthers) {
      statusBarStore.setLockStatus({
        type: "locked-by-other",
        userName: session.holderName || "un autre utilisateur",
      });
    } else if (isLockedByMe) {
      statusBarStore.setLockStatus({ type: "locked-by-me" });
    } else {
      statusBarStore.setLockStatus(null);
    }
  });

  $effect(() => {
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });
</script>

{#snippet pageActions(surface: "header" | "dock")}
  <ExportButton
    entry={exportEntry}
    variant="outline"
    iconOnly={surface === "header"}
    dockIcon={surface === "dock"}
    ariaLabel="Exporter le document"
  />
  <!-- Annuler : geste de sortie du mode édition sans écrire. Visible tant
       que le bail est tenu (édition, ou aperçu d'un brouillon sale). -->
  {#if isLockedByMe}
    <button
      class="btn btn-ghost btn-sm"
      onclick={requestCancelEdit}
      disabled={isSaving}
    >
      <XCircle size={18} class="mr-1" />
      <span>Annuler</span>
    </button>
  {/if}
  <!-- Save toujours rendu : l'état `dirty` le grise, il ne le masque pas —
       la barre du dock ne se recompose pas à chaque frappe. -->
  <button
    class="btn btn-primary btn-sm"
    onclick={handleSave}
    disabled={!canEdit || !isValid || isSaving || !isDirty}
  >
    {#if isSaving}
      <span class="loading loading-sm loading-spinner"></span>
    {:else}
      <Save class="h-4 w-4" />
    {/if}
    <span>Enregistrer</span>
  </button>
{/snippet}

{#snippet navActions()}
  <div class="flex items-center gap-2">
    {@render pageActions("header")}
  </div>
{/snippet}

{#snippet dockActions()}
  {@render pageActions("dock")}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="bg-base-200 min-h-lvh" role="region" tabindex="-1" transition:fade>
  <DocumentsPageShell
    docs={teamdocsStore.getEventDocuments(eventId)}
    currentDocId={docId}
    readPath={(id) => `/event/${eventId}/document/${id}`}
    listPath={`/event/${eventId}/documents`}
    createPath={canEditEvent ? `/event/${eventId}/document/create` : undefined}
    canCreate={canEditEvent}
  >
    {#if isBlocked}
      <div class="alert alert-warning max-md:alert-vertical mb-4">
        <LockIcon class="h-5 w-5" />
        <div>
          <h4 class="font-bold">
            {isLockedByOthers || session.blockedByLease
              ? "Document verrouillé"
              : editFailed
                ? "Édition impossible"
                : "Lecture seule"}
          </h4>
          <p class="text-sm">
            {#if !canEditEvent}
              Seuls le créateur et les participants confirmés peuvent modifier
              ce document.
            {:else if isLockedByOthers || session.blockedByLease}
              Ce document est actuellement édité par
              <span class="font-bold"
                >{session.holderName || "un autre utilisateur"}</span
              >. Vous ne pouvez pas le modifier pour le moment.
            {:else}
              Impossible d'obtenir le verrou du document. Vous pouvez retourner
              à la lecture ou réessayer.
            {/if}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button class="btn btn-sm" onclick={goToRead}
              >Retour à la lecture</button
            >
            {#if canEditEvent && !isLockedByOthers && !session.blockedByLease}
              <button
                class="btn btn-primary btn-sm"
                onclick={retryEdit}
                disabled={beginIssued}
              >
                <RotateCcw class="h-4 w-4" /> Réessayer
              </button>
            {/if}
          </div>
        </div>
      </div>
    {/if}

    {#if isLoading}
      <div class="flex justify-center py-20">
        <div class="loading loading-lg loading-spinner"></div>
      </div>
    {:else if storeDoc}
      <div class="space-y-4">
        <DocumentEditorForm
          bind:title={session.title}
          bind:content={session.content}
          {contentError}
          {canEdit}
          maxLength={TEAMDOC_CONTENT_MAX_LENGTH}
        >
          {#snippet between()}
            <DocumentTagsFieldset bind:tags={session.tags} />
          {/snippet}
          {#snippet toolbarActions()}
            <DocumentModeSwitch
              mode="edit"
              canEdit={canEdit && !isBlocked}
              disabledReason={isBlocked
                ? "Document verrouillé ou édition impossible"
                : ""}
              onRead={requestCancelEdit}
              onEdit={() => {}}
            />
          {/snippet}
        </DocumentEditorForm>
      </div>
    {/if}
  </DocumentsPageShell>
</div>

<UnsavedChangesGuard
  routeKey={`event/${eventId}/document/${docId}/edit`}
  shouldProtect={() => isDirty && isLockedByMe}
  onLeaveWithoutSave={() => {
    void session.end();
  }}
  message="Vous avez des modifications non sauvegardées. Voulez-vous quitter sans sauvegarder ?"
/>

<ConfirmModal
  isOpen={showCancelModal}
  title="Annuler les modifications"
  message="Vos modifications non enregistrées seront perdues. La dernière version sauvegardée du document sera rétablie."
  variant="warning"
  confirmLabel="Oui, annuler"
  cancelLabel="Continuer l'édition"
  onConfirm={handleCancelEdit}
  onCancel={() => (showCancelModal = false)}
/>

<style>
  :global(.dropdown-content) {
    z-index: 9999;
  }
</style>
