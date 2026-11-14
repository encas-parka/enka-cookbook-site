/**
 * Avis d'une recette — cache mémoire paginé, sans Dexie ni registre de sync.
 *
 * Le store sert la fiche recette : première page + « Voir plus », avis
 * personnel, upsert et suppression. La liste publique survit à un changement
 * d'identité (aucune donnée privée dedans) ; seul « mon avis » est recalculé,
 * sur notification explicite (`setIdentity` / `clearIdentity`) — le store ne
 * lit ni `globalState` ni `pb.authStore`, il reçoit l'identité.
 *
 * L'orchestration écriture → rafraîchissement des stats appartient à l'UI :
 * ce store ne connaît pas `RecipeStatsStore`.
 *
 * Aucun `$effect` : `load` part du montage de page, `save`/`remove` de
 * handlers. Les erreurs de lecture sont un état affichable ; les erreurs
 * d'écriture sont relancées après avoir été enregistrées.
 */

import { SvelteMap } from "svelte/reactivity";
import {
  deleteReview,
  getMyReview,
  listReviews,
  saveReview,
  type RecipeReview,
  type ReviewInput,
} from "$lib/services/pb-reviews";

/** Validité du cache par recette — court : les avis arrivent en continu. */
export const REVIEWS_CACHE_TTL_MS = 60_000;

/** Taille d'une page d'avis (« Voir plus » charge la suivante). */
export const REVIEWS_PAGE_SIZE = 10;

interface ReviewsEntry {
  items: RecipeReview[];
  /** Pages déjà fusionnées dans `items` (1 = première page). */
  loadedPages: number[];
  totalItems: number;
  totalPages: number;
  fetchedAt: number;
}

function lastLoadedPage(entry: ReviewsEntry): number {
  return entry.loadedPages.reduce((max, page) => Math.max(max, page), 0);
}

class RecipeReviewsStore {
  #entries = new SvelteMap<string, ReviewsEntry>();
  /**
   * Avis personnel par recette. `has(recipeId)` distingue « chargé, aucun
   * avis » (`null`) de « pas encore chargé » — le changement d'identité vide
   * la map sans toucher à la liste publique.
   */
  #myReviews = new SvelteMap<string, RecipeReview | null>();
  #identityUserId: string | null = null;
  #loading = $state(false);
  /** Échec de lecture — seul `load` l'écrit. */
  #readError = $state<string | null>(null);
  /** Échec d'écriture — seul `save`/`remove` l'écrit. */
  #writeError = $state<string | null>(null);

  get loading(): boolean {
    return this.#loading;
  }

  get readError(): string | null {
    return this.#readError;
  }

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Avis chargés pour la recette, dans l'ordre serveur (`-created`). */
  reviews(recipeId: string): RecipeReview[] {
    return this.#entries.get(recipeId)?.items ?? [];
  }

  totalItems(recipeId: string): number {
    return this.#entries.get(recipeId)?.totalItems ?? 0;
  }

  totalPages(recipeId: string): number {
    return this.#entries.get(recipeId)?.totalPages ?? 0;
  }

  /** Reste-t-il une page non chargée ? */
  hasMore(recipeId: string): boolean {
    const entry = this.#entries.get(recipeId);
    return entry !== undefined && lastLoadedPage(entry) < entry.totalPages;
  }

  /** Page à demander pour « Voir plus » (1 sans cache). */
  nextPage(recipeId: string): number {
    const entry = this.#entries.get(recipeId);
    return entry === undefined ? 1 : lastLoadedPage(entry) + 1;
  }

  /** Avis de l'identité courante, `null` si aucun ou pas encore chargé. */
  myReview(recipeId: string): RecipeReview | null {
    return this.#myReviews.get(recipeId) ?? null;
  }

  /**
   * Charge une page d'avis (1 par défaut). Page 1 remplace le cache ; les
   * suivantes fusionnent sans doublon. Un cache frais de la page demandée
   * évite le fetch ; « mon avis » manquant est rattrapé séparément après un
   * changement d'identité, sans recharger la liste.
   *
   * Échec de lecture : état `readError`, cache précédent conservé, pas
   * d'exception.
   */
  async load(recipeId: string, page = 1): Promise<void> {
    const entry = this.#entries.get(recipeId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < REVIEWS_CACHE_TTL_MS;
    const pageLoaded = fresh && entry.loadedPages.includes(page);
    const identityUserId = this.#identityUserId;
    const needsMyReview =
      page === 1 && identityUserId !== null && !this.#myReviews.has(recipeId);

    if (pageLoaded && !needsMyReview) return;

    this.#loading = true;
    this.#readError = null;
    try {
      if (!pageLoaded) {
        const result = await listReviews(recipeId, page, REVIEWS_PAGE_SIZE);
        this.#applyPage(recipeId, page, result);
      }
      if (needsMyReview) {
        const mine = await getMyReview(recipeId);
        // Une identité changée pendant le fetch rend le résultat caduc.
        if (this.#identityUserId === identityUserId) {
          this.#myReviews.set(recipeId, mine);
        }
      }
    } catch (err) {
      this.#readError =
        err instanceof Error ? err.message : "Erreur de chargement des avis";
      console.error("[RecipeReviewsStore] Chargement des avis échoué:", err);
    } finally {
      this.#loading = false;
    }
  }

