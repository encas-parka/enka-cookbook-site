<script lang="ts">
  import { untrack } from "svelte";
  import { Trash2 } from "@lucide/svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import type { RecipeReview, ReviewInput } from "$lib/services/pb-reviews";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import RatingStars from "./RatingStars.svelte";

  interface Props {
    /** Avis existant de l'identité courante, `null` si aucun. */
    review: RecipeReview | null;
    saving?: boolean;
    error?: string | null;
    onsave: (input: ReviewInput) => void | Promise<void>;
    ondelete: () => void | Promise<void>;
  }

  let {
    review,
    saving = false,
    error = null,
    onsave,
    ondelete,
  }: Props = $props();

  let rating = $state(0);
  let comment = $state("");
  let baseline = $state<ReviewInput>({ rating: 0, comment: "" });
  /** Avis dont les champs sont le reflet ; `null` = formulaire vierge. */
  let syncedReviewId: string | null = null;
  let confirmingDelete = $state(false);

  const isEdit = $derived(review !== null);

  /** Les champs diffèrent-ils de l'état synchronisé (commentaire trimé) ? */
  function fieldsDirty(): boolean {
    return (
      rating !== baseline.rating || comment.trim() !== baseline.comment.trim()
    );
  }

  const dirty = $derived(fieldsDirty());
  const canSubmit = $derived(
    !saving && (rating > 0 || comment.trim() !== "") && (!isEdit || dirty),
  );

  /**
   * « Mon avis » arrive du store après le premier rendu. On resynchronise
   * quand son identité change, jamais par-dessus une saisie non enregistrée :
   * un avis chargé en retard ne doit pas effacer le brouillon de l'utilisateur.
   */
  $effect(() => {
    const current = review;
    const currentId = current?.id ?? null;
    if (currentId === syncedReviewId) return;
    untrack(() => {
      if (fieldsDirty()) return;
      syncedReviewId = currentId;
      const next: ReviewInput = {
        rating: current?.rating ?? 0,
        comment: current?.comment ?? "",
      };
      rating = next.rating;
      comment = next.comment;
      baseline = next;
    });
  });

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!allowWrite()) return;
    if (!canSubmit) return;

    const input: ReviewInput = { rating, comment: comment.trim() };
    try {
      await onsave(input);
      comment = input.comment;
      baseline = { ...input };
    } catch {
      // L'échec est porté par la prop `error` et le toast du handler parent.
    }
  }

  function handleDelete(): void {
    if (!allowWrite()) return;
    if (saving || !review) return;
    confirmingDelete = true;
  }

  async function confirmDelete(): Promise<void> {
    confirmingDelete = false;
    try {
      await ondelete();
    } catch {
      // L'erreur est affichée par la section (prop `error` et toast).
    }
  }
</script>

<section class="mt-6" data-section="review-form">
  <form class="space-y-3" onsubmit={handleSubmit}>
    <fieldset class="fieldset" disabled={saving}>
      <legend class="fieldset-legend">
        {isEdit ? "Modifier votre avis" : "Laisser un avis"}
      </legend>

      <div class="flex flex-wrap items-center gap-2">
        <span class="label">Votre note</span>
        <RatingStars
          value={rating}
          disabled={saving}
          size={22}
          onchange={(value) => (rating = value)}
        />
      </div>

      <textarea
        class="textarea w-full"
        rows="3"
        maxlength="2000"
        aria-label="Votre commentaire"
        placeholder="Partagez votre expérience (facultatif)…"
        bind:value={comment}
        disabled={saving}></textarea>
      <div class="text-base-content/50 text-right text-xs">
        {comment.length}/2000
      </div>
    </fieldset>

    {#if error}
      <div class="alert alert-error" role="alert">{error}</div>
    {/if}

    <div class="flex flex-wrap gap-2">
      <button
        type="submit"
        class="btn btn-primary btn-sm"
        data-action="save-review"
        disabled={!canSubmit}
      >
        {#if saving}
          <span class="loading loading-spinner loading-xs"></span>
        {/if}
        {isEdit ? "Mettre à jour mon avis" : "Publier mon avis"}
      </button>

      {#if isEdit}
        <button
          type="button"
          class="btn btn-ghost btn-sm text-error"
          data-action="delete-review"
          disabled={saving}
          onclick={handleDelete}
        >
          <Trash2 class="size-4" />
          Supprimer mon avis
        </button>
      {/if}
    </div>
  </form>

  {#if isEdit}
    <ConfirmModal
      isOpen={confirmingDelete}
      title="Supprimer votre avis ?"
      message="Votre avis sera définitivement supprimé."
      variant="danger"
      confirmLabel="Supprimer"
      cancelLabel="Annuler"
      onConfirm={confirmDelete}
      onCancel={() => (confirmingDelete = false)}
    />
  {/if}
</section>
