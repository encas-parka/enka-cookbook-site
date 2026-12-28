<script lang="ts">
  /**
   * Édition d'un document dans le panneau. Le montage du composant EST le geste
   * explicite : la session charge puis prend le bail. Aperçu par défaut côté
   * panneau, aucun appel réseau de verrou tant que ce composant n'existe pas.
   *
   * Toute sortie (croix, Échap, backdrop, changement de doc, Annuler) passe par
   * la garde enregistrée sur `documentsAccess` : brouillon sale → confirmation
   * inline dans le panneau ; propre → libération directe. Aucune URL, navbar ou
   * status bar écrite depuis ici.
   */
  import { onDestroy, onMount, untrack } from "svelte";
  import { Lock as LockIcon, RotateCcw } from "@lucide/svelte";
  import { TEAMDOC_CONTENT_MAX_LENGTH } from "$lib/utils/teamdocs";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import {
    createDocumentEditSession,
    type SessionOutcome,
  } from "$lib/documents/document-edit-session.svelte";
  import DocumentEditorForm from "./DocumentEditorForm.svelte";
  import DocumentTagsFieldset from "./DocumentTagsFieldset.svelte";

  interface Props {
    docId: string;
    canEdit: boolean;
    onExit: () => void;
  }

  let { docId, canEdit, onExit }: Props = $props();

  const session = createDocumentEditSession({
    docId: untrack(() => docId),
    canWrite: () => canEdit,
    autosave: true,
    waitForStore: true,
    onAutosaved: () => toastService.info("Sauvegarde automatique effectuée"),
    onAutosaveError: (error) =>
      console.error("[DocumentPanelEditor] Erreur autosave:", error),
    onDeferredSave: () => {
      void handleSave();
    },
  });

  let editFailed = $state(false);
  let showConfirm = $state(false);
  let confirmResolve: ((proceed: boolean) => void) | null = null;

  const contentError = $derived(session.contentError);
  const canEditBody = $derived(session.canEdit);
  const isLockedByOthers = $derived(session.lockedByOthers);
  const isBlocked = $derived(
    !canEdit || isLockedByOthers || session.blockedByLease || editFailed,
  );

  onMount(async () => {
    const result = await session.load();
    if (!result.found) {
      toastService.error("Document introuvable");
      onExit();
      return;
    }
    if (!canEdit || isLockedByOthers || session.blockedByLease) return;
    void startEdit();
  });

  onDestroy(() => {
    answerConfirm(false);
    session.destroy();
  });

  async function startEdit(): Promise<void> {
    editFailed = false;
    const result = await session.enterEdit();
    if (result.unmounted) return;
    if (!result.acquired) {
      editFailed = true;
      toastService.warning(
        result.holderName
          ? `Ce document est en cours de modification par ${result.holderName}`
          : "Impossible d'obtenir le verrou du document",
      );
      return;
    }
    session.scheduleAutosave();
  }

  // Garde unique : la sortie du panneau et le changement de doc passent ici.
  $effect(() =>
    documentsAccess.registerCloseGuard(
      () =>
        new Promise<boolean>((resolve) => {
          if (!session.dirty) {
            void session.cancel().then(() => resolve(true));
            return;
          }
          confirmResolve = resolve;
          showConfirm = true;
        }),
    ),
  );

  // Une seule surface d'actions : le pied partagé les rend en édition.
  $effect(() =>
    documentsAccess.registerEditActions({
      get valid() {
        return session.valid;
      },
      get dirty() {
        return session.dirty;
      },
      get saving() {
        return session.saving;
      },
      onCancel: () => {
        void guardedExit();
      },
      onSave: () => {
        void handleSave();
      },
    }),
  );

  function answerConfirm(proceed: boolean): void {
    showConfirm = false;
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve?.(proceed);
    if (proceed) void session.cancel();
  }

  async function guardedExit(): Promise<void> {
    const proceed = await documentsAccess.requestExit();
    if (proceed) onExit();
  }

  function presentOutcome(outcome: SessionOutcome): void {
    if (outcome.action === "saved") {
      toastService.success("Document enregistré");
    } else if (outcome.error) {
      reportActionError(outcome.error, { context: "DocumentPanelEditor.save" });
    }
  }

  async function handleSave(): Promise<boolean> {
    const outcome = await session.save();
    presentOutcome(outcome);
    if (outcome.action === "saved") onExit();
    return outcome.action === "saved";
  }

  function handleKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "s") {
      event.preventDefault();
      void handleSave();
    }
  }

  $effect(() => {
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });
</script>

<div class="flex h-full min-h-0 flex-col">
  {#if isBlocked}
    <div
      class="alert alert-warning max-md:alert-vertical m-3 mb-0"
      role="alert"
    >
      <LockIcon class="h-5 w-5 shrink-0" />
      <div>
        <h4 class="font-bold">
          {isLockedByOthers || session.blockedByLease
            ? "Document verrouillé"
            : editFailed
              ? "Édition impossible"
              : "Lecture seule"}
        </h4>
        <p class="text-sm">
          {#if !canEdit}
            Vous n'avez pas le droit de modifier ce document.
          {:else if isLockedByOthers || session.blockedByLease}
            Ce document est actuellement édité par
            <span class="font-bold"
              >{session.holderName || "un autre utilisateur"}</span
            >.
          {:else}
            Impossible d'obtenir le verrou du document.
          {/if}
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button class="btn btn-sm" onclick={guardedExit}>
            Retour à l'aperçu
          </button>
          {#if canEdit && !isLockedByOthers && !session.blockedByLease}
            <button
              class="btn btn-primary btn-sm"
              onclick={() => void startEdit()}
            >
              <RotateCcw class="h-4 w-4" /> Réessayer
            </button>
          {/if}
        </div>
      </div>
    </div>
  {/if}

  <div class="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
    {#if session.loading}
      <div
        class="flex justify-center py-20"
        role="status"
        aria-label="Chargement du document"
      >
        <div class="loading loading-lg loading-spinner"></div>
      </div>
    {:else}
      <DocumentEditorForm
        bind:title={session.title}
        bind:content={session.content}
        {contentError}
        canEdit={canEditBody}
        maxLength={TEAMDOC_CONTENT_MAX_LENGTH}
        contentClass="prose prose-sm max-w-none focus:outline-none min-h-[12rem] p-2 prose-li:marker:text-base-content/50"
      />
      <DocumentTagsFieldset bind:tags={session.tags} />
    {/if}
  </div>

  {#if showConfirm}
    <div
      class="alert alert-warning alert-soft max-md:alert-vertical m-3 mb-0 flex-col items-start gap-2"
      role="alertdialog"
      aria-label="Quitter sans enregistrer"
    >
      <span class="text-sm">
        Vous avez des modifications non enregistrées. Voulez-vous quitter sans
        sauvegarder ?
      </span>
      <div class="flex flex-wrap gap-2">
        <button
          class="btn btn-sm btn-outline max-md:btn-block"
          onclick={() => answerConfirm(false)}
        >
          Continuer l'édition
        </button>
        <button
          class="btn btn-warning btn-sm max-md:btn-block"
          onclick={() => answerConfirm(true)}
        >
          Quitter sans sauvegarder
        </button>
      </div>
    </div>
  {/if}
</div>
