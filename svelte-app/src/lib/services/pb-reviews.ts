/**
 * Avis et notes de recettes — accès PocketBase direct (lecture à la demande).
 *
 * Exception assumée au cache Dexie : `recipe_reviews` et `recipe_stats` ne
 * sont pas des collections de sync. La liste publique et les agrégats sont lus
 * à la demande, sans table locale ni participant au registre.
 *
 * Contrats serveur (hooks `reviews.pb.js`, ADR 0013) :
 *  - `authorName` est posé par le serveur au create ;
 *  - `createdBy` et `recipe` sont verrouillés à l'édition : un update n'envoie
 *    que `rating` et `comment` ;
 *  - la règle create exige `createdBy = @request.auth.id`, d'où l'identité
 *    passée explicitement au create ;
 *  - l'index unique `(recipe, createdBy)` transforme une course create/create
 *    en `400 validation_not_unique` — l'upsert retente alors en update.
 *
 * Le détecteur d'unicité est dupliqué ici (six lignes) plutôt qu'exporté
 * depuis `db-sync/pb-collection` : c'est une prédicat de lecture d'enveloppe
 * d'erreur, déjà dupliqué par `ProductsStore` ; l'exporter élargirait la
 * surface publique du moteur de sync pour un détail de service.
 */

import { pb } from "$lib/db-sync/pb-sync";
import type {
  RecipeReviewsResponse,
  RecipeStatsResponse,
} from "$lib/types/pb-generated";

// ===========================================================================
//  TYPES
// ===========================================================================

/** Un avis tel que l'API le renvoie (champs système PB natifs). */
export type RecipeReview = RecipeReviewsResponse;

/** Agrégat d'une recette, normalisé : les champs optionnels du type généré
 * deviennent des compteurs — un avis sans note compte dans `reviewCount`
 * seulement. */
export interface RecipeStats {
  recipe: string;
  ratingCount: number;
  ratingSum: number;
  reviewCount: number;
}

export interface ReviewInput {
  rating: number;
  comment: string;
}

