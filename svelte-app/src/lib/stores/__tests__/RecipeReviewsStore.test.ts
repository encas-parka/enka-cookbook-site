/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeReviewsStore — cache des avis par recette, mémoire seule.
 *
 * Contrats épinglés : pagination « Voir plus » sans doublon, TTL court,
 * upsert local sans refetch, suppression, avis personnel recalculé au
 * changement d'identité tandis que la liste publique survit au logout,
 * erreurs de lecture affichables et d'écriture relancées. Aucune table Dexie.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate, type FakePocketBase } from "./harness/stub-pb";
import { deferNextUpdate } from "./harness/defer-update";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeRecipeReviewRecord,
  TEST_RECIPE_ID,
  TEST_USER_ID,
} from "./harness/fixtures";
import type { RecipeReviewsRecord } from "$lib/types/pb-generated";
import { db } from "$lib/db-sync/pb-sync";
import { EmptyReviewError } from "$lib/services/pb-reviews";
import {
  recipeReviewsStore,
  REVIEWS_CACHE_TTL_MS,
  REVIEWS_PAGE_SIZE,
} from "$lib/stores/RecipeReviewsStore.svelte";

const OTHER_USER_ID = "t12user00000002";
const THIRD_USER_ID = "t12user00000003";
const NOW_MS = Date.parse("2026-06-08T10:00:00.000Z");

/** Avis déterministe : `index` pilote l'id et la date (tri `-created`). */
function reviewRecord(
  index: number,
  overrides: Partial<RecipeReviewsRecord> = {},
): RecipeReviewsRecord {
  return makeRecipeReviewRecord({
    id: `t12review0000${String(index).padStart(2, "0")}`,
    created: pbDate(new Date(Date.UTC(2026, 5, 8, 10, index))),
    createdBy: THIRD_USER_ID,
    authorName: `Auteur ${index}`,
    rating: (index % 5) + 1,
    comment: `Avis ${index}`,
    ...overrides,
  });
}

function signIn(userId = TEST_USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId };
}

function seedReviews(count: number): void {
  const records = Array.from({ length: count }, (_, i) => reviewRecord(i + 1));
  currentFakePb().seed("recipe_reviews", records);
}

/** Fait rejeter la prochaine lecture de la collection d'avis. */
function rejectNextReviewList(fake: FakePocketBase): void {
  const original = fake.collection.bind(fake);
  let rejected = false;
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    if (name !== "recipe_reviews" || rejected) return api;
    rejected = true;
    return {
      ...api,
      getList: () => Promise.reject(new TypeError("réseau indisponible")),
    };
  });
}

