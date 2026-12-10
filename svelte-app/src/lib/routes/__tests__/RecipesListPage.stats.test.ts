/**
 * @vitest-environment happy-dom
 */

/**
 * RecipesListPage — préchargement des agrégats au montage.
 *
 * Seam : page réelle, stores de données doublés (catalogue vide, donc aucun
 * enfant de carte monté) et store de stats observé. L'assertion porte sur
 * l'appel unique à `ensureLoaded()` : le badge lui-même est couvert par
 * `RecipeCard.test.ts`, et la page ne doit ni refetcher en boucle ni dépendre
 * d'un rendu de carte pour charger les notes.
 */

const ensureLoadedMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock("$lib/router", () => ({
  route: { pathname: "/recipe" },
  searchParams: new URLSearchParams(),
  navigate: vi.fn(),
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: null,
    userId: null,
    isAuthenticated: false,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    count: 0,
    syncFailed: false,
    loading: false,
    retry: vi.fn(),
    getAllRecipes: () => [],
  },
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: {
    isInitialized: true,
    ingredientNames: [],
    initialize: vi.fn(),
  },
}));

vi.mock("$lib/stores/RecipeStatsStore.svelte", () => ({
  recipeStatsStore: {
    ensureLoaded: ensureLoadedMock,
    get: () => undefined,
    error: null,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import RecipesListPage from "../RecipesListPage.svelte";

describe("RecipesListPage — agrégats de notes", () => {
  beforeEach(() => {
    ensureLoadedMock.mockClear();
  });

  afterEach(() => cleanupSvelte());

  it("appelle `ensureLoaded` une fois au montage, sans refetch ensuite", async () => {
    mountSvelte(RecipesListPage);
    flushSync();

    expect(ensureLoadedMock).toHaveBeenCalledTimes(1);

    await waitForTick(5);
    flushSync();

    expect(ensureLoadedMock).toHaveBeenCalledTimes(1);
  });
});