/** Une page d'avis, alignée sur le `ListResult` PocketBase. */
export interface ReviewPage {
  items: RecipeReview[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
}

// ===========================================================================
//  ERREURS
// ===========================================================================

/** Écriture d'avis tentée sans session : la règle create exige une identité. */
export class ReviewAuthRequiredError extends Error {
  constructor() {
    super("Authentification requise pour publier un avis");
    this.name = "ReviewAuthRequiredError";
  }
}

/**
 * Avis vide refusé côté service, en création comme en édition : la règle PB
 * ne l'interdit qu'au create, et un update ne doit pas pouvoir vider un avis.
 */
export class EmptyReviewError extends Error {
  constructor() {
    super("Un avis doit porter une note ou un commentaire");
    this.name = "EmptyReviewError";
  }
}

// ===========================================================================
//  HELPERS
// ===========================================================================

const REVIEWS_COLLECTION = "recipe_reviews";
const STATS_COLLECTION = "recipe_stats";

function currentUserId(): string | null {
  const record = pb.authStore.record;
  return record && typeof record.id === "string" && record.id
    ? record.id
    : null;
}

function requireUserId(): string {
  const userId = currentUserId();
  if (!userId) throw new ReviewAuthRequiredError();
  return userId;
}

function isEmptyReview(input: ReviewInput): boolean {
  const rating = Number.isFinite(input.rating) ? input.rating : 0;
  return rating <= 0 && (input.comment ?? "").trim() === "";
}

/** Un 400 d'unicité porte `validation_not_unique` sur au moins un champ. */
function isUniqueConstraintError(err: unknown): boolean {
  const data = (err as { response?: { data?: unknown } } | null)?.response
    ?.data;
  if (!data || typeof data !== "object") return false;
  return Object.values(data as Record<string, unknown>).some(
    (field) =>
      (field as { code?: unknown } | null | undefined)?.code ===
      "validation_not_unique",
  );
}

function toRecipeStats(record: RecipeStatsResponse): RecipeStats {
  return {
    recipe: record.recipe,
    ratingCount: record.ratingCount ?? 0,
    ratingSum: record.ratingSum ?? 0,
    reviewCount: record.reviewCount ?? 0,
  };
}

// ===========================================================================
//  LECTURE
// ===========================================================================

/** Avis publics d'une recette, du plus récent au plus ancien. */
export async function listReviews(
  recipeId: string,
  page: number,
  perPage: number,
): Promise<ReviewPage> {
  const result = await pb
    .collection(REVIEWS_COLLECTION)
    .getList<RecipeReview>(page, perPage, {
      filter: pb.filter("recipe = {:recipe}", { recipe: recipeId }),
      sort: "-created",
      expand: "createdBy",
    });
  return {
    items: result.items,
    page: result.page,
    perPage: result.perPage,
    totalItems: result.totalItems,
    totalPages: result.totalPages,
  };
}

/**
 * Avis de l'utilisateur connecté sur une recette, ou `null`.
 *
 * Sans session, retourne `null` : un visiteur n'a pas d'avis personnel, ce
 * n'est pas une erreur. Le harnais n'implémente pas `getFirstListItem` — on
 * passe par `getList(1, 1)` pour rester sur la même porte que les tests.
 */
export async function getMyReview(
  recipeId: string,
): Promise<RecipeReview | null> {
  const userId = currentUserId();
  if (!userId) return null;

  const result = await pb
    .collection(REVIEWS_COLLECTION)
    .getList<RecipeReview>(1, 1, {
      filter: pb.filter("recipe = {:recipe} && createdBy = {:createdBy}", {
        recipe: recipeId,
        createdBy: userId,
      }),
    });
  return result.items[0] ?? null;
}

/** Tous les agrégats (lecture publique), pour le préchargement des badges. */
export async function listStats(): Promise<RecipeStats[]> {
  const records = await pb
    .collection(STATS_COLLECTION)
    .getFullList<RecipeStatsResponse>({
      sort: "recipe",
    });
  return records.map(toRecipeStats);
}

/** Agrégat d'une recette (lecture publique), ou `null` s'il n'existe pas. */
export async function getStats(recipeId: string): Promise<RecipeStats | null> {
  const result = await pb
    .collection(STATS_COLLECTION)
    .getList<RecipeStatsResponse>(1, 1, {
      filter: pb.filter("recipe = {:recipe}", { recipe: recipeId }),
    });
  const record = result.items[0];
  return record ? toRecipeStats(record) : null;
}

// ===========================================================================
//  ÉCRITURE
// ===========================================================================

/**
 * Crée ou met à jour l'avis de l'utilisateur connecté (upsert).
 *
 * Un avis vide est refusé avant tout appel réseau, en création comme en
 * édition. L'existence est lue d'abord (`getMyReview`) : un create ne peut
 * donc échouer sur l'index unique que par course avec une autre session ; il
 * est alors retenté en update sur l'avis découvert.
 *
 * @throws ReviewAuthRequiredError sans session, EmptyReviewError sur avis vide
 */
export async function saveReview(
  recipeId: string,
  input: ReviewInput,
): Promise<RecipeReview> {
  const userId = requireUserId();
  if (isEmptyReview(input)) throw new EmptyReviewError();

  const data: ReviewInput = {
    rating: input.rating,
    comment: input.comment,
  };

  const existing = await getMyReview(recipeId);
  if (existing) {
    return updateReview(existing.id, data);
  }

  try {
    return await pb.collection(REVIEWS_COLLECTION).create<RecipeReview>({
      recipe: recipeId,
      createdBy: userId,
      ...data,
    });
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
    const raced = await getMyReview(recipeId);
    if (!raced) throw err;
    return updateReview(raced.id, data);
  }
}

/** Seuls `rating` et `comment` sont modifiables (identité verrouillée). */
function updateReview(
  reviewId: string,
  data: ReviewInput,
): Promise<RecipeReview> {
  return pb.collection(REVIEWS_COLLECTION).update<RecipeReview>(reviewId, data);
}

/** Supprime un avis ; les règles serveur bornent qui en a le droit. */
export async function deleteReview(reviewId: string): Promise<void> {
  await pb.collection(REVIEWS_COLLECTION).delete(reviewId);
}
