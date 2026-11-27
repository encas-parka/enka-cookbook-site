<script lang="ts">
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import {
    TEAMDOC_CONTENT_MAX_LENGTH,
    teamdocContentError,
  } from "$lib/utils/teamdocs";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { navigate } from "$lib/router";
  import { fade } from "svelte/transition";
  import { Save, PlusIcon } from "@lucide/svelte";
  import MarkdownEditorAdvanced from "$lib/components/MarkdownEditorAdvanced.svelte";
  import BtnGroupCheck from "$lib/components/ui/BtnGroupCheck.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { online } from "svelte/reactivity/window";

  // ============================================================================
  // PROPS & ROUTE
  // ============================================================================

  import { route } from "$lib/router";

  let teamId = $derived(route.params.teamId);

  /** Vie de la page : une création resoumise garde son id. */
  const createIntent = $derived(
    new IntentKey(`team-document:create:${teamId}`),
  );

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let title = $state("");
  let content = $state("");
  let tags = $state<string[]>([]);
  let newTag = $state("");
  let isSaving = $state(false);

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

  // ============================================================================
  // DERIVED STATES
  // ============================================================================

  const canEdit = $derived(online.current && !isSaving);

  // Validation
  const contentError = $derived(teamdocContentError(content));
  const isValid = $derived(
    title.trim().length > 0 && team !== undefined && contentError === null,
  );

  // Détection des modifications non sauvegardées
  // Retourne false pendant la sauvegarde pour autoriser la navigation
  const hasUnsavedChanges = $derived(
    !isSaving &&
      (title.trim().length > 0 || content.trim().length > 0 || tags.length > 0),
  );

  // ============================================================================
  // LIFECYCLE
  // ============================================================================

  // Vérifier que l'équipe existe (l'auth est garantie par authGuard)
  $effect(() => {
    if (!team) {
      toastService.error("Équipe introuvable");
      navigate("/");
      return;
    }

    // Initialiser le store si nécessaire
    if (!teamdocsStore.isInitialized) {
      teamdocsStore.initialize();
    }
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  const navTitle = $derived(`Nouveau document - ${team?.name} `);

  $effect(() => {
    navBarStore.setConfig({
      title: navTitle,
      actions: navActions,
    });
  });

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
   * Crée le document
   */
  async function handleCreate() {
    if (!allowWrite()) return;
    if (!isValid || isSaving || !team || !teamId) return;

    isSaving = true;

    try {
      const doc = await teamdocsStore.createDocument(
        {
          title: title.trim(),
          content,
          tags: tags.length > 0 ? tags : null,
          status: "doc",
        },
        teamId,
        createIntent,
      );
      createIntent.clear();

      toastService.success("Document créé avec succès");

      // Rediriger vers la page d'édition
      navigate(`/editdocument/${teamId}/${doc.id}`);
    } catch (error) {
      reportActionError(error, { context: "CreateDocumentPage.create" });
    } finally {
      isSaving = false;
    }
  }

  /**
   * Gestion du raccourci clavier pour sauvegarder
   */
  function handleKeydown(e: KeyboardEvent) {
    // Ctrl/Cmd + S pour sauvegarder
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      handleCreate();
    }
  }

  function goBack(): void {
    navigate(`/documents/${teamId}`);
  }

  // ============================================================================
  // EFFECTS
  // ============================================================================

  // Enregistrer le gestionnaire de clavier
  $effect(() => {
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });
</script>

<!-- ============================================================================ -->
{#snippet navActions()}
  <div class="flex items-center gap-2">
    <!-- Create button -->
    <button
      class="btn btn-primary btn-sm"
      onclick={handleCreate}
      disabled={!canEdit || !isValid || isSaving}
    >
      {#if isSaving}
        <span class="loading loading-sm loading-spinner"></span>
      {:else}
        <Save class="h-4 w-4" />
      {/if}
      <span class="hidden sm:inline">Créer</span>
    </button>
  </div>
{/snippet}

<!-- Guard de protection contre les modifications non sauvegardées -->
<UnsavedChangesGuard
  routeKey="create-document"
  shouldProtect={() => hasUnsavedChanges}
  message="Vous avez commencé à créer un document. Voulez-vous quitter sans sauvegarder ?"
/>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div onkeydown={handleKeydown} role="region" tabindex="-1" transition:fade>
  <PageContent width="reading">
    <PageBack label="Retour aux documents" go={goBack} disabled={isSaving} />

    <!-- Formulaire -->
    <div class="space-y-4">
      <!-- Titre -->
      <fieldset class="fieldset flex">
        <label class="input input-lg w-full">
          <span class="label">Nom</span>
          <input
            type="text"
            bind:value={title}
            placeholder="Titre du document"
            disabled={isSaving}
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
              disabled={isSaving}
              maxlength="30"
            />
            <button
              class="btn btn-primary btn-sm"
              onclick={addTag}
              disabled={isSaving || !newTag.trim()}
            >
              <PlusIcon class="h-4 w-4" />
              Ajouter
            </button>
          </label>
        </div>
      </fieldset>

      <!-- Bouton flottant Créer (mobile uniquement) -->
      {#if hasUnsavedChanges && !isSaving}
        <button
          class="btn btn-primary btn-sm sticky bottom-2 shadow-lg {!globalState.isMobile &&
            'hidden'}"
          onclick={handleCreate}
          disabled={!canEdit || !isValid || isSaving}
        >
          <Save class="mr-1 size-4" />
          Créer
        </button>
      {/if}
    </div>
  </PageContent>
</div>

<style>
  /* Assurer que le dropdown du heading est bien au-dessus */
  :global(.dropdown-content) {
    z-index: 9999;
  }
</style>
