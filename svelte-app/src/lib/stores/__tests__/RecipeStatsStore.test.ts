/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeStatsStore — cache mémoire des agrégats, sans Dexie.
 *
 * Contrats épinglés : un chargement complet pour deux consommateurs
 * concurrents, TTL court, `refresh` d'une seule recette après écriture,
 * erreur de lecture affichable sans exception, et aucune table locale.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import {
  makeRecipeStatsRecord,
  TEST_RECIPE_ID,
  TEST_RECIPE2_ID,
} from "./harness/fixtures";
import { db } from "$lib/db-sync/pb-sync";
import {
  recipeStatsStore,
  STATS_CACHE_TTL_MS,
} from "$lib/stores/RecipeStatsStore.svelte";

const NOW_MS = Date.parse("2026-06-08T10:00:00.000Z");

function seedStats(): void {
  currentFakePb().seed("recipe_stats", [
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
      ratingCount: 0,
      ratingSum: 0,
      reviewCount: 2,
    }),
  ]);
}

describe("RecipeStatsStore — chargement et partage", () => {
  beforeEach(() => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    recipeStatsStore.softReset();
  });

  it("ensureLoaded : une passe, tous les agrégats normalisés", async () => {
    seedStats();

    await recipeStatsStore.ensureLoaded();

    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(1);
    expect(recipeStatsStore.get(TEST_RECIPE_ID)).toEqual({
      recipe: TEST_RECIPE_ID,
      ratingCount: 2,
      ratingSum: 9,
      reviewCount: 3,
    });
    expect(recipeStatsStore.get(TEST_RECIPE2_ID)).toEqual({
      recipe: TEST_RECIPE2_ID,
      ratingCount: 0,
      ratingSum: 0,
      reviewCount: 2,
    });
    expect(recipeStatsStore.loading).toBe(false);
    expect(recipeStatsStore.error).toBeNull();
  });

  it("deux consommateurs concurrents partagent un seul fetch", async () => {
    seedStats();

    await Promise.all([
      recipeStatsStore.ensureLoaded(),
      recipeStatsStore.ensureLoaded(),
    ]);

    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(1);
  });

  it("loading suit la passe en vol", async () => {
    seedStats();
    const gate = currentFakePb().deferFetch("recipe_stats");

    const pending = recipeStatsStore.ensureLoaded();
    expect(recipeStatsStore.loading).toBe(true);

    gate.release();
    await pending;
    expect(recipeStatsStore.loading).toBe(false);
  });

  it("get : undefined avant chargement, valeur après", async () => {
    expect(recipeStatsStore.get(TEST_RECIPE_ID)).toBeUndefined();

    seedStats();
    await recipeStatsStore.ensureLoaded();

    expect(recipeStatsStore.get(TEST_RECIPE_ID)?.ratingCount).toBe(2);
  });
});

describe("RecipeStatsStore — TTL et rafraîchissement", () => {
  beforeEach(() => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    recipeStatsStore.softReset();
  });

  it("dans le TTL, ensureLoaded ne refetche pas ; après, il refetche", async () => {
    seedStats();
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await recipeStatsStore.ensureLoaded();
    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(1);

    // Le serveur change sans invalider le TTL : la valeur en cache reste.
    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        id: "t12stats0000001",
        recipe: TEST_RECIPE_ID,
        ratingCount: 4,
        ratingSum: 18,
        reviewCount: 5,
      }),
    );
    await recipeStatsStore.ensureLoaded();
    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(1);
    expect(recipeStatsStore.get(TEST_RECIPE_ID)?.ratingCount).toBe(2);

    now.mockReturnValue(NOW_MS + STATS_CACHE_TTL_MS + 1);
    await recipeStatsStore.ensureLoaded();

    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(2);
    expect(recipeStatsStore.get(TEST_RECIPE_ID)?.ratingCount).toBe(4);
  });

  it("refresh : met à jour la seule recette visée", async () => {
    seedStats();
    await recipeStatsStore.ensureLoaded();

    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        id: "t12stats0000001",
        recipe: TEST_RECIPE_ID,
        ratingCount: 3,
        ratingSum: 12,
        reviewCount: 4,
      }),
    );

    await recipeStatsStore.refresh(TEST_RECIPE_ID);

    expect(recipeStatsStore.get(TEST_RECIPE_ID)).toEqual({
      recipe: TEST_RECIPE_ID,
      ratingCount: 3,
      ratingSum: 12,
      reviewCount: 4,
    });
    expect(recipeStatsStore.get(TEST_RECIPE2_ID)?.reviewCount).toBe(2);
  });

  it("refresh : une projection disparue sort de la map", async () => {
    seedStats();
    await recipeStatsStore.ensureLoaded();

    currentFakePb().seed("recipe_stats", [
      makeRecipeStatsRecord({
        id: "t12stats0000002",
        recipe: TEST_RECIPE2_ID,
      }),
    ]);
    await recipeStatsStore.refresh(TEST_RECIPE_ID);

    expect(recipeStatsStore.get(TEST_RECIPE_ID)).toBeUndefined();
  });
});

describe("RecipeStatsStore — erreurs de lecture et absence de Dexie", () => {
  beforeEach(() => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    recipeStatsStore.softReset();
  });

  it("un échec de transport est un état affichable, sans exception", async () => {
    seedStats();
    currentFakePb().failNextFetch(
      "recipe_stats",
      new TypeError("réseau indisponible"),
    );

    await expect(recipeStatsStore.ensureLoaded()).resolves.toBeUndefined();

    expect(recipeStatsStore.error).toContain("réseau indisponible");
    expect(recipeStatsStore.loading).toBe(false);
    expect(recipeStatsStore.get(TEST_RECIPE_ID)).toBeUndefined();

    // Sans chargement réussi, la passe suivante retente et referme l'erreur.
    await recipeStatsStore.ensureLoaded();
    expect(recipeStatsStore.error).toBeNull();
    expect(recipeStatsStore.get(TEST_RECIPE_ID)?.ratingCount).toBe(2);
  });

  it("aucune table Dexie : les stats restent en mémoire", async () => {
    const tablesBefore = db.tables.map((table) => table.name).sort();
    seedStats();

    await recipeStatsStore.ensureLoaded();
    await recipeStatsStore.refresh(TEST_RECIPE_ID);

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect(tablesBefore).not.toContain("recipeStats");
    expect("recipeStats" in db).toBe(false);
  });
});
