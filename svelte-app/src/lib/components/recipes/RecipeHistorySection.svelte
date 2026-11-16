<script lang="ts">
  /**
   * Historique d'une recette — lecture à la demande et revert en un geste.
   *
   * Chaque ligne est un **état de contenu** écrit par le serveur (attribution
   * fiable, snapshot sans droits). Le revert est un update de contenu
   * ordinaire : il ne restaure jamais `createdBy`, `permissionWrite` ni
   * `eventIds`, et crée sa propre révision côté serveur.
   *
   * L'écriture hors formulaire respecte le verrou d'édition de la recette
   * (convention `docs/ui-conventions.md`) : un verrou tiers illisible ne
   * bloque pas, le serveur tranchera.
   */
  import { History, RotateCcw, RefreshCw } from "@lucide/svelte";
  import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { locksService, ResourceLockedError } from "$lib/services/pb-locks";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { revertRecipeToRevision } from "$lib/recipes/recipe-revision";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import {
    formatDateRelative,
    formatDateWdDayMonthShort,
  } from "$lib/utils/date-helpers";
  import type { Recettes } from "$lib/types/pb";

  interface Props {
    recipeId: string;
    /** Droit d'édition dérivé par la page (`canEditRecipe`). */
    canRevert: boolean;
    /** Recette à jour après un revert (la page rafraîchit son affichage). */
    onReverted?: (recipe: Recettes) => void;
  }

  let { recipeId, canRevert, onReverted = undefined }: Props = $props();

  let loadedFor: string | null = null;
  let revertTarget = $state<
    ReturnType<typeof recipeRevisionsStore.revisions>[number] | null
  >(null);
  let reverting = $state(false);
  let revertError = $state<string | null>(null);

  const revisions = $derived(recipeRevisionsStore.revisions(recipeId));
  const loaded = $derived(recipeRevisionsStore.hasLoaded(recipeId));
  const loading = $derived(recipeRevisionsStore.loading);
  const readError = $derived(recipeRevisionsStore.readError);

  $effect(() => {
    const id = recipeId;
    if (!id || id === loadedFor) return;
    loadedFor = id;
    void recipeRevisionsStore.load(id);
  });

  function authorLabel(authorName: string | null): string {
    return authorName || "Auteur non renseigné";
  }

  function revisionDateLabel(created: string): string {
    return `${formatDateRelative(created)} · ${formatDateWdDayMonthShort(created)}`;
  }

  async function retry(): Promise<void> {
    await recipeRevisionsStore.load(recipeId, { force: true });
  }

  /**
   * Verrou d'édition : un autre utilisateur qui modifie la recette doit être
   * respecté. Une lecture impossible (réseau) ne bloque pas — l'écriture est
   * online-only et échouera d'elle-même.
   */
  async function readForeignLock(): Promise<{ holderName: string } | null> {
    try {
      const lock = await locksService.getLock(`recipe_${recipeId}`);
      if (lock && lock.userId !== globalState.userId) {
        return { holderName: lock.userName || "Un autre utilisateur" };
      }
      return null;
    } catch (err) {
      console.warn("[RecipeHistorySection] Verrou illisible:", err);
      return null;
    }
  }

  async function confirmRevert(): Promise<void> {
    const target = revertTarget;
    if (!target) return;
    if (!allowWrite()) {
      revertTarget = null;
      return;
    }

    revertTarget = null;
    reverting = true;
    revertError = null;
    // Toast piloté à la main : une perte d'accès en écriture doit rester
    // silencieuse (ADR 0009 §4), sans toast d'erreur ni purge visuelle.
    const toastId = toastService.loading("Restauration de la version...");

    try {
      const foreignLock = await readForeignLock();
      if (foreignLock) {
        throw new ResourceLockedError(foreignLock.holderName);
      }
      const updated = await revertRecipeToRevision(recipeId, target);
      await recipeRevisionsStore.load(recipeId, { force: true });
      toastService.update(toastId, {
        state: "success",
        message: "Version restaurée",
      });
      onReverted?.(updated);
    } catch (err) {
      if (err instanceof RecordWriteDeniedError) {
        toastService.dismiss(toastId);
        console.warn("[RecipeHistorySection] Revert refusé (droits) :", err);
        return;
      }
      const message =
        err instanceof ResourceLockedError
          ? `${err.holderName} modifie actuellement cette recette. Réessayez quand la modification sera terminée.`
          : "La version n'a pas pu être restaurée. Réessayez.";
      revertError = message;
      toastService.update(toastId, { state: "error", message });
      console.error("[RecipeHistorySection] Revert échoué:", err);
    } finally {
      reverting = false;
    }
  }
