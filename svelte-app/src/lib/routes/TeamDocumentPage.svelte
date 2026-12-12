<script lang="ts">
  /**
   * Lecture d'un document d'équipe. Le chemin `/documents/:teamId/:docId` est
   * la source de vérité : aucun `begin()` ici, seulement l'observation du
   * verrou pour signaler un éditeur concurrent.
   */
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { documentsSeen } from "$lib/documents/seen.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { navigate, route } from "$lib/router";
  import { onDestroy, onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { Lock as LockIcon, Edit3, Download } from "@lucide/svelte";
  import DocumentPreview from "$lib/components/documents/DocumentPreview.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
  import { createEditLock } from "$lib/locks/edit-lock.svelte";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";

  let teamId = $derived(route.params.teamId);
  let docId = $derived(route.params.docId);

  const lock = createEditLock({
    resourceId: `doc_${untrack(() => String(docId))}`,
    userId: () => globalState.userId,
    userName: () => globalState.userName || "",
    enabled: () => true,
  });

  const storeDoc = $derived(
    docId ? teamdocsStore.getDocumentById(docId) : undefined,
  );
  const team = $derived(teamsStore.myTeams.find((t) => t.id === teamId));
  const canEdit = $derived(team !== undefined);
  // Ouvrir le document efface son point « non lu » sur toutes les surfaces.
  $effect(() => {
    if (storeDoc) documentsSeen.markSeen(storeDoc, globalState.userId || "");
  });

  const lockedByOther = $derived(lock.observation.state === "other");
  const holderName = $derived(lock.observation.holderName);
  let isLoading = $state(true);

  const editDisabledReason = $derived(
    !canEdit
      ? "Seuls les membres de l'équipe peuvent modifier ce document."
      : lockedByOther
        ? `Document en cours de modification par ${holderName || "un autre utilisateur"}.`
        : "",
  );

  onMount(async () => {
    if (!team) {
      toastService.error("Équipe introuvable");
      navigate("/");
      return;
    }
    if (!teamdocsStore.isInitialized) await teamdocsStore.initialize();
    try {
      if (!docId || !teamdocsStore.getDocumentById(docId)) {
        toastService.error("Document introuvable");
        navigate(`/documents/${teamId}`);
      }
    } catch (error) {
      reportReadError(error, { context: "TeamDocumentPage.load" });
    } finally {
      isLoading = false;
    }
  });

  onDestroy(() => {
    lock.destroy();
    statusBarStore.clearLockStatus();
  });

  function goBack(): void {
    navigate(`/documents/${teamId}`);
  }

  function goToEdit(): void {
    navigate(`/documents/${teamId}/${docId}/edit`);
  }

  function handleExport() {
    const md = storeDoc?.content || "";
    shareOrDownload(md, `${toSlug(storeDoc?.title || "document")}.md`);
  }

  const exportEntry: ExportEntry = {
    id: "document-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: handleExport,
  };

  $effect(() => {
    navBarStore.setConfig({
      title: storeDoc ? `Document: ${storeDoc.title}` : "Modifier le document",
      actions: navActions,
      dockActions,
    });
  });

  $effect(() => {
    statusBarStore.setLockStatus(
      lockedByOther
        ? {
            type: "locked-by-other",
            userName: holderName || "un autre utilisateur",
          }
        : null,
    );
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
  <button
    class="btn btn-primary btn-sm"
    onclick={goToEdit}
    disabled={!canEdit || lockedByOther}
    aria-label={editDisabledReason
      ? `Édition indisponible : ${editDisabledReason}`
      : "Éditer le document"}
    title={editDisabledReason || undefined}
  >
    <Edit3 class="h-4 w-4" />
    <span>Éditer</span>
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

<div transition:fade>
  <PageContent width="reading">
    <PageBack label="Retour aux documents" go={goBack} />

    {#if lockedByOther}
      <div class="alert alert-warning max-md:alert-vertical mb-4">
        <LockIcon class="h-5 w-5" />
        <div>
          <h4 class="font-bold">Document verrouillé</h4>
          <p class="text-sm">
            Ce document est actuellement édité par
            <span class="font-bold">{holderName || "un autre utilisateur"}</span
            >. Vous ne pouvez pas le modifier pour le moment.
          </p>
        </div>
      </div>
    {/if}

    {#if isLoading}
      <div class="flex justify-center py-20">
        <div class="loading loading-lg loading-spinner"></div>
      </div>
    {:else if storeDoc}
      <DocumentPreview
        title={storeDoc.title || ""}
        content={storeDoc.content || ""}
        contextLabel="Équipe"
        contextName={team?.name}
      >
        {#snippet meta()}
          <div class="flex flex-wrap gap-2">
            {#each storeDoc.tags || [] as tag, index (index)}
              <span class="badge badge-outline badge-secondary">#{tag}</span>
            {/each}
          </div>
        {/snippet}
      </DocumentPreview>
    {/if}
  </PageContent>
</div>