  #applyPage(
    recipeId: string,
    page: number,
    result: Awaited<ReturnType<typeof listReviews>>,
  ): void {
    const previous = this.#entries.get(recipeId);
    let items: RecipeReview[];
    let loadedPages: number[];

    if (page === 1 || previous === undefined) {
      items = [...result.items];
      loadedPages = page === 1 ? [1] : [page];
    } else {
      const seen = new Set(previous.items.map((review) => review.id));
      items = [...previous.items];
      for (const review of result.items) {
        if (!seen.has(review.id)) {
          seen.add(review.id);
          items.push(review);
        }
      }
      loadedPages = [...new Set([...previous.loadedPages, page])].sort(
        (a, b) => a - b,
      );
    }

    this.#entries.set(recipeId, {
      items,
      loadedPages,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
      fetchedAt: Date.now(),
    });
  }

  /**
   * Crée ou met à jour l'avis de l'identité courante, puis met le cache à
   * jour sans refetch : l'écriture renvoie le record complet. Un nouvel avis
   * entre en tête (`-created`) et incrémente le total serveur ; l'édition d'un
   * avis hors de la page chargée ne touche ni la liste ni le total.
   *
   * @throws les erreurs du service (auth, avis vide, refus serveur)
   */
  async save(recipeId: string, input: ReviewInput): Promise<RecipeReview> {
    const identityUserId = this.#identityUserId;
    // Un avis personnel déjà connu — même hors page — est une édition : son
    // compteur ne doit pas être incrémenté.
    const previousMine = this.#myReviews.get(recipeId) ?? null;
    this.#loading = true;
    this.#writeError = null;
    try {
      const saved = await saveReview(recipeId, input);
      // Une session qui change pendant l'écriture ne doit pas hériter de
      // l'avis de la précédente ; la liste publique, elle, reste à jour.
      if (this.#identityUserId === identityUserId) {
        this.#myReviews.set(recipeId, saved);
      }
      this.#upsertReview(recipeId, saved, previousMine === null);
      return saved;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement de l'avis";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  #upsertReview(recipeId: string, saved: RecipeReview, isNew: boolean): void {
    const entry = this.#entries.get(recipeId);
    if (!entry) return;

    const index = entry.items.findIndex((review) => review.id === saved.id);
    if (index >= 0) {
      const items = entry.items.map((review, i) =>
        i === index ? saved : review,
      );
      this.#entries.set(recipeId, { ...entry, items });
      return;
    }

    // Édition d'un avis absent de la page chargée : rien à insérer, le total
    // serveur ne change pas.
    if (!isNew) return;

    const totalItems = entry.totalItems + 1;
    this.#entries.set(recipeId, {
      ...entry,
      items: [saved, ...entry.items],
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / REVIEWS_PAGE_SIZE)),
    });
  }

  /**
   * Supprime un avis puis retire sa ligne du cache. `recipeId` est requis :
   * le cache est indexé par recette et la suppression ne transporte que
   * l'id de l'avis.
   *
   * @throws les erreurs du service (refus serveur, réseau)
   */
  async remove(recipeId: string, reviewId: string): Promise<void> {
    const identityUserId = this.#identityUserId;
    this.#loading = true;
    this.#writeError = null;
    try {
      await deleteReview(reviewId);

      const entry = this.#entries.get(recipeId);
      if (entry) {
        const items = entry.items.filter((review) => review.id !== reviewId);
        // Le serveur a accepté la suppression : le total décroît même quand
        // l'avis n'était pas dans la page chargée (avis personnel ancien).
        const totalItems = Math.max(0, entry.totalItems - 1);
        this.#entries.set(recipeId, {
          ...entry,
          items,
          totalItems,
          totalPages: Math.max(1, Math.ceil(totalItems / REVIEWS_PAGE_SIZE)),
        });
      }

      if (
        this.#identityUserId === identityUserId &&
        this.#myReviews.get(recipeId)?.id === reviewId
      ) {
        this.#myReviews.set(recipeId, null);
      }
    } catch (err) {
      this.#writeError =
        err instanceof Error ? err.message : "Erreur de suppression de l'avis";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide « mon avis » ; le
   * prochain `load(recipeId, 1)` le recharge sans refetcher la liste fraîche.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#identityUserId) return;
    this.#identityUserId = userId;
    this.#myReviews.clear();
  }

  /** Session fermée : la liste publique reste, l'avis personnel disparaît. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils) — jamais appelé aux transitions. */
  softReset(): void {
    this.#entries.clear();
    this.#myReviews.clear();
    this.#identityUserId = null;
    this.#loading = false;
    this.#readError = null;
    this.#writeError = null;
  }
}

export const recipeReviewsStore = new RecipeReviewsStore();
