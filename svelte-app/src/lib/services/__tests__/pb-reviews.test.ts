/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-reviews` — contrat de la couche d'accès aux avis et agrégats.
 *
 * Faux client PocketBase : aucun réseau. Le stub ne simule pas les règles API
 * (la règle create est ici respectée par le service, qui envoie `createdBy`),
 * n'applique l'unicité que par `defineUniqueIndexes`, ignore `expand` et ne
 * fournit pas `getFirstListItem` — le service passe donc par `getList(1, 1)`.
 *
 * Contrats épinglés : pagination publique triée `-created`, « mon avis » filtré
 * sur l'identité, upsert (create explicite / update borné aux champs
 * modifiables), retry sur conflit d'unicité, refus d'un avis vide, erreur
 * typée sans session, lectures publiques des stats.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  currentFakePb,
  pbDate,
  type FakePocketBase,
} from "../../stores/__tests__/harness/stub-pb";
import {
  makeRecipeReviewRecord,
  makeRecipeStatsRecord,
  TEST_RECIPE_ID,
  TEST_RECIPE2_ID,
  TEST_USER_ID,
  T0,
  T1,
} from "../../stores/__tests__/harness/fixtures";
import { db } from "$lib/db-sync/pb-sync";
import {
  deleteReview,
  EmptyReviewError,
  getMyReview,
  getStats,
  listReviews,
  listStats,
  ReviewAuthRequiredError,
  saveReview,
} from "$lib/services/pb-reviews";

const OTHER_USER_ID = "t12user00000002";

function signIn(userId = TEST_USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId };
}

function signOut(): void {
  const fake = currentFakePb();
  fake.authStore.token = "";
  fake.authStore.isValid = false;
  fake.authStore.record = null;
}

/**
 * Wrappe la porte `collection("recipe_reviews")` pour espionner un appel sans
 * changer le comportement du stub.
 */
function trackReviewWrites(fake: FakePocketBase): {
  calls: Array<
    | { op: "create"; data: Record<string, unknown> }
    | { op: "update"; id: string; data: Record<string, unknown> }
  >;
  restore(): void;
} {
  const original = fake.collection.bind(fake);
  const calls: Array<
    | { op: "create"; data: Record<string, unknown> }
    | { op: "update"; id: string; data: Record<string, unknown> }
  > = [];

  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    if (name !== "recipe_reviews") return api;
    return {
      ...api,
      create: (data: Record<string, unknown>) => {
        calls.push({ op: "create", data });
        return api.create(data);
      },
      update: (id: string, data: Record<string, unknown>) => {
        calls.push({ op: "update", id, data });
        return api.update(id, data);
      },
    };
  });

  return {
    calls,
    restore: () => {
      vi.restoreAllMocks();
    },
  };
}

describe("pb-reviews — lecture", () => {
  beforeEach(() => {
    const fake = currentFakePb();
    fake.reset();
    vi.restoreAllMocks();
    fake.defineUniqueIndexes({
      recipe_reviews: [["recipe", "createdBy"]],
    });
    signIn();
  });

  it("listReviews : filtre la recette, trie -created et pagine", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      makeRecipeReviewRecord({
        id: "t12review000001",
        created: pbDate(T0),
        rating: 2,
      }),
      makeRecipeReviewRecord({
        id: "t12review000002",
        created: pbDate(T1),
        rating: 5,
      }),
      makeRecipeReviewRecord({
        id: "t12review000003",
        recipe: TEST_RECIPE2_ID,
        created: pbDate(T1),
      }),
    ]);

    const first = await listReviews(TEST_RECIPE_ID, 1, 1);
    expect(first.items.map((r) => r.id)).toEqual(["t12review000002"]);
    expect(first.totalItems).toBe(2);
    expect(first.totalPages).toBe(2);

    const second = await listReviews(TEST_RECIPE_ID, 2, 1);
    expect(second.items.map((r) => r.id)).toEqual(["t12review000001"]);
    expect(second.totalItems).toBe(2);
  });

  it("getMyReview : ne renvoie que l'avis de l'identité courante", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      makeRecipeReviewRecord({
        id: "t12review000001",
        createdBy: OTHER_USER_ID,
        authorName: "Autre",
      }),
      makeRecipeReviewRecord({
        id: "t12review000002",
        createdBy: TEST_USER_ID,
        authorName: "Moi",
      }),
      makeRecipeReviewRecord({
        id: "t12review000003",
        recipe: TEST_RECIPE2_ID,
        createdBy: TEST_USER_ID,
      }),
    ]);

    const mine = await getMyReview(TEST_RECIPE_ID);
    expect(mine?.id).toBe("t12review000002");
  });

  it("getMyReview : null quand l'utilisateur n'a pas d'avis, ou sans session", async () => {
    expect(await getMyReview(TEST_RECIPE_ID)).toBeNull();

    signOut();
    await expect(getMyReview(TEST_RECIPE_ID)).resolves.toBeNull();
  });

  it("listStats et getStats : lecture publique normalisée", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_stats", [
      makeRecipeStatsRecord({
        id: "t12stats0000001",
        recipe: TEST_RECIPE_ID,
        ratingCount: 2,
        ratingSum: 9,
        reviewCount: 3,
      }),
      makeRecipeStatsRecord({
        id: "t12stats0000002",
        recipe: TEST_RECIPE2_ID,
        ratingCount: undefined,
        ratingSum: undefined,
        reviewCount: undefined,
      }),
    ]);

    await expect(listStats()).resolves.toEqual([
      {
        recipe: TEST_RECIPE_ID,
        ratingCount: 2,
        ratingSum: 9,
        reviewCount: 3,
      },
      {
        recipe: TEST_RECIPE2_ID,
        ratingCount: 0,
        ratingSum: 0,
        reviewCount: 0,
      },
    ]);

    await expect(getStats(TEST_RECIPE_ID)).resolves.toEqual({
      recipe: TEST_RECIPE_ID,
      ratingCount: 2,
      ratingSum: 9,
      reviewCount: 3,
    });
    await expect(getStats("t12recipe000099")).resolves.toBeNull();
  });
});

describe("pb-reviews — écriture", () => {
  beforeEach(() => {
    const fake = currentFakePb();
    fake.reset();
    vi.restoreAllMocks();
    fake.defineUniqueIndexes({
      recipe_reviews: [["recipe", "createdBy"]],
    });
    signIn();
  });

  it("saveReview : sans session, erreur typée et aucune écriture", async () => {
    signOut();

    await expect(
      saveReview(TEST_RECIPE_ID, { rating: 3, comment: "Bien" }),
    ).rejects.toBeInstanceOf(ReviewAuthRequiredError);
    expect(currentFakePb().records("recipe_reviews")).toHaveLength(0);
  });

  it("saveReview : refuse un avis vide en création comme en édition", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [makeRecipeReviewRecord()]);

    await expect(
      saveReview(TEST_RECIPE_ID, { rating: 0, comment: "" }),
    ).rejects.toBeInstanceOf(EmptyReviewError);
    await expect(
      saveReview(TEST_RECIPE_ID, { rating: 0, comment: "   " }),
    ).rejects.toBeInstanceOf(EmptyReviewError);

    // Un avis existant ne peut pas être vidé par édition.
    expect(fake.records("recipe_reviews")[0]!.comment).toBe("Très bon");
  });

  it("saveReview : création avec recipe et createdBy explicites", async () => {
    const fake = currentFakePb();
    const tracked = trackReviewWrites(fake);

    const saved = await saveReview(TEST_RECIPE_ID, {
      rating: 3,
      comment: "Bien",
    });

    expect(saved).toMatchObject({
      recipe: TEST_RECIPE_ID,
      createdBy: TEST_USER_ID,
      rating: 3,
      comment: "Bien",
    });
    expect(tracked.calls).toHaveLength(1);
    expect(tracked.calls[0]).toEqual({
      op: "create",
      data: {
        recipe: TEST_RECIPE_ID,
        createdBy: TEST_USER_ID,
        rating: 3,
        comment: "Bien",
      },
    });
  });

  it("saveReview : un avis avec note mais sans commentaire est accepté", async () => {
    const saved = await saveReview(TEST_RECIPE_ID, {
      rating: 4,
      comment: "",
    });

    expect(saved.rating).toBe(4);
    expect(saved.comment).toBe("");
  });

  it("saveReview : update borné à rating et comment, identité préservée", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      makeRecipeReviewRecord({
        authorName: "Alice",
        rating: 2,
        comment: "Bof",
      }),
    ]);
    const tracked = trackReviewWrites(fake);

    const saved = await saveReview(TEST_RECIPE_ID, {
      rating: 5,
      comment: "Excellent",
    });

    expect(tracked.calls).toEqual([
      {
        op: "update",
        id: "t12review000001",
        data: { rating: 5, comment: "Excellent" },
      },
    ]);
    expect(saved).toMatchObject({
      id: "t12review000001",
      recipe: TEST_RECIPE_ID,
      createdBy: TEST_USER_ID,
      authorName: "Alice",
      rating: 5,
      comment: "Excellent",
    });
  });

  it("saveReview : course create/create → retente en update sur l'avis trouvé", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      makeRecipeReviewRecord({ rating: 2, comment: "Bof" }),
    ]);

    // Simule la course : la première lecture « mon avis » rate la ligne que
    // l'autre session vient de créer — le create part donc en conflit.
    const original = fake.collection.bind(fake);
    let hidden = false;
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "recipe_reviews") return api;
      return {
        ...api,
        getList: (
          page = 1,
          perPage = 30,
          options?: { filter?: string; sort?: string },
        ) => {
          if (!hidden && options?.filter?.includes("createdBy")) {
            hidden = true;
            return Promise.resolve({
              page,
              perPage,
              totalItems: 0,
              totalPages: 1,
              items: [],
            });
          }
          return api.getList(page, perPage, options);
        },
      };
    });

    const saved = await saveReview(TEST_RECIPE_ID, {
      rating: 4,
      comment: "Finalement bon",
    });

    expect(hidden).toBe(true);
    expect(saved).toMatchObject({
      id: "t12review000001",
      rating: 4,
      comment: "Finalement bon",
    });
    expect(fake.records("recipe_reviews")).toHaveLength(1);
  });

  it("deleteReview : retire l'avis ciblé", async () => {
    const fake = currentFakePb();
    fake.seed("recipe_reviews", [
      makeRecipeReviewRecord({ id: "t12review000001" }),
      makeRecipeReviewRecord({
        id: "t12review000002",
        createdBy: OTHER_USER_ID,
      }),
    ]);

    await deleteReview("t12review000001");

    expect(fake.records("recipe_reviews").map((r) => r.id)).toEqual([
      "t12review000002",
    ]);
  });

  it("n'écrit aucune table Dexie (avis et stats restent hors sync)", async () => {
    const fake = currentFakePb();
    const tablesBefore = db.tables.map((table) => table.name).sort();

    fake.seed("recipe_stats", [makeRecipeStatsRecord()]);
    await listStats();
    await listReviews(TEST_RECIPE_ID, 1, 10);
    await saveReview(TEST_RECIPE_ID, { rating: 4, comment: "Bon" });

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect(tablesBefore).not.toContain("recipeReviews");
    expect(tablesBefore).not.toContain("recipeStats");
    expect("recipeReviews" in db).toBe(false);
    expect("recipeStats" in db).toBe(false);
  });
});
