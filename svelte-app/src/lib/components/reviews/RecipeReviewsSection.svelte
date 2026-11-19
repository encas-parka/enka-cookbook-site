<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { MessageSquare } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { recipeReviewsStore } from "$lib/stores/RecipeReviewsStore.svelte";
  import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import type { RecipeReview, ReviewInput } from "$lib/services/pb-reviews";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import RatingStars from "./RatingStars.svelte";
  import ReviewForm from "./ReviewForm.svelte";
  import ReviewList from "./ReviewList.svelte";

  interface Props {
    recipeId: string;
    /** Auteur de la recette : la règle delete lui ouvre la modération. */
    recipeAuthorId?: string | null;
  }

  let { recipeId, recipeAuthorId = null }: Props = $props();

  let saving = $state(false);
  let writeError = $state<string | null>(null);
  let moderationTarget = $state<RecipeReview | null>(null);
  /** Première résolution des chargements : l'état vide n'est réel qu'après. */
  let statsSettled = $state(false);
  let reviewsSettled = $state(false);
  /** Contexte (identité + recette) déjà chargé — évite tout refetch en boucle. */
  let loadedContext: string | null = null;
  /** Jeton de chargement : une résolution d'un contexte antérieur est ignorée. */
  let loadToken = 0;

  const stats = $derived(recipeStatsStore.get(recipeId));
  const average = $derived(
    stats && stats.ratingCount > 0 ? stats.ratingSum / stats.ratingCount : null,
  );
  const averageLabel = $derived(
    average === null ? null : average.toFixed(1).replace(".", ","),
  );
  const reviews = $derived(recipeReviewsStore.reviews(recipeId));
  const myReview = $derived(recipeReviewsStore.myReview(recipeId));
  const reviewCount = $derived(
    stats?.reviewCount ?? recipeReviewsStore.totalItems(recipeId),
  );
  const hasMore = $derived(recipeReviewsStore.hasMore(recipeId));
  const loading = $derived(recipeReviewsStore.loading);
  /**
   * Erreur de lecture seulement : un échec d'écriture est déjà porté par le
   * formulaire et son toast, il ne doit pas faire passer la liste pour morte.
   */
  const readError = $derived(
    reviews.length === 0 && myReview === null
      ? recipeReviewsStore.readError
      : null,
  );
  const statsUnavailable = $derived(recipeStatsStore.error !== null);
  const statsPending = $derived(
    !statsSettled || (recipeStatsStore.loading && stats === undefined),
  );
  const reviewsPending = $derived(
    !reviewsSettled || (loading && reviews.length === 0 && myReview === null),
  );
  const canModerate = $derived(
    globalState.userId !== null &&
      recipeAuthorId !== null &&
      globalState.userId === recipeAuthorId,
  );

  /**
   * Le service lit l'identité dans `pb.authStore`, le store la reçoit par
   * `setIdentity` : les deux sont mis à jour ensemble, keyés sur `userId`.
   * `untrack` empêche la lecture du cache réactif de devenir une dépendance de
   * l'effet (sinon la boucle fetch → écriture du cache → effet).
   */
  $effect(() => {
    const userId = globalState.userId;
    const currentRecipeId = recipeId;
    if (!currentRecipeId) return;

    const context = `${userId ?? "anonymous"}:${currentRecipeId}`;
    if (context === loadedContext) return;
    loadedContext = context;

    untrack(() => {
      saving = false;
      writeError = null;
      reviewsSettled = false;
      const token = ++loadToken;
      recipeReviewsStore.setIdentity(userId);
      void recipeReviewsStore.load(currentRecipeId, 1).finally(() => {
        if (token === loadToken) reviewsSettled = true;
      });
    });
  });

  onMount(() => {
    let active = true;
    void recipeStatsStore.ensureLoaded().then(() => {
      if (active) statsSettled = true;
    });
    return () => {
      active = false;
    };
  });

  async function handleSave(input: ReviewInput): Promise<void> {
    saving = true;
    writeError = null;
    try {
      await toastService.track(
        (async () => {
          await recipeReviewsStore.save(recipeId, input);
          await recipeStatsStore.refresh(recipeId);
        })(),
        {
          loading: "Enregistrement de votre avis...",
          success: "Votre avis est enregistré",
        },
      );
    } catch (err) {
      writeError = "Votre avis n'a pas pu être enregistré. Réessayez.";
      throw err;
    } finally {
      saving = false;
    }
  }

  async function handleDelete(): Promise<void> {
    const mine = recipeReviewsStore.myReview(recipeId);
    if (!mine) return;

    saving = true;
    writeError = null;
    try {
      await toastService.track(
        (async () => {
          await recipeReviewsStore.remove(recipeId, mine.id);
          await recipeStatsStore.refresh(recipeId);
        })(),
        {
          loading: "Suppression de votre avis...",
          success: "Votre avis est supprimé",
        },
      );
    } catch (err) {
      writeError = "La suppression n'a pas pu aboutir. Réessayez.";
      throw err;
    } finally {
      saving = false;
    }
  }

  function handleLoadMore(): void {
    void recipeReviewsStore.load(
      recipeId,
      recipeReviewsStore.nextPage(recipeId),
    );
  }

  function requestModeration(review: RecipeReview): void {
    if (!canModerate || saving) return;
    moderationTarget = review;
  }

  async function confirmModeration(): Promise<void> {
    if (!allowWrite()) {
      moderationTarget = null;
      return;
    }
    const target = moderationTarget;
    moderationTarget = null;
    if (!target) return;

    saving = true;
    try {
      await toastService.track(
        (async () => {
          await recipeReviewsStore.remove(recipeId, target.id);
          await recipeStatsStore.refresh(recipeId);
        })(),
        {
          loading: "Suppression de l'avis...",
          success: "Avis supprimé",
        },
      );
    } catch (err) {
      // Le toast d'erreur est porté par `track` ; le détail reste en console.
      console.error("[RecipeReviewsSection] Modération échouée:", err);
    } finally {
      saving = false;
    }
  }
