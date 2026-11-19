/**
 * @vitest-environment jsdom
 */

/**
 * RecipeCard — badge « favori » display-only (docs/svelte-app-testing.md).
 * La carte est un lien : le badge ne porte aucun handler, seulement un
 * `role="img"` avec `title`/`aria-label`, et disparaît pour un visiteur.
 */

import { vi } from "vitest";

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
  navigate: vi.fn(),
}));
vi.mock("$lib/stores/RecipeStatsStore.svelte", () => ({
  recipeStatsStore: { get: () => undefined },
}));
// Chaîne d'imports de la carte (footer variantes) : stores dérivés mockés,
// le contrat favori ne les lit pas.
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: { recipesIndex: [] },
}));
vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => null },
}));
vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { favState } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return {
    globalState: {
      get isAuthenticated() {
        return favState.authenticated;
      },
      get userName() {
        return "Test User";
      },
      isDesktop: false,
    },
  };
});
vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { favState } from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import {
  makeRecipeIndexEntry,
  TEST_RECIPE_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import RecipeCard from "../RecipeCard.svelte";

const favoriteBadge = (target: HTMLElement) =>
  target.querySelector<HTMLElement>('[data-role="recipe-favorite"]');

describe("RecipeCard — badge favori", () => {
  beforeEach(() => {
    favState.isFavorite = false;
    favState.authenticated = true;
  });
  afterEach(() => cleanupSvelte());

  it("présent avec aria-label/title quand la recette est favorite", () => {
    favState.isFavorite = true;
    const target = mountSvelte(RecipeCard, {
      recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
    });

    const badge = favoriteBadge(target);
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute("role")).toBe("img");
    expect(badge?.getAttribute("aria-label")).toBe("Recette dans mes favoris");
    expect(badge?.getAttribute("title")).toBe("Dans mes favoris");
  });

  it("absent pour une recette non favorite ou un visiteur", () => {
    const target = mountSvelte(RecipeCard, {
      recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
    });
    expect(favoriteBadge(target)).toBeNull();
    cleanupSvelte();

    favState.isFavorite = true;
    favState.authenticated = false;
    const visitorTarget = mountSvelte(RecipeCard, {
      recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
    });
    expect(favoriteBadge(visitorTarget)).toBeNull();
  });

  it("suit le store sans remontage", () => {
    const target = mountSvelte(RecipeCard, {
      recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
    });
    expect(favoriteBadge(target)).toBeNull();

    favState.isFavorite = true;
    flushSync();

    expect(favoriteBadge(target)).not.toBeNull();
  });
});
