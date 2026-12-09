<script lang="ts">
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import {
    TEAMDOC_CONTENT_MAX_LENGTH,
    teamdocContentError,
  } from "$lib/utils/teamdocs";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { navigate } from "$lib/router";
  import { onDestroy, onMount, untrack } from "svelte";
  import {
    Save,
    Lock as LockIcon,
    Eye,
    Edit3,
    Loader2,
    PlusIcon,
    Download,
    XCircle,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import MarkdownEditorAdvanced from "$lib/components/MarkdownEditorAdvanced.svelte";
  import BtnGroupCheck from "$lib/components/ui/BtnGroupCheck.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import SvelteMarkdown from "@humanspeak/svelte-markdown";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
  import { online } from "svelte/reactivity/window";
  import { createEditLock } from "$lib/locks/edit-lock.svelte";
  import {
    resolveRemoteDocUpdate,
    type DocDraftState,
  } from "$lib/utils/doc-remote-sync";

  // ============================================================================
  // ROUTE PARAMETERS
  // ============================================================================

  import { route, searchParams } from "$lib/router";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";

  let teamId = $derived(route.params.teamId);
  let docId = $derived(route.params.docId);

  // Ressource fixe pour ce montage : le wrapper {#key} remonte la page au
  // changement d'id. L'observation vit au bail, pas dans un effet de page.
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
  let tags = $state<string[]>([]);
  let newTag = $state("");

  let isLoading = $state(true);
  let isSaving = $state(false);
  let showCancelModal = $state(false);
  let initialDocumentSnapshot = $state<string>("");
  let unmounted = false;
  let pendingBegin: Promise<boolean> | null = null;
  let unmountClosed = false;
  // Verrou d'ouverture de session : l'état du bail ne déclenche jamais une
  // acquisition (pas de retry après échec) ; seul un retour en édition le fait.
  let beginIssued = false;

  // ============================================================================
  // LECTURE RÉACTIVE DU STORE (pour le lock)
  // ============================================================================

  /**
   * Document lu depuis le store — réactif aux mises à jour realtime
   * Permet de détecter les changements de lock par d'autres utilisateurs
   */
  const storeDoc = $derived(
    docId ? teamdocsStore.getDocumentById(docId) : undefined,
  );

  // Mode édition ou preview - lu depuis les query params
  const mode = $derived(
    (searchParams.get("mode") as "edit" | "preview" | null) || "preview",
  );

  // Équipe
  let team = $derived(teamsStore.myTeams.find((t) => t.id === teamId));

  // Tags disponibles depuis le store + tags ajoutés par l'utilisateur
  let availableTags = $derived.by(() => {
    const teamTags = teamId ? teamdocsStore.getTeamTags(teamId) : [];
    const allTags = new Set([...teamTags, ...tags]);

    return Array.from(allTags).map((tag) => ({
      id: tag,
      label: tag,
      selected: tags.includes(tag),
    }));
  });

  // Calcul de isDirty par comparaison avec le snapshot initial
  const isDirty = $derived.by(() => {
    const currentSnapshot = JSON.stringify({ title, content, tags });
    return currentSnapshot !== initialDocumentSnapshot;
  });

  // ============================================================================
  // PROPAGATION REALTIME DU CONTENU (cf. scripts_dev/probe-t05-teamdocs-sse.ts)
  // ============================================================================

  // Les updates distants (saves des autres users) arrivent en Dexie via la
  // subscription collection-wide déjà en place du store — storeDoc est réactif.
  // On répercute le contenu sur les inputs locaux tant que l'utilisateur n'a
  // rien modifié (resolveRemoteDocUpdate : skip si dirty — anti-écrasement
  // minimal ; le lock reste le garde-fou de l'édition concurrente). Le snapshot
  // suit la propagation pour que isDirty reste faux après application.
  $effect(() => {
    if (isLoading || !storeDoc || !initialDocumentSnapshot) return;

    const incoming: DocDraftState = {
      title: storeDoc.title || "",
      content: storeDoc.content || "",
      tags: storeDoc.tags || [],
    };
    const local: DocDraftState = { title, content, tags };
    const snapshot = JSON.parse(initialDocumentSnapshot) as DocDraftState;

    const decision = resolveRemoteDocUpdate(local, snapshot, incoming);
    if (decision.action === "apply") {
      title = decision.draft.title;
      content = decision.draft.content;
      tags = [...decision.draft.tags];
      initialDocumentSnapshot = JSON.stringify(decision.draft);
    }
  });

  // ============================================================================
  // DERIVED STATES
  // ============================================================================

  const isLockedByOthers = $derived(lock.observation.state === "other");
  const isLockedByMe = $derived(lock.lease.held);
  const canEdit = $derived(
    online.current &&
      team !== undefined &&
      lock.lease.held &&
      !isLoading &&
      !isSaving,
  );

  // Validation
  const contentError = $derived(teamdocContentError(content));
  const isValid = $derived(
    title.trim().length > 0 && team !== undefined && contentError === null,
  );

  // ============================================================================
  // SESSION D'ÉDITION (bail)
  // ============================================================================

  function closeAfterUnmount(): void {
    if (unmountClosed) return;
    unmountClosed = true;
    // End puis destroy : l'acquisition périmée rend elle-même le verrou, sans
    // que destroy() n'enfile un second release.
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
    // Une acquisition résolue après le démontage est rendue par le bail ; la
    // page ne touche plus ni URL ni toast.
    if (acquired || searchParams.get("mode") !== "edit") return;

    searchParams.set("mode", "preview");
    toastService.warning(
      lock.observation.holderName
        ? `Ce document est en cours de modification par ${lock.observation.holderName}`
        : "Impossible d'obtenir le verrou du document",
    );
  }

  // ============================================================================
  // LIFECYCLE
  // ============================================================================

  // Charger le document et initialiser (l'auth est garantie par authGuard)
  onMount(async () => {
    if (!team) {
      toastService.error("Équipe introuvable");
      navigate("/");
      return;
    }

    // Initialiser le store si nécessaire
    if (!teamdocsStore.isInitialized) {
      await teamdocsStore.initialize();
    }

    // Charger le document
    isLoading = true;
    try {
      if (!docId) {
        toastService.error("Document introuvable");
        navigate(`/teams/${teamId}`);
        return;
      }

      const doc = teamdocsStore.getDocumentById(docId);

      if (!doc) {
        toastService.error("Document introuvable");
        navigate(`/teams/${teamId}`);
        return;
      }

      title = doc.title || "";
      content = doc.content || "";
      tags = doc.tags || [];

      // Créer le snapshot initial
      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags,
      });

      // L'observation du verrou est possédée par le bail ; l'effet de mode
      // ci-dessous décide seulement de l'ouverture de la session.
    } catch (error) {
      reportReadError(error, { context: "EditDocumentPage.load" });
    } finally {
      isLoading = false;
    }
  });

  onDestroy(() => {
    unmounted = true;
    if (pendingBegin) {
      void pendingBegin.then(closeAfterUnmount, closeAfterUnmount);
    } else {
      lock.destroy();
    }
    statusBarStore.clearLockStatus();
  });

  // Le mode décide de la session, jamais l'état du bail : après un échec,
  // aucune reprise automatique — le retour explicite en édition la relance.
  $effect(() => {
    if (isLoading || !storeDoc) return;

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

  // Guard avant de quitter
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
    if (newMode === "edit" && isLockedByOthers) return;
    if (newMode !== "preview") {
      searchParams.set("mode", newMode);
      return;
    }
    // Passage en aperçu : le brouillon sale est commité avant de rendre le bail.
    // En cas d'échec (hors ligne, validation, serveur), l'aperçu s'ouvre quand
    // même avec le brouillon et le verrou conservés.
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

  /**
   * Ajoute un nouveau tag
   */
  function addTag() {
    const trimmedTag = newTag.trim().toLowerCase();
    if (trimmedTag && !tags.includes(trimmedTag)) {
      tags = [...tags, trimmedTag];
      newTag = "";
    }
  }

  /**
   * Ajoute un tag avec la touche Entrée
   */
  function handleTagKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      addTag();
    }
  }

  /**
   * Bascule un tag via BtnGroupCheck
   */
  function toggleTag(tagId: string) {
    if (tags.includes(tagId)) {
      tags = tags.filter((t) => t !== tagId);
    } else {
      tags = [...tags, tagId];
    }
  }

  /**
   * Sauvegarde le document
   */
  async function handleSave(): Promise<boolean> {
    // Revalide un bail potentiellement expiré (onglet en veille) avant de
    // capturer le jeton : un refresh qui découvre autrui ferme la session.
    await lock.refresh();
    // Jeton capturé avant toute écriture : un bail rendu pendant l'await
    // n'autorise plus la mise à jour ni la fin de session.
    const token = lock.token();
    if (!token || !allowWrite()) return false;
    if (!isValid || isSaving || !storeDoc || !docId) return false;
    if (!lock.holds(token)) return false;

    isSaving = true;

    try {
      await teamdocsStore.updateDocument(docId, {
        title: title.trim(),
        content,
        tags: tags.length > 0 ? [...tags] : null,
      });
      if (!lock.holds(token)) return false;

      initialDocumentSnapshot = JSON.stringify({
        title,
        content,
        tags,
      });
      void lock.end();
      searchParams.set("mode", "preview");

      toastService.success("Document enregistré avec succès");
      return true;
    } catch (error) {
      reportActionError(error, { context: "EditDocumentPage.save" });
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
   * persistée, le snapshot suit (page de nouveau propre), puis le bail est
   * rendu et la route repasse en aperçu.
   */
  async function handleCancelEdit() {
    showCancelModal = false;
    if (storeDoc) {
      const nextTitle = storeDoc.title || "";
      const nextContent = storeDoc.content || "";
      const nextTags = storeDoc.tags || [];
      title = nextTitle;
      content = nextContent;
      tags = nextTags;
      initialDocumentSnapshot = JSON.stringify({
        title: nextTitle,
        content: nextContent,
        tags: nextTags,
      });
    }
    await lock.end();
    searchParams.set("mode", "preview");
  }

  /**
   * Gestion du raccourci clavier pour sauvegarder
   */
  function handleKeydown(e: KeyboardEvent) {
    // Ctrl/Cmd + S pour sauvegarder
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
    navigate(`/documents/${teamId}`);
  }

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: storeDoc ? `Document: ${storeDoc.title}` : "Modifier le document",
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

  // Enregistrer le gestionnaire de clavier
  $effect(() => {
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });
</script>

<!-- ============================================================================ -->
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

<!-- svelte-ignore /a11y_no_noninteractive_element_interactions  -->
<div onkeydown={handleKeydown} role="region" tabindex="-1" transition:fade>
  <PageContent width="reading">
    <PageBack label="Retour aux documents" go={goBack} disabled={isSaving} />

    <!-- Alertes -->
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

    <!-- Tabs mode édition/aperçu -->
    {#if !isLoading && storeDoc}
      <div class="mb-4">
        <div class=" px-4 py-1">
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
      </div>
    {/if}

    <!-- Contenu principal -->
    {#if isLoading}
      <div class="flex justify-center py-20">
        <div class="loading loading-lg loading-spinner"></div>
      </div>
    {:else if storeDoc}
      <div class="space-y-4">
        {#if mode === "edit"}
          <!-- Titre -->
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

          <!-- Contenu -->
          <fieldset class="fieldset">
            <MarkdownEditorAdvanced
              bind:value={content}
              placeholder="Commencez à rédiger votre document..."
              maxLength={TEAMDOC_CONTENT_MAX_LENGTH}
              error={contentError ?? undefined}
            />
          </fieldset>

          <!-- Tags -->
          <fieldset class="fieldset">
            <legend class="fieldset-legend">Tags</legend>
            <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
              {#if availableTags.length > 0}
                <div class="">
                  <BtnGroupCheck
                    items={availableTags}
                    onToggleItem={(tagId) => toggleTag(tagId)}
                    size="md"
                    showStats={false}
                  />
                </div>
              {/if}
              <label class="input w-80">
                <input
                  type="text"
                  bind:value={newTag}
                  placeholder="Nouveau tag..."
                  onkeydown={handleTagKeydown}
                  disabled={!canEdit}
                  maxlength="30"
                />
                <button
                  class="btn btn-primary btn-sm"
                  onclick={addTag}
                  disabled={!canEdit || !newTag.trim()}
                >
                  <PlusIcon class="h-4 w-4" />
                  Ajouter
                </button>
              </label>
            </div>
          </fieldset>
        {:else}
          <!-- Mode preview -->
          <div class="mb-6 flex items-center justify-between">
            <div class="flex-1 space-y-2">
              <div
                class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
              >
                <h1 class="text-2xl font-bold">{title}</h1>
                <p class="text-sm opacity-70">
                  Équipe : <span class="font-medium">{team?.name}</span>
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                {#each tags as tag, index (index)}
                  <span class="badge badge-outline badge-secondary">#{tag}</span
                  >
                {/each}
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

<!-- Guard pour les modifications non sauvegardées -->
<UnsavedChangesGuard
  routeKey={`editdocument/${teamId}/${docId}`}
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
  /* Assurer que le dropdown du heading est bien au-dessus */
  :global(.dropdown-content) {
    z-index: 9999;
  }

  /* Styles pour le markdown rendu */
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
