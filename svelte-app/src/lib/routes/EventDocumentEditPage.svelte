<script lang="ts">
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import {
    TEAMDOC_CONTENT_MAX_LENGTH,
    teamdocContentError,
  } from "$lib/utils/teamdocs";
  import { allowWrite, isOnline } from "$lib/utils/write-guard.svelte";
  import { navigate, route, searchParams } from "$lib/router";
  import { onDestroy, onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import {
    Save,
    Lock as LockIcon,
    Edit3,
    Eye,
    Download,
    XCircle,
  } from "@lucide/svelte";
  import MarkdownEditorAdvanced from "$lib/components/MarkdownEditorAdvanced.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import SvelteMarkdown from "@humanspeak/svelte-markdown";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
  import { online } from "svelte/reactivity/window";
  import { createEditLock } from "$lib/locks/edit-lock.svelte";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import {
    resolveRemoteDocUpdate,
    type DocDraftState,
  } from "$lib/utils/doc-remote-sync";

  let eventId = $derived(route.params.id || "");
  let docId = $derived(route.params.docId || "");

  // Ressource fixe pour ce montage (le wrapper {#key} gère le changement
  // d'id) ; l'observation SSE et le heartbeat reviennent au bail.
  const lock = createEditLock({
    resourceId: `doc_${untrack(() => docId)}`,
    userId: () => globalState.userId,
    userName: () => globalState.userName || "",
    enabled: () => true,
  });

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let title = $state("");
  let content = $state("");
  let isLoading = $state(true);
  let isSaving = $state(false);
  let showCancelModal = $state(false);
  // Timeout réarmé après chaque passe : une seule sauvegarde en vol, jamais
  // d'intervalle orphelin à la fin de session.
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingManualSave = $state(false);
  let initialDocumentSnapshot = $state<string>("");
  let unmounted = false;
  let pendingBegin: Promise<boolean> | null = null;
  let unmountClosed = false;
  let beginIssued = false;

  // Mode édition ou preview
  const mode = $derived(
    (searchParams.get("mode") as "edit" | "preview" | null) || "preview",
  );

  // Tags prédéfinis pour lier aux pages d'événement
  const PREDEFINED_TAGS = ["produit", "recette", "tache", "materiel"] as const;
  const TAG_LABELS: Record<string, string> = {
    produit: "Produits",
    recette: "Recettes",
    tache: "Tâches",
    materiel: "Matériel",
  };

  // Tags sélectionnés
  let selectedTags = $state<string[]>([]);

  // ============================================================================
  // LECTURE RÉACTIVE DU STORE
  // ============================================================================

  const storeDoc = $derived(teamdocsStore.getDocumentById(docId));
  const currentEvent = $derived(eventsStore.getEventById(eventId));

  // ============================================================================
  // PROPAGATION REALTIME DU CONTENU (cf. scripts_dev/probe-t05-teamdocs-sse.ts)
  // ============================================================================

  // Les updates distants (saves des autres users) arrivent en Dexie via la
  // subscription collection-wide du store — storeDoc est réactif. On
  // répercute le contenu sur les inputs locaux tant que l'utilisateur n'a
  // rien modifié (resolveRemoteDocUpdate : skip si dirty — anti-écrasement
  // minimal ; le lock reste le garde-fou de l'édition concurrente). Sans
  // cette propagation, un save distant suivi d'une entrée en édition
  // réouvrirait le formulaire sur les données du mount — stale, donc
  // écrasement possible à la sauvegarde.
  $effect(() => {
    if (isLoading || !storeDoc || !initialDocumentSnapshot) return;

    const incoming: DocDraftState = {
      title: storeDoc.title || "",
      content: storeDoc.content || "",
      tags: storeDoc.tags || [],
    };
    const local: DocDraftState = { title, content, tags: selectedTags };
    const snapshot = JSON.parse(initialDocumentSnapshot) as DocDraftState;

    const decision = resolveRemoteDocUpdate(local, snapshot, incoming);
    if (decision.action === "apply") {
      title = decision.draft.title;
      content = decision.draft.content;
      selectedTags = [...decision.draft.tags];
      initialDocumentSnapshot = JSON.stringify(decision.draft);
    }
  });

  // ============================================================================
  // DERIVED STATES
  // ============================================================================

  const isDirty = $derived.by(() => {
    const currentSnapshot = JSON.stringify({
      title,
      content,
      tags: selectedTags,
    });
    return currentSnapshot !== initialDocumentSnapshot;
  });

  const isLockedByOthers = $derived(lock.observation.state === "other");
  const isLockedByMe = $derived(lock.lease.held);

  // Le contenu est la chaîne que le serveur stocke : une limite dépassée
  // ferme la sauvegarde manuelle et l'autosave (performAutosave lit isValid),
  // sans jamais tronquer ce que l'utilisateur a saisi.
  const contentError = $derived(teamdocContentError(content));

  // Gate d'autorisation (RSVP, ADR 0002) : créateur ou participant confirmé.
  // Pure autorisation — la connectivité reste dans canEdit et allowWrite, le
  // verrou ne porte que la concurrence. Sans elle, un invité par URL directe
  // écrirait (les règles teamdocs serveur sont volontairement larges).
  const canEditEvent = $derived(
    eventsStore.canUserEditEvent(eventId, globalState.userId || ""),
  );
  const canEdit = $derived(
    online.current &&
      canEditEvent &&
      lock.lease.held &&
      !isLoading &&
      !isSaving,
  );
  const isValid = $derived(title.trim().length > 0 && contentError === null);

  // ============================================================================
  // SESSION D'ÉDITION ET AUTOSAVE
  // ============================================================================

  const AUTOSAVE_DELAY = 300_000; // 5 minutes

  function stopAutosave(): void {
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  }

  function scheduleAutosave(): void {
    stopAutosave();
    if (unmounted || !lock.lease.held) return;
    // Timeout réarmé plutôt qu'intervalle : pas de seconde sauvegarde si la
    // première est encore en vol, et plus de timer après la fin du bail.
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      void performAutosave();
    }, AUTOSAVE_DELAY);
  }

  async function performAutosave(): Promise<void> {
    const token = lock.token();
    if (!token) return;
    // Sauvegarde de fond : hors ligne ou sans droit RSVP (ADR 0002), on saute
    // sans toast répété — le save manuel portera le message (ADR 0009 — hors ligne en lecture seule).
    if (!isOnline() || !canEditEvent) return;
    if (!isDirty || isSaving || !storeDoc || !isValid || !online.current)
      return;
    if (!lock.holds(token)) return;

    isSaving = true;
    try {
      await teamdocsStore.updateDocument(docId, {
        title: title.trim(),
        content,
        tags: [...selectedTags],
      });
      // Bail perdu pendant l'écriture : ni snapshot, ni toast, ni relance.
      if (!lock.holds(token)) return;
      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags: [...selectedTags],
      });
      toastService.info("Sauvegarde automatique effectuée");
      // La session se poursuit : aucun end() ici, le heartbeat est au bail.
    } catch (error) {
      console.error("[EventDocumentEditPage] Erreur autosave:", error);
    } finally {
      isSaving = false;
      if (pendingManualSave) {
        pendingManualSave = false;
        if (lock.lease.held) void handleSave();
      }
      scheduleAutosave();
    }
  }

  function closeAfterUnmount(): void {
    if (unmountClosed) return;
    unmountClosed = true;
    // End puis destroy : l'acquisition périmée rend elle-même le verrou, sans
    // second release enfilé par destroy().
    void lock.end();
    lock.destroy();
  }

  async function beginEditSession(): Promise<void> {
    const begun = lock.begin();
    pendingBegin = begun;
    let acquired: boolean;
    try {
      acquired = await begun;
    } finally {
      if (pendingBegin === begun) pendingBegin = null;
    }
    if (unmounted) {
      closeAfterUnmount();
      return;
    }
    if (!acquired) {
      if (searchParams.get("mode") !== "edit") return;
      searchParams.set("mode", "preview");
      toastService.warning(
        lock.observation.holderName
          ? `Ce document est en cours de modification par ${lock.observation.holderName}`
          : "Impossible d'obtenir le verrou du document",
      );
      return;
    }
    if (searchParams.get("mode") === "edit") scheduleAutosave();
  }

  // ============================================================================
  // LIFECYCLE
  // ============================================================================

  /**
   * La vue liveQuery peut accuser un tour sur l'écriture Dexie qui vient de
   * terminer le full. Lire le store une seule fois juste après `initialize()`
   * ferait naviguer hors de la page sur un document pourtant chargé.
   */
  async function resolveStoreDoc() {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const doc = teamdocsStore.getDocumentById(docId);
      if (doc) return doc;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return undefined;
  }

  onMount(async () => {
    if (!teamdocsStore.isInitialized) {
      await teamdocsStore.initialize();
    }

    isLoading = true;
    try {
      const doc =
        teamdocsStore.getDocumentById(docId) ??
        (teamdocsStore.syncFailed === true
          ? undefined
          : await resolveStoreDoc());
      if (!doc) {
        toastService.error("Document introuvable");
        navigate(`/event/${eventId}/documents`);
        return;
      }

      title = doc.title || "";
      content = doc.content || "";
      selectedTags = doc.tags || [];
      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags: selectedTags,
      });

      // L'observation du verrou est possédée par le bail ; l'effet de mode
      // ci-dessous décide seulement de l'ouverture de la session.
    } catch (error) {
      reportReadError(error, { context: "EventDocumentEditPage.load" });
    } finally {
      isLoading = false;
    }
  });

  onDestroy(() => {
    unmounted = true;
    stopAutosave();
    if (pendingBegin) {
      void pendingBegin.then(closeAfterUnmount, closeAfterUnmount);
    } else {
      lock.destroy();
    }
    statusBarStore.clearLockStatus();
  });

  $effect(() => {
    if (!lock.lease.held) stopAutosave();
  });

  // Le mode décide de la session, jamais l'état du bail : un échec ne relance
  // rien automatiquement, seul un retour explicite en édition le fait.
  $effect(() => {
    if (isLoading || !storeDoc) return;

    // Sans droit d'édition (RSVP), ne jamais quitter le preview ni prendre
    // le verrou — la prise de verrou bloquerait les éditeurs légitimes.
    if (!canEditEvent && mode === "edit") {
      searchParams.set("mode", "preview");
      beginIssued = false;
      return;
    }

    if (mode === "preview") {
      beginIssued = false;
      if (!isDirty) void lock.end();
      return;
    }

    if (isLockedByOthers || lock.lease.state === "other") {
      searchParams.set("mode", "preview");
      beginIssued = false;
      return;
    }

    if (!beginIssued) {
      beginIssued = true;
      void beginEditSession();
    }
  });

  $effect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty && isLockedByMe) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  });

  // Le bail possède son heartbeat ; la visibilité ne fait que le relancer.
  $effect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void lock.refresh();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  });

  // ============================================================================
  // MODE TOGGLE
  // ============================================================================

  async function handleModeChange(newMode: "edit" | "preview") {
    if (newMode === "edit" && !canEditEvent) return;
    if (newMode === "edit" && isLockedByOthers) return;
    if (newMode !== "preview") {
      searchParams.set("mode", newMode);
      return;
    }
    // Passage en aperçu : le brouillon sale est commité avant de rendre le bail.
    // Un autosave en vol diffère la demande (`pendingManualSave`) ; l'aperçu
    // garde alors le brouillon et le verrou jusqu'à la fin de l'écriture. En cas
    // d'échec, l'aperçu s'ouvre quand même avec le brouillon et le verrou.
    if (!isDirty || !lock.lease.held) {
      searchParams.set("mode", "preview");
      return;
    }
    if (!isValid) {
      toastService.warning(
        "Le document n'est pas valide : aperçu sans enregistrement",
      );
      searchParams.set("mode", "preview");
      return;
    }
    const saved = await handleSave();
    if (!saved) searchParams.set("mode", "preview");
  }

  // ============================================================================
  // HANDLERS
  // ============================================================================

  async function handleSave(): Promise<boolean> {
    // Revalide un bail potentiellement expiré (onglet en veille) avant de
    // capturer le jeton : un refresh qui découvre autrui ferme la session.
    await lock.refresh();
    const token = lock.token();
    if (!token || !allowWrite()) return false;
    if (!canEditEvent) return false;
    if (!lock.holds(token)) return false;
    if (!isValid || !storeDoc) return false;
    // Si un autosave est en cours, on mémorise la demande pour l'exécuter après
    if (isSaving) {
      pendingManualSave = true;
      return false;
    }
    isSaving = true;
    try {
      await teamdocsStore.updateDocument(docId, {
        title: title.trim(),
        content,
        tags: [...selectedTags],
      });
      if (!lock.holds(token)) return false;

      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags: [...selectedTags],
      });

      void lock.end();
      searchParams.set("mode", "preview");

      toastService.success("Document enregistré");
      return true;
    } catch (error) {
      reportActionError(error, { context: "EventDocumentEditPage.save" });
      return false;
    } finally {
      isSaving = false;
    }
  }

  /**
   * Demande d'annulation : confirmation seulement si un brouillon est en jeu.
   */
  function requestCancelEdit() {
    if (isDirty) {
      showCancelModal = true;
      return;
    }
    void handleCancelEdit();
  }

  /**
   * Ferme le mode édition sans écrire : les inputs reviennent à la version
   * persistée, le snapshot suit (page de nouveau propre), le timer d'autosave
   * s'arrête, puis le bail est rendu et la route repasse en aperçu.
   */
  async function handleCancelEdit() {
    showCancelModal = false;
    if (storeDoc) {
      const nextTitle = storeDoc.title || "";
      const nextContent = storeDoc.content || "";
      const nextTags = storeDoc.tags || [];
      title = nextTitle;
      content = nextContent;
      selectedTags = nextTags;
      initialDocumentSnapshot = JSON.stringify({
        title: nextTitle,
        content: nextContent,
        tags: nextTags,
      });
    }
    stopAutosave();
    await lock.end();
    searchParams.set("mode", "preview");
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  }

  function handleExport() {
    const md = content || "";
    shareOrDownload(md, `${toSlug(title || storeDoc?.title || "document")}.md`);
  }

  const exportEntry: ExportEntry = {
    id: "document-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: handleExport,
  };

  function goBack(): void {
    navigate(`/event/${eventId}/documents`);
  }

  // ============================================================================
  // NAVBAR
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: storeDoc?.title || "Document",
      actions: navActions,
      // Barre mobile : export en outline, l'accent reste au CTA d'enregistrement.
      dockActions,
    });
  });

  // ============================================================================
  // STATUS BAR (lock info)
  // ============================================================================

  $effect(() => {
    if (isLockedByOthers) {
      statusBarStore.setLockStatus({
        type: "locked-by-other",
        userName: lock.observation.holderName || "un autre utilisateur",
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
<div
  class="bg-base-200 min-h-lvh"
  onkeydown={handleKeydown}
  role="region"
  tabindex="-1"
  transition:fade
>
  <PageContent width="reading">
    <PageBack label="Retour aux documents" go={goBack} disabled={isSaving} />

    {#if !isLoading && storeDoc}
      <div class="mb-4">
        {#if canEditEvent}
          <div class="rounded-box px-4 py-1">
            <div class="tabs tabs-border justify-center">
              <button
                class="tab gap-2 font-semibold"
                class:tab-active={mode === "edit"}
                onclick={() => handleModeChange("edit")}
                disabled={isLockedByOthers}
              >
                <Edit3 class="h-4 w-4" />
                Édition
              </button>
              <button
                class="tab gap-2 font-semibold"
                class:tab-active={mode === "preview"}
                onclick={() => handleModeChange("preview")}
              >
                <Eye class="h-4 w-4" />
                Aperçu
              </button>
            </div>
          </div>
        {:else}
          <p class="text-base-content/60 text-center text-sm">
            Lecture seule — seuls le créateur et les participants confirmés
            peuvent modifier ce document.
          </p>
        {/if}
      </div>
    {/if}

    {#if isLockedByOthers}
      <div class="alert alert-warning max-md:alert-vertical mb-4">
        <LockIcon class="h-5 w-5" />
        <div>
          <h4 class="font-bold">Document verrouillé</h4>
          <p class="text-sm">
            Ce document est actuellement édité par
            <span class="font-bold"
              >{lock.observation.holderName || "un autre utilisateur"}</span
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
      <div class="space-y-4">
        {#if mode === "edit"}
          <fieldset class="fieldset flex">
            <label class="input input-lg w-full">
              <span class="label">Nom</span>
              <input
                type="text"
                bind:value={title}
                placeholder="Titre du document"
                disabled={!canEdit}
                maxlength="50"
                required
              />
            </label>
          </fieldset>

          <!-- Sélecteur de tags -->
          {#if mode === "edit"}
            <fieldset class="fieldset">
              <legend class="fieldset-legend">Lier aux pages</legend>
              <div class="flex flex-wrap gap-2">
                {#each PREDEFINED_TAGS as tag (tag)}
                  <button
                    type="button"
                    class="btn btn-sm {selectedTags.includes(tag)
                      ? 'btn-primary'
                      : 'btn-outline'}"
                    onclick={() => {
                      if (selectedTags.includes(tag)) {
                        selectedTags = selectedTags.filter((t) => t !== tag);
                      } else {
                        selectedTags = [...selectedTags, tag];
                      }
                    }}
                  >
                    {TAG_LABELS[tag]}
                  </button>
                {/each}
              </div>
              <p class="text-base-content/60 text-xs">
                Sélectionnez les pages où ce document apparaîtra
              </p>
            </fieldset>
          {/if}

          <fieldset class="fieldset">
            <MarkdownEditorAdvanced
              bind:value={content}
              placeholder="Commencez à rédiger votre document..."
              maxLength={TEAMDOC_CONTENT_MAX_LENGTH}
              error={contentError ?? undefined}
            />
          </fieldset>
        {:else}
          <!-- Mode preview -->
          <div class="mb-6 flex items-center justify-between">
            <div class="flex-1">
              <div
                class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
              >
                <h1 class="text-2xl font-bold">{title}</h1>
                <p class="text-sm opacity-70">
                  Événement : <span class="font-medium"
                    >{currentEvent?.name || ""}</span
                  >
                </p>
              </div>
            </div>
          </div>
          <div class="prose bg-base-100 max-w-none rounded-lg p-6 shadow-lg">
            {#if content}
              <SvelteMarkdown source={content} />
            {:else}
              <p class="text-sm opacity-70">Aucun contenu</p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </PageContent>
</div>

<UnsavedChangesGuard
  routeKey={`event-document-edit/${eventId}/${docId}`}
  shouldProtect={() => isDirty && isLockedByMe}
  onLeaveWithoutSave={() => {
    void lock.end();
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

  :global(.prose h1) {
    font-size: 1.875rem;
    font-weight: bold;
    margin-top: 2rem;
    margin-bottom: 1rem;
  }
  :global(.prose h2) {
    font-size: 1.5rem;
    font-weight: bold;
    margin-top: 1.5rem;
    margin-bottom: 0.75rem;
  }
  :global(.prose h3) {
    font-size: 1.25rem;
    font-weight: bold;
    margin-top: 1rem;
    margin-bottom: 0.5rem;
  }
  :global(.prose p) {
    margin-bottom: 1.1rem;
  }
  :global(.prose ul) {
    list-style-type: disc;
    list-style-position: inside;
    margin-bottom: 1rem;
  }
  :global(.prose ol) {
    list-style-type: decimal;
    list-style-position: inside;
    margin-bottom: 1rem;
  }
  :global(.prose mark) {
    background-color: #fef08a;
    padding: 0.25rem;
    border-radius: 0.25rem;
  }
  :global(.prose hr) {
    margin-top: 1.5rem;
    margin-bottom: 1.5rem;
    border-top: 2px solid;
  }
  :global(.prose del) {
    text-decoration: line-through;
  }
</style>
