<script lang="ts">
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { allowWrite, isOnline } from "$lib/utils/write-guard.svelte";
  import { navigate, route, searchParams } from "$lib/router";
  import { onDestroy, onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { Save, Lock as LockIcon, Edit3, Eye, Download } from "@lucide/svelte";
  import MarkdownEditorAdvanced from "$lib/components/MarkdownEditorAdvanced.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import SvelteMarkdown from "@humanspeak/svelte-markdown";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
  import { online } from "svelte/reactivity/window";
  import { locksService, type Lock } from "$lib/services/pb-locks";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import {
    resolveRemoteDocUpdate,
    type DocDraftState,
  } from "$lib/utils/doc-remote-sync";

  let eventId = $derived(route.params.id || "");
  let docId = $derived(route.params.docId || "");

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let title = $state("");
  let content = $state("");
  let isLoading = $state(true);
  let isSaving = $state(false);
  let autosaveInterval: ReturnType<typeof setInterval> | null = null;
  let pendingManualSave = $state(false);
  let initialDocumentSnapshot = $state<string>("");

  // Lock state (locksService)
  let activeLock = $state<Lock | null>(null);
  let lockUnsub: (() => void) | null = null;
  let isAcquiringLock = $state(false);
  // docId non-réactif capturé au moment de l'acquisition du lock
  // pour garantir sa disponibilité lors du cleanup (onDestroy)
  let lockedResourceId: string | null = null;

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

  const isLockedByMe = $derived.by(() => {
    if (!activeLock) return false;
    return activeLock.userId === globalState.userId;
  });
  const isLockedByOthers = $derived.by(() => {
    if (!activeLock) return false;
    return activeLock.userId !== globalState.userId;
  });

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
      !isLockedByOthers &&
      !isLoading &&
      !isAcquiringLock &&
      !isSaving,
  );
  const isValid = $derived(title.trim().length > 0);

  // ============================================================================
  // LOCK LIFECYCLE (locksService)
  // ============================================================================

  async function acquireLock(): Promise<boolean> {
    if (!docId || !globalState.userId || isAcquiringLock) return false;

    isAcquiringLock = true;
    try {
      const resourceId = `doc_${docId}`;
      const lock = await locksService.acquireLock(
        resourceId,
        globalState.userId,
        globalState.userName || "",
      );
      // L'état du verrou est posé immédiatement (le realtime confirmera)
      activeLock = lock;

      if (lock.userId === globalState.userId) {
        lockedResourceId = resourceId;
        startAutosave();
        return true;
      }
      toastService.warning(
        `Ce document est en cours de modification par ${lock.userName || "un autre utilisateur"}`,
      );
      return false;
    } catch (error) {
      console.error("[EventDocumentEditPage] Erreur acquisition lock:", error);
      // L'échec peut masquer une prise concurrente (la règle update répond
      // 404 quand le verrou vient d'être repris par autrui) : relire l'état
      // réel du verrou avant quoi que ce soit — l'alerte de page suivra.
      try {
        activeLock = await locksService.getLock(`doc_${docId}`);
      } catch {
        toastService.error("Impossible de vérifier le verrou du document");
      }
      return false;
    } finally {
      isAcquiringLock = false;
    }
  }

  async function releaseLock(): Promise<void> {
    const resourceIdToRelease = lockedResourceId;
    if (!resourceIdToRelease || !globalState.userId) return;

    // 1. Cleanup local IMMÉDIAT (synchrone)
    stopAutosave();
    lockedResourceId = null;

    // 2. Release serveur (fire-and-forget)
    try {
      await locksService.releaseLock(resourceIdToRelease, globalState.userId);
    } catch (error) {
      console.error("[EventDocumentEditPage] Erreur libération lock:", error);
    }
    // activeLock sera mis à jour par le realtime
  }

  // ============================================================================
  // AUTOSAVE (toutes les 5 minutes, sans quitter le mode édition)
  // ============================================================================

  const AUTOSAVE_DELAY = 300000; // 5 minutes

  async function performAutosave() {
    // Sauvegarde de fond : hors ligne ou sans droit d'édition (RSVP), elle
    // est simplement sautée, sans toast répété — le save manuel portera le
    // message (ADR 0009 §5).
    if (!isOnline() || !canEditEvent) return;
    // 1. Heartbeat : rafraîchir le lock si on le détient (avant le early return)
    if (lockedResourceId && globalState.userId) {
      try {
        await locksService.acquireLock(
          lockedResourceId,
          globalState.userId,
          globalState.userName || "",
        );
      } catch (e) {
        console.error("[EventDocumentEditPage] Erreur heartbeat lock:", e);
      }
    }

    // 2. Sauvegarde si des modifications existent
    if (
      !isDirty ||
      isSaving ||
      !isLockedByMe ||
      !storeDoc ||
      !isValid ||
      !online.current
    )
      return;

    isSaving = true;
    try {
      await teamdocsStore.updateDocument(docId, {
        title: title.trim(),
        content,
        tags: [...selectedTags],
      });
      // Mettre à jour le snapshot → isDirty passe à false
      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags: [...selectedTags],
      });
      toastService.info("Sauvegarde automatique effectuée");
    } catch (error) {
      console.error("[EventDocumentEditPage] Erreur autosave:", error);
      // Pas de toast d'erreur pour l'autosave — l'utilisateur sera notifié au prochain save manuel
    } finally {
      isSaving = false;
      // Si l'utilisateur a demandé un save manuel pendant l'autosave, on le déclenche
      if (pendingManualSave) {
        pendingManualSave = false;
        handleSave();
      }
    }
  }

  function startAutosave() {
    stopAutosave();
    autosaveInterval = setInterval(() => {
      performAutosave();
    }, AUTOSAVE_DELAY);
  }

  function stopAutosave() {
    if (autosaveInterval) {
      clearInterval(autosaveInterval);
      autosaveInterval = null;
    }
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

      // Charger le lock en arrière-plan + souscription realtime
      try {
        const resourceId = `doc_${docId}`;
        activeLock = await locksService.getLock(resourceId);
        lockUnsub = await locksService.subscribeToLock(resourceId, (lock) => {
          console.log("[EventDocumentEditPage] 🔒 Verrou mis à jour:", {
            lockedBy: lock?.userName,
            userId: lock?.userId,
            expiresAt: lock?.expiresAt,
          });
          activeLock = lock;
        });
      } catch (error) {
        console.error("[EventDocumentEditPage] Erreur chargement lock:", error);
      }

      // Le lock est acquis réactivement via le $effect ci-dessous,
      // uniquement si le mode initial est "edit"
    } catch (error) {
      reportReadError(error, { context: "EventDocumentEditPage.load" });
    } finally {
      isLoading = false;
    }
  });

  onDestroy(() => {
    // Désabonner du realtime des locks
    if (lockUnsub) {
      lockUnsub();
      lockUnsub = null;
    }
    // Libérer le lock si détenu
    releaseLock();
    statusBarStore.clearLockStatus();
  });

  // Lock réactif au mode
  $effect(() => {
    if (isLoading || !storeDoc) return;

    // Sans droit d'édition (RSVP), ne jamais quitter le preview ni prendre
    // le verrou — la prise de verrou bloquerait les éditeurs légitimes.
    if (!canEditEvent && mode === "edit") {
      searchParams.set("mode", "preview");
      return;
    }

    // Forcer le mode preview quand le document est locké par un autre
    if (isLockedByOthers && mode === "edit") {
      searchParams.set("mode", "preview");
      return;
    }

    if (mode === "edit" && !isLockedByOthers && !isLockedByMe) {
      acquireLock();
    }

    if (mode === "preview" && isLockedByMe && !isDirty) {
      releaseLock();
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

  // Rafraîchir le lock quand l'onglet redevient visible (mobile/tab arrière-plan)
  $effect(() => {
    const handleVisibility = async () => {
      if (document.visibilityState !== "visible") return;
      if (!lockedResourceId || !globalState.userId) return;

      const lock = await locksService.acquireLock(
        lockedResourceId,
        globalState.userId,
        globalState.userName || "",
      );
      activeLock = lock;

      if (lock.userId !== globalState.userId) {
        toastService.warning(
          `Ce document est maintenant édité par ${lock.userName || "un autre utilisateur"}`,
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  });

  // ============================================================================
  // MODE TOGGLE
  // ============================================================================

  function handleModeChange(newMode: "edit" | "preview") {
    if (newMode === "edit" && !canEditEvent) return;
    if (newMode === "edit" && isLockedByOthers) return;
    searchParams.set("mode", newMode);
  }

  // ============================================================================
  // HANDLERS
  // ============================================================================

  async function handleSave() {
    if (!allowWrite()) return;
    if (!canEditEvent) return;
    if (!isValid || !storeDoc) return;
    // Si un autosave est en cours, on mémorise la demande pour l'exécuter après
    if (isSaving) {
      pendingManualSave = true;
      return;
    }
    isSaving = true;
    try {
      await teamdocsStore.updateDocument(docId, {
        title: title.trim(),
        content,
        tags: [...selectedTags],
      });
      // Mettre à jour le snapshot → isDirty passe à false
      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags: [...selectedTags],
      });

      // Basculer en mode preview
      // Le $effect réactif libérera le lock automatiquement
      // (condition : mode === "preview" && isLockedByMe && !isDirty)
      searchParams.set("mode", "preview");

      toastService.success("Document enregistré");
    } catch (error) {
      reportActionError(error, { context: "EventDocumentEditPage.save" });
    } finally {
      isSaving = false;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  }

  function handleExport() {
    const md = content || "";
    shareOrDownload(
      md,
      `${toSlug(title || storeDoc?.title || "document")}.md`,
      "Document exporté",
    );
  }

  // ============================================================================
  // NAVBAR
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: storeDoc?.title || "Document",
      actions: navActions,
    });
  });

  // ============================================================================
  // STATUS BAR (lock info)
  // ============================================================================

  $effect(() => {
    if (isLockedByOthers) {
      statusBarStore.setLockStatus({
        type: "locked-by-other",
        userName: activeLock?.userName || "un autre utilisateur",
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

{#snippet navActions()}
  <div class="flex items-center gap-2">
    <button
      class="btn btn-circle btn-primary btn-sm"
      onclick={handleExport}
      title="Exporter le document"
    >
      <Download size={18} />
    </button>
    {#if isDirty}
      <button
        class="btn btn-primary btn-sm"
        onclick={handleSave}
        disabled={!canEdit || !isValid || isSaving}
      >
        {#if isSaving}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <Save class="h-4 w-4" />
        {/if}
        <span class="hidden sm:inline">Enregistrer</span>
      </button>
    {/if}
  </div>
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
              >{activeLock?.userName || "un autre utilisateur"}</span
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
                {#each PREDEFINED_TAGS as tag}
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
  onLeaveWithoutSave={async () => {
    // Libérer le lock si on le détient
    if (isLockedByMe) {
      await releaseLock();
    }
  }}
  message="Vous avez des modifications non sauvegardées. Voulez-vous quitter sans sauvegarder ?"
/>

<!-- Bouton flottant Enregistrer (mobile uniquement) -->
{#if isDirty && !isSaving}
  <button
    class="btn btn-primary btn-sm sticky bottom-2 shadow-lg {!globalState.isMobile &&
      'hidden'}"
    onclick={handleSave}
    disabled={!canEdit || !isValid || isSaving}
  >
    <Save class="mr-1 size-4" />
    Enregistrer
  </button>
{/if}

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