</script>

<section
  class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
  data-section="recipe-reviews"
>
  <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <h3 class="text-primary flex items-center gap-2 text-base font-semibold">
      <MessageSquare class="size-4 shrink-0" /> Avis et notes
    </h3>
    <div
      class="text-base-content/70 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-sm"
    >
      {#if statsPending}
        <span
          class="skeleton h-4 w-32"
          data-role="rating-pending"
          aria-label="Chargement de la note moyenne"
        ></span>
      {:else if statsUnavailable}
        <!-- Le bandeau ci-dessous porte le message d'indisponibilité. -->
      {:else if averageLabel !== null}
        <span class="flex items-center gap-2" data-role="rating-average">
          <RatingStars
            value={average ?? 0}
            readonly
            size={16}
            label={`Note moyenne : ${averageLabel} sur 5`}
          />
          <span class="font-semibold">{averageLabel}/5</span>
          <span data-role="rating-count">
            {stats?.ratingCount ?? 0}
            note{(stats?.ratingCount ?? 0) > 1 ? "s" : ""}
          </span>
        </span>
      {:else}
        <span class="font-medium" data-role="rating-none"
          >Pas encore de note</span
        >
      {/if}

      {#if reviewsPending}
        <span
          class="skeleton h-4 w-16"
          data-role="review-count-pending"
          aria-label="Chargement des avis"
        ></span>
      {:else if readError === null}
        <span data-role="review-count">{reviewCount} avis</span>
      {/if}
    </div>
  </header>

  {#if statsUnavailable}
    <div class="alert alert-warning mb-3" data-state="stats-unavailable">
      Les notes sont momentanément indisponibles.
    </div>
  {/if}

  <ReviewList
    {reviews}
    {myReview}
    {hasMore}
    {loading}
    loaded={reviewsSettled}
    error={readError}
    {canModerate}
    currentUserId={globalState.userId}
    onmoderate={requestModeration}
    onloadmore={handleLoadMore}
  />

  {#if globalState.isAuthenticated}
    {#key recipeId}
      <ReviewForm
        review={myReview}
        {saving}
        error={writeError}
        onsave={handleSave}
        ondelete={handleDelete}
      />
    {/key}
  {:else}
    <div class="mt-4">
      <button
        type="button"
        class="btn btn-outline btn-primary btn-sm"
        data-action="sign-in"
        onclick={() => globalState.openAuthModal()}
      >
        Se connecter pour laisser un avis
      </button>
    </div>
  {/if}

  <ConfirmModal
    isOpen={moderationTarget !== null}
    title="Supprimer cet avis ?"
    message="Cet avis sera définitivement supprimé de la recette."
    variant="danger"
    confirmLabel="Supprimer"
    cancelLabel="Annuler"
    onConfirm={confirmModeration}
    onCancel={() => (moderationTarget = null)}
  />
</section>