</script>

<section class="mt-8 print:hidden" data-section="recipe-history">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <h2 class="text-primary flex items-center gap-2 text-xl font-semibold">
      <History class="size-5" />
      Historique des modifications
    </h2>

    <button
      type="button"
      class="btn btn-ghost btn-xs gap-1"
      onclick={retry}
      disabled={loading}
      data-action="refresh-history"
    >
      <RefreshCw class="size-3.5" aria-hidden="true" />
      Actualiser
    </button>
  </div>

  {#if readError}
    <div class="alert alert-warning mb-3" data-role="history-error">
      <span>{readError}</span>
      <button
        type="button"
        class="btn btn-sm"
        onclick={retry}
        disabled={loading}
        data-action="retry-history"
      >
        Réessayer
      </button>
    </div>
  {/if}

  {#if loading && revisions.length === 0}
    <div class="flex items-center justify-center py-6">
      <span class="loading loading-sm loading-spinner"></span>
    </div>
  {:else if !loaded && !readError}
    <div class="flex items-center justify-center py-6">
      <span class="loading loading-sm loading-spinner"></span>
    </div>
  {:else if revisions.length === 0}
    {#if !readError}
      <p class="text-base-content/60 text-sm">
        Aucune modification enregistrée pour cette recette.
      </p>
    {/if}
  {:else}
    <ol class="space-y-2">
      {#each revisions as revision, index (revision.id)}
        <li
          class="border-line bg-base-100 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 max-md:shadow-sm"
          data-revision-id={revision.id}
        >
          <div class="min-w-0">
            <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="text-sm font-medium">
                {authorLabel(revision.authorName)}
              </span>
              <time
                class="text-base-content/60 text-xs"
                datetime={revision.created}
              >
                {revisionDateLabel(revision.created)}
              </time>
              {#if index === 0}
                <span class="badge badge-soft badge-xs badge-primary">
                  Version actuelle
                </span>
              {/if}
            </div>
          </div>

          {#if canRevert && index > 0}
            <button
              type="button"
              class="btn btn-outline btn-primary btn-xs gap-1"
              onclick={() => (revertTarget = revision)}
              disabled={reverting}
              data-action="revert-revision"
              aria-label="Restaurer la version du {revisionDateLabel(
                revision.created,
              )}"
            >
              <RotateCcw class="size-3.5" aria-hidden="true" />
              Revenir à cette version
            </button>
          {/if}
        </li>
      {/each}
    </ol>

    {#if !canRevert}
      <p class="text-base-content/60 mt-2 text-xs">
        Seules les personnes qui peuvent modifier la recette peuvent restaurer
        une version.
      </p>
    {/if}

    {#if revertError}
      <div class="alert alert-error mt-3 text-sm" data-role="revert-error">
        <span>{revertError}</span>
      </div>
    {/if}
  {/if}
</section>

<ConfirmModal
  isOpen={revertTarget !== null}
  title="Restaurer cette version ?"
  message={`Le contenu de la version du ${revertTarget ? revisionDateLabel(revertTarget.created) : ""} sera restauré. Seul le contenu change : les droits d'édition et les événements liés restent intacts.`}
  variant="warning"
  confirmLabel="Restaurer"
  cancelLabel="Annuler"
  onConfirm={confirmRevert}
  onCancel={() => (revertTarget = null)}
/>
