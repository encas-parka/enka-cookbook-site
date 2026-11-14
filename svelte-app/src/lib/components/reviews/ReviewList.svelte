<script lang="ts">
  import { formatDateRelative } from "$lib/utils/date-helpers";
  import type { RecipeReview } from "$lib/services/pb-reviews";
  import { Trash2 } from "@lucide/svelte";
  import RatingStars from "./RatingStars.svelte";

  interface Props {
    /** Avis publics chargés (page 1 puis suivantes), tri serveur `-created`. */
    reviews: RecipeReview[];
    /** Avis de l'identité courante, épinglé même hors de la page chargée. */
    myReview?: RecipeReview | null;
    /** Une page suivante existe côté serveur. */
    hasMore?: boolean;
    loading?: boolean;
    /** La première lecture a-t-elle abouti ? Sinon : chargement, pas vide. */
    loaded?: boolean;
    /** Échec de lecture : message d'indisponibilité, jamais d'exception. */
    error?: string | null;
    /** L'identité courante peut modérer les avis des autres (auteur recette). */
    canModerate?: boolean;
    /** Identité courante : son propre avis n'est jamais modéré ici. */
    currentUserId?: string | null;
    onmoderate?: (review: RecipeReview) => void | Promise<void>;
    onloadmore?: () => void | Promise<void>;
  }

  let {
    reviews,
    myReview = null,
    hasMore = false,
    loading = false,
    loaded = true,
    error = null,
    canModerate = false,
    currentUserId = null,
    onmoderate,
    onloadmore,
  }: Props = $props();

  const ordered = $derived.by(() => {
    const others = reviews
      .filter((review) => review.id !== myReview?.id)
      .sort((a, b) => b.created.localeCompare(a.created));
    return myReview ? [myReview, ...others] : others;
  });

  /**
   * Nom public : l'`expand` de l'auteur quand la session le permet, sinon le
   * snapshot serveur `authorName` (le visiteur ne peut pas expandre `users`).
   */
  function authorName(review: RecipeReview): string {
    const expanded = review.expand as
      { createdBy?: { name?: string } } | undefined;
    return (
      expanded?.createdBy?.name?.trim() || review.authorName?.trim() || "Membre"
    );
  }
</script>

<div class="space-y-3" data-section="recipe-review-list">
  {#if error}
    <div class="alert alert-warning" data-state="unavailable">
      Les avis ne sont pas disponibles pour le moment.
    </div>
  {:else if !loaded || (loading && ordered.length === 0)}
    <div class="text-base-content/60 flex items-center gap-2 text-sm">
      <span class="loading loading-spinner loading-xs"></span>
      Chargement des avis…
    </div>
  {:else if ordered.length === 0}
    <p class="text-base-content/60 text-sm" data-state="empty">
      Aucun avis pour le moment. Soyez la première personne à partager votre
      expérience.
    </p>
  {/if}

  {#if ordered.length > 0}
    <ul class="space-y-3">
      {#each ordered as review (review.id)}
        <li
          class="border-neutral/20 rounded-box border p-3"
          data-review-id={review.id}
          data-mine={review.id === myReview?.id ? "true" : undefined}
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{authorName(review)}</span>
              {#if review.id === myReview?.id}
                <span class="badge badge-primary badge-sm">Votre avis</span>
              {/if}
            </div>
            <div class="flex items-center gap-2">
              <time
                class="text-base-content/60 text-xs"
                datetime={review.created}
                data-role="review-date"
              >
                {formatDateRelative(review.created)}
              </time>
              {#if canModerate && review.id !== myReview?.id && review.createdBy !== currentUserId}
                <button
                  type="button"
                  class="btn btn-ghost btn-square btn-xs text-error"
                  data-action="moderate-review"
                  title="Supprimer cet avis"
                  aria-label={`Supprimer l'avis de ${authorName(review)}`}
                  onclick={() => onmoderate?.(review)}
                >
                  <Trash2 class="size-4" />
                </button>
              {/if}
            </div>
          </div>

          {#if (review.rating ?? 0) > 0}
            <div class="mt-1" data-role="review-rating">
              <RatingStars value={review.rating ?? 0} readonly size={14} />
            </div>
          {/if}

          {#if review.comment?.trim()}
            <p class="mt-1 text-sm whitespace-pre-line">{review.comment}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if hasMore}
    <div class="flex justify-center">
      <button
        type="button"
        class="btn btn-outline btn-sm"
        data-action="load-more"
        disabled={loading}
        onclick={() => onloadmore?.()}
      >
        {#if loading}
          <span class="loading loading-spinner loading-xs"></span>
        {/if}
        Voir plus d'avis
      </button>
    </div>
  {/if}
</div>