describe("RecipeReviewsStore — pagination et cache", () => {
  beforeEach(() => {
    const fake = currentFakePb();
    fake.reset();
    vi.restoreAllMocks();
    fake.defineUniqueIndexes({
      recipe_reviews: [["recipe", "createdBy"]],
    });
    recipeReviewsStore.softReset();
    signIn();
    recipeReviewsStore.setIdentity(TEST_USER_ID);
  });

  it("load : première page puis « Voir plus » sans doublon", async () => {
    seedReviews(12);

    await recipeReviewsStore.load(TEST_RECIPE_ID);

    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(
      REVIEWS_PAGE_SIZE,
    );
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)[0]?.id).toBe(
      reviewRecord(12).id,
    );
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(12);
    expect(recipeReviewsStore.totalPages(TEST_RECIPE_ID)).toBe(2);
    expect(recipeReviewsStore.hasMore(TEST_RECIPE_ID)).toBe(true);
    expect(recipeReviewsStore.nextPage(TEST_RECIPE_ID)).toBe(2);

    await recipeReviewsStore.load(TEST_RECIPE_ID, 2);

    const ids = recipeReviewsStore
      .reviews(TEST_RECIPE_ID)
      .map((review) => review.id);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
    expect(recipeReviewsStore.hasMore(TEST_RECIPE_ID)).toBe(false);
  });

  it("dans le TTL, la page chargée n'est pas refetchée ; après, oui", async () => {
    seedReviews(12);
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await recipeReviewsStore.load(TEST_RECIPE_ID);
    await recipeReviewsStore.load(TEST_RECIPE_ID, 2);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(12);

    // Le serveur gagne un avis : le cache frais ne doit pas le voir.
    currentFakePb().putRecord("recipe_reviews", reviewRecord(13));
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    await recipeReviewsStore.load(TEST_RECIPE_ID, 2);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(12);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(12);

    now.mockReturnValue(NOW_MS + REVIEWS_CACHE_TTL_MS + 1);
    await recipeReviewsStore.load(TEST_RECIPE_ID);

    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(
      REVIEWS_PAGE_SIZE,
    );
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(13);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)[0]?.id).toBe(
      reviewRecord(13).id,
    );
  });

  it("un changement d'identité recharge « mon avis » sans refetcher la liste", async () => {
    seedReviews(12);
    currentFakePb().putRecord(
      "recipe_reviews",
      reviewRecord(20, { createdBy: TEST_USER_ID, authorName: "Moi A" }),
    );

    await recipeReviewsStore.load(TEST_RECIPE_ID);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.authorName).toBe(
      "Moi A",
    );

    // B a son propre avis, plus récent : un refetch de la liste le verrait.
    currentFakePb().putRecord(
      "recipe_reviews",
      reviewRecord(21, { createdBy: OTHER_USER_ID, authorName: "Moi B" }),
    );
    signIn(OTHER_USER_ID);
    recipeReviewsStore.setIdentity(OTHER_USER_ID);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();

    await recipeReviewsStore.load(TEST_RECIPE_ID);

    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.authorName).toBe(
      "Moi B",
    );
    // La liste publique n'a pas bougé : page 1 fraîche, pas de refetch.
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(13);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(10);
  });

  it("clearIdentity : la liste publique survit, l'avis personnel disparaît", async () => {
    seedReviews(3);
    currentFakePb().putRecord(
      "recipe_reviews",
      reviewRecord(4, { createdBy: TEST_USER_ID }),
    );
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).not.toBeNull();

    recipeReviewsStore.clearIdentity();

    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(4);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(4);
  });

  it("un échec de lecture est un état affichable, sans exception", async () => {
    const fake = currentFakePb();
    seedReviews(3);
    rejectNextReviewList(fake);

    await expect(
      recipeReviewsStore.load(TEST_RECIPE_ID),
    ).resolves.toBeUndefined();

    expect(recipeReviewsStore.readError).toContain("réseau indisponible");
    expect(recipeReviewsStore.writeError).toBeNull();
    expect(recipeReviewsStore.loading).toBe(false);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toEqual([]);
  });
});

