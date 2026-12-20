/**
 * @vitest-environment happy-dom
 */

/**
 * Liste des recettes — filtre « favoris » (docs/svelte-app-testing.md).
 * La page réelle est montée avec un catalogue contrôlé et les cartes stubées :
 * les assertions portent sur l'intersection favoris × scope, sa persistance en
 * recherche fuzzy, le paramètre URL et le chip supprimable.
 */

import { vi } from "vitest";

const listHarness = vi.hoisted(() => ({
  params: new URLSearchParams(),
  pathname: "/recipe",
}));

vi.mock("$lib/router", () => ({
  get searchParams() {
    return listHarness.params;
  },
  get route() {
    return { pathname: listHarness.pathname, params: {} };
  },
  navigate: vi.fn(),
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { favState } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return {
    globalState: {
      get isAuthenticated() {
        return favState.authenticated;
      },
      get userId() {
        return "u1";
      },
      userName: "Test",
      isDesktop: true,
      isMobile: false,
    },
  };
});

vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    count: 3,
    syncFailed: false,
    loading: false,
    retry: vi.fn(),
    getAllRecipes: () => [
      {
        id: "r1",
        title: "Favori test",
        createdBy: "u1",
        draft: false,
        ingredients: [],
        categories: [],
      },
      {
        id: "r2",
        title: "Autre chose",
        createdBy: "u1",
        draft: false,
        ingredients: [],
        categories: [],
      },
      {
        id: "r3",
        title: "Favori test deux",
        createdBy: "u2",
        draft: false,
        ingredients: [],
        categories: [],
      },
    ],
  },
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: { isInitialized: true, ingredientNames: [] },
}));
vi.mock("$lib/stores/RecipeStatsStore.svelte", () => ({
  recipeStatsStore: {
    ensureLoaded: vi.fn(),
    get: () => undefined,
    error: null,
  },
}));
vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));
vi.mock("$lib/components/recipes/RecipeCard.svelte", async () => {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/RecipeCardStub.svelte");
  return { default: Stub };
});
vi.mock("$lib/components/recipes/RecipeFilters.svelte", async () => {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/RecipeFiltersStub.svelte");
  return { default: Stub };
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "@testing-library/user-event";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  favState,
  ensureFreshMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import RecipesListPage from "../RecipesListPage.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";

const lastNavConfig = () =>
  vi.mocked(navBarStore.setConfig).mock.lastCall?.[0] as
    { actions?: unknown } | undefined;

const renderedIds = (target: HTMLElement) =>
  [...target.querySelectorAll("[data-recipe]")].map((el) =>
    el.getAttribute("data-recipe"),
  );

const tabNames = (target: HTMLElement) =>
  [...target.querySelectorAll(".tab")].map((el) => el.textContent?.trim());

const activeTab = (target: HTMLElement) =>
  target.querySelector(".tab-active")?.textContent?.trim();

const favorisTab = (target: HTMLElement) =>
  [...target.querySelectorAll(".tab")].find(
    (el) => el.textContent?.trim() === "Favoris",
  );

describe("RecipesListPage — filtre favoris", () => {
  beforeEach(() => {
    listHarness.params = new URLSearchParams();
    listHarness.pathname = "/recipe";
    favState.authenticated = true;
    favState.isFavorite = false;
    favState.favoriteIds = ["r1", "r3"];
    ensureFreshMock.mockClear();
  });
  afterEach(() => cleanupSvelte());

  it("ne pose des actions que pour un compte — pas de barre vide en visiteur", () => {
    favState.authenticated = true;
    mountSvelte(RecipesListPage);
    flushSync();
    expect(typeof lastNavConfig()?.actions).toBe("function");

    cleanupSvelte();
    favState.authenticated = false;
    mountSvelte(RecipesListPage);
    flushSync();
    expect(lastNavConfig()?.actions).toBeUndefined();
  });

  it("favorites=1 filtre les cartes et rend un chip supprimable", () => {
    listHarness.params.set("favorites", "1");
    const target = mountSvelte(RecipesListPage);
    flushSync();

    expect(renderedIds(target)).toEqual(["r1", "r3"]);
    expect(activeTab(target)).toBe("Favoris");
    expect(target.textContent).toContain("Mes favoris");
  });

  it("le filtre reste actif en recherche fuzzy", () => {
    listHarness.params.set("favorites", "1");
    listHarness.params.set("q", "favori");
    const target = mountSvelte(RecipesListPage);
    flushSync();

    expect(renderedIds(target)).toEqual(["r1", "r3"]);
  });

  it("s'intersecte avec le scope « mes recettes »", () => {
    listHarness.pathname = "/recipe/my";
    listHarness.params.set("favorites", "1");
    const target = mountSvelte(RecipesListPage);
    flushSync();

    expect(target.querySelector('[aria-current="page"]')?.textContent).toBe(
      "Mes recettes",
    );
    expect(globalState.userId).toBe("u1");
    expect(renderedIds(target)).toEqual(["r1"]);
  });

  it("un visiteur ignore favorites=1 et n'appelle pas ensureFresh", () => {
    favState.authenticated = false;
    listHarness.params.set("favorites", "1");
    const target = mountSvelte(RecipesListPage);
    flushSync();

    expect(renderedIds(target)).toContain("r2");
    expect(ensureFreshMock).not.toHaveBeenCalled();
  });

  it("appelle ensureFresh une fois au montage pour un compte", () => {
    mountSvelte(RecipesListPage);
    flushSync();
    expect(ensureFreshMock).toHaveBeenCalledTimes(1);
  });

  it("rejet d'ensureFresh absorbé avec log, sans rejet non géré", async () => {
    const failure = new Error("session expirée");
    ensureFreshMock.mockRejectedValueOnce(failure);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      mountSvelte(RecipesListPage);
      flushSync();
      await waitForTick(2);

      expect(consoleError).toHaveBeenCalledWith(
        "[RecipesListPage] Rafraîchissement des favoris échoué:",
        failure,
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("affiche le tab Favoris pour un compte, pas pour un visiteur", () => {
    const withAccount = mountSvelte(RecipesListPage);
    flushSync();
    expect(tabNames(withAccount)).toContain("Favoris");
    cleanupSvelte();

    favState.authenticated = false;
    const visitor = mountSvelte(RecipesListPage);
    flushSync();
    expect(tabNames(visitor)).not.toContain("Favoris");
  });

  it("le tab Favoris active le filtre et écrit l'URL", async () => {
    const target = mountSvelte(RecipesListPage);
    flushSync();

    await userEvent.click(favorisTab(target) as HTMLElement);
    flushSync();
    // L'outro de la carte retirée se conclut en microtâches (stub animate du
    // harnais) : attendre avant de lire la liste rendue.
    await waitForTick(2);

    expect(activeTab(target)).toBe("Favoris");
    expect(renderedIds(target)).toEqual(["r1", "r3"]);
    expect(listHarness.params.get("favorites")).toBe("1");
  });

  it("le tab Favoris réinitialise le type actif (choix unique)", async () => {
    listHarness.params.set("type", "dessert");
    const target = mountSvelte(RecipesListPage);
    flushSync();
    expect(activeTab(target)).toBe("Desserts");

    await userEvent.click(favorisTab(target) as HTMLElement);
    flushSync();

    expect(activeTab(target)).toBe("Favoris");
    expect(listHarness.params.get("type")).toBeNull();
    expect(listHarness.params.get("favorites")).toBe("1");
    expect(renderedIds(target)).toEqual(["r1", "r3"]);
  });
});
