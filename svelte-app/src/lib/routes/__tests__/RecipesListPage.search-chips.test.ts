/**
 * @vitest-environment happy-dom
 */

/**
 * RecipesListPage — décision produit post-prototype : les chips de filtres
 * actifs disparaissent dès que la recherche atteint 2 caractères et reviennent
 * avec leur état d'origine en dessous du seuil. Le compteur hors barre, lui,
 * reste rendu avec son libellé courant.
 *
 * Seam : page réelle, catalogue vide (aucune carte à monter), stores doublés.
 * Le filtre `typeR=dessert` est injecté par l'URL simulée pour obtenir une chip
 * sans passer par le leftPanel : c'est la source d'état réelle de la page.
 */

const routerMock = vi.hoisted(() => ({
  searchParams: new URLSearchParams(),
}));

vi.mock("$lib/router", () => ({
  route: { pathname: "/recipe" },
  searchParams: routerMock.searchParams,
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
    ensureLoaded: vi.fn(async () => {}),
    get: () => undefined,
    error: null,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import userEvent from "@testing-library/user-event";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import RecipesListPage from "../RecipesListPage.svelte";

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Rechercher une recette"]',
  );
  if (!input) throw new Error("Recherche introuvable");
  return input;
}

function chip(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    '[aria-label="Retirer le filtre dessert"]',
  );
}

function mountPage(): HTMLElement {
  return mountSvelte(RecipesListPage);
}

describe("RecipesListPage — visibilité des chips selon la recherche", () => {
  beforeEach(() => {
    routerMock.searchParams.set("type", "dessert");
    routerMock.searchParams.delete("q");
  });

  afterEach(() => cleanupSvelte());

  it("1 caractère garde les chips, 2 les masquent, le retour à 1 les restaure sans toucher au filtre", () => {
    const target = mountPage();
    const input = searchInput(target);

    expect(chip(target)).not.toBeNull();
    expect(target.textContent).toContain("dessert");

    setInputValue(input, "a");
    expect(chip(target)).not.toBeNull();
    expect(target.textContent).toContain("correspond");

    setInputValue(input, "ab");
    expect(chip(target)).toBeNull();
    expect(target.textContent).toContain("contient");
    expect(target.textContent).toContain("correspond");

    setInputValue(input, "a");
    expect(chip(target)?.textContent).toContain("dessert");
    expect(target.textContent).toContain("correspond");
    expect(routerMock.searchParams.get("type")).toBe("dessert");
  });

  it("hors recherche, supprimer une chip retire le filtre comme avant", async () => {
    const target = mountPage();
    const button = chip(target)!;
    expect(button).not.toBeNull();

    await userEvent.click(button);
    flushSync();

    expect(chip(target)).toBeNull();
    expect(routerMock.searchParams.get("type")).toBeNull();
    expect(target.textContent).toContain("recettes");
  });
});