describe("RecipeReviewsStore — écriture", () => {
  beforeEach(() => {
    const fake = currentFakePb();
    fake.reset();
    vi.restoreAllMocks();
    fake.defineUniqueIndexes({
      recipe_reviews: [["recipe", "createdBy"]],
    });
    recipeReviewsStore.softReset();
    signIn();
    recipeReviewsStore.setIdentity(TEST_USER_ID);
  });

  it("save : création locale en tête, total et avis personnel à jour", async () => {
    seedReviews(2);
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(2);

    const saved = await recipeReviewsStore.save(TEST_RECIPE_ID, {
      rating: 5,
      comment: "Super",
    });

    expect(saved.createdBy).toBe(TEST_USER_ID);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.id).toBe(saved.id);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(3);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)[0]?.id).toBe(saved.id);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(3);
  });

  it("save : une édition remplace la ligne sans changer le total", async () => {
    currentFakePb().seed("recipe_reviews", [
      reviewRecord(5, {
        createdBy: TEST_USER_ID,
        authorName: "Moi",
        rating: 2,
        comment: "Bof",
      }),
    ]);
    await recipeReviewsStore.load(TEST_RECIPE_ID);

    const saved = await recipeReviewsStore.save(TEST_RECIPE_ID, {
      rating: 4,
      comment: "Meilleur",
    });

    expect(saved.id).toBe(reviewRecord(5).id);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(1);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)[0]?.rating).toBe(4);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(1);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.comment).toBe(
      "Meilleur",
    );
  });

  it("save : un avis vide est refusé et n'écrit rien", async () => {
    const fake = currentFakePb();
    seedReviews(1);
    await recipeReviewsStore.load(TEST_RECIPE_ID);

    await expect(
      recipeReviewsStore.save(TEST_RECIPE_ID, { rating: 0, comment: "  " }),
    ).rejects.toBeInstanceOf(EmptyReviewError);

    expect(recipeReviewsStore.writeError).not.toBeNull();
    expect(recipeReviewsStore.readError).toBeNull();
    expect(fake.records("recipe_reviews")).toHaveLength(1);
  });

  it("remove : retire l'avis du serveur, de la liste et de « mon avis »", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      reviewRecord(5, { createdBy: TEST_USER_ID }),
      reviewRecord(6),
    ]);
    await recipeReviewsStore.load(TEST_RECIPE_ID);

    const mine = recipeReviewsStore.myReview(TEST_RECIPE_ID)!;
    await recipeReviewsStore.remove(TEST_RECIPE_ID, mine.id);

    expect(fake.records("recipe_reviews").map((r) => r.id)).toEqual([
      reviewRecord(6).id,
    ]);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(1);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(1);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();
  });

  it("un échec d'écriture sur liste vide pose writeError seul", async () => {
    const fake = currentFakePb();
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toEqual([]);
    expect(recipeReviewsStore.readError).toBeNull();

    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "recipe_reviews") return api;
      return {
        ...api,
        create: () => Promise.reject(new TypeError("réseau indisponible")),
        getList: () => api.getList(),
      };
    });

    await expect(
      recipeReviewsStore.save(TEST_RECIPE_ID, { rating: 5, comment: "Top" }),
    ).rejects.toThrow("réseau indisponible");

    expect(recipeReviewsStore.writeError).toContain("réseau indisponible");
    // Une liste vide sans échec de lecture ne doit pas être présentée comme
    // indisponible : le canal d'écriture est distinct.
    expect(recipeReviewsStore.readError).toBeNull();
    expect(recipeReviewsStore.loading).toBe(false);
  });

  it("une écriture différée ne pose pas l'avis de l'ancien compte sur la nouvelle identité", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      reviewRecord(5, { createdBy: TEST_USER_ID, comment: "Avant" }),
    ]);
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.comment).toBe("Avant");

    const held = deferNextUpdate(fake, "recipe_reviews");
    try {
      const pending = recipeReviewsStore.save(TEST_RECIPE_ID, {
        rating: 3,
        comment: "Après",
      });
      await waitForCondition(
        () => held.payload !== undefined,
        "l'update atteint le transport",
      );

      signIn(OTHER_USER_ID);
      recipeReviewsStore.setIdentity(OTHER_USER_ID);
      expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();

      held.release();
      await pending;
    } finally {
      held.restore();
    }

    // L'avis de l'ancien compte n'est pas devenu « mon avis » du nouveau.
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();
    // Le cache public reste à jour : la ligne éditée est visible.
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)[0]?.comment).toBe(
      "Après",
    );
  });

  it("compteurs exacts quand « mon avis » est hors de la page chargée", async () => {
    const fake = currentFakePb();
    const mine = reviewRecord(0, {
      createdBy: TEST_USER_ID,
      comment: "Ancien",
    });
    fake.seed("recipe_reviews", [
      mine,
      ...Array.from({ length: 12 }, (_, i) => reviewRecord(i + 1)),
    ]);
    await recipeReviewsStore.load(TEST_RECIPE_ID);

    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.id).toBe(mine.id);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(
      REVIEWS_PAGE_SIZE,
    );
    expect(
      recipeReviewsStore.reviews(TEST_RECIPE_ID).some((r) => r.id === mine.id),
    ).toBe(false);
    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(13);

    // L'avis personnel existe déjà (hors page) : l'édition ne crée pas de
    // ligne dans la page et n'incrémente pas le total.
    await recipeReviewsStore.save(TEST_RECIPE_ID, {
      rating: 5,
      comment: "Ancien modifié",
    });

    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(13);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(
      REVIEWS_PAGE_SIZE,
    );
    expect(
      recipeReviewsStore.reviews(TEST_RECIPE_ID).some((r) => r.id === mine.id),
    ).toBe(false);
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)?.comment).toBe(
      "Ancien modifié",
    );

    // La suppression acceptée décrémente le total même hors page.
    await recipeReviewsStore.remove(TEST_RECIPE_ID, mine.id);

    expect(recipeReviewsStore.totalItems(TEST_RECIPE_ID)).toBe(12);
    expect(recipeReviewsStore.reviews(TEST_RECIPE_ID)).toHaveLength(
      REVIEWS_PAGE_SIZE,
    );
    expect(recipeReviewsStore.myReview(TEST_RECIPE_ID)).toBeNull();
  });

  it("aucune table Dexie : les avis restent en mémoire", async () => {
    const tablesBefore = db.tables.map((table) => table.name).sort();
    seedReviews(2);
    await recipeReviewsStore.load(TEST_RECIPE_ID);
    await recipeReviewsStore.save(TEST_RECIPE_ID, {
      rating: 3,
      comment: "Correct",
    });

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect(tablesBefore).not.toContain("recipeReviews");
    expect("recipeReviews" in db).toBe(false);
  });
});
