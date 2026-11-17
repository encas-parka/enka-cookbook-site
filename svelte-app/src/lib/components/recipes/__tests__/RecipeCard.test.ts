/**
 * @vitest-environment jsdom
 */

/**
 * RecipeCard — badge de note sur les cartes de la liste (docs/svelte-app-testing.md, D).
 *
 * Seam : vrai composant + vrai RecipeStatsStore sur transport factice. Le
 * point de réactivité du run est joué tel quel : la carte est montée avant
 * tout chargement, puis le store charge — le badge doit apparaître sans
 * remontage, et suivre `refresh` (SvelteMap + `$derived`).
 *
 * Contrats épinglés : aucun badge sans agrégat ni avec `ratingCount = 0` ;
 * moyenne à une décimale en virgule française ; nombre de notes affiché avec
 * la moyenne. La carte ne déclenche jamais le fetch (c'est la page qui le
 * fait), et les assertions portent sur le texte, jamais sur le CSS.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "Test User",
    userId: "t12user00000001",
    isAuthenticated: true,
    isDesktop: false,
  },
}));

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import {
  makeRecipeIndexEntry,
  makeRecipeStatsRecord,
  TEST_RECIPE_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
import RecipeCard from "../RecipeCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function mountCard() {
  return mountSvelte(RecipeCard, {
    recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
  });
}

function ratingBadge(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="recipe-rating"]');
}

function seedStats(ratingCount: number, ratingSum: number): void {
  currentFakePb().seed("recipe_stats", [
    makeRecipeStatsRecord({ recipe: TEST_RECIPE_ID, ratingCount, ratingSum }),
  ]);
}

describe("RecipeCard — badge de note", () => {
  beforeEach(async () => {
    await resetTestState({ stores: [recipeStatsStore], toast: false });
  });

  afterEach(() => cleanupSvelte());

  it("sans agrégat connu, aucun badge et aucun fetch déclenché par la carte", () => {
    const target = mountCard();

    expect(ratingBadge(target)).toBeNull();
    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(0);
  });

  it("ratingCount = 0 : pas de badge même avec une ligne d'agrégat", async () => {
    seedStats(0, 0);
    await recipeStatsStore.ensureLoaded();

    const target = mountCard();

    expect(ratingBadge(target)).toBeNull();
  });

  it("moyenne à une décimale, virgule française, nombre de notes", async () => {
    seedStats(2, 9);
    await recipeStatsStore.ensureLoaded();

    const badge = ratingBadge(mountCard());

    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("4,5");
    expect(badge?.textContent).toContain("(2)");
  });

  it("le badge apparaît quand le store charge après le premier rendu, puis suit `refresh`", async () => {
    const target = mountCard();
    expect(ratingBadge(target)).toBeNull();

    seedStats(2, 9);
    await recipeStatsStore.ensureLoaded();
    flushSync();

    expect(ratingBadge(target)?.textContent).toContain("4,5");

    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        recipe: TEST_RECIPE_ID,
        ratingCount: 3,
        ratingSum: 13,
        reviewCount: 4,
      }),
    );
    await recipeStatsStore.refresh(TEST_RECIPE_ID);
    flushSync();

    expect(ratingBadge(target)?.textContent).toContain("4,3");
    expect(ratingBadge(target)?.textContent).toContain("(3)");
  });
});
