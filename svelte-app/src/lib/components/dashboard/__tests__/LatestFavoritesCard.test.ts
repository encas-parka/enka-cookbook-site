/**
 * @vitest-environment happy-dom
 */

/**
 * LatestFavoritesCard — la carte n'affirme « Aucun favori » qu'après une passe
 * de recettes tranchée (`syncFailed === false`) ; entre-temps, squelettes ou
 * RetryNotice.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { RecipeIndexEntry } from "$lib/types/recipes.types";

const navigateMock = vi.hoisted(() => vi.fn());
const navigateToMock = vi.hoisted(() => vi.fn());
const recipesStoreMock = vi.hoisted(() => ({
  isInitialized: true,
  loading: false,
  syncFailed: null as boolean | null,
  retry: vi.fn(),
  recipesIndex: [] as RecipeIndexEntry[],
}));
const formatDateRelativeMock = vi.hoisted(() =>
  vi.fn((date: string) => `date:${date}`),
);

vi.mock("$lib/router", () => ({
  navigate: navigateMock,
  navigateTo: navigateToMock,
}));
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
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
        return "t12user00000001";
      },
    },
  };
});
vi.mock("$lib/utils/date-helpers", () => ({
  formatDateRelative: formatDateRelativeMock,
}));
vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

import LatestFavoritesCard from "../LatestFavoritesCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  favState,
  ensureFreshMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import { makeRecipeIndexEntry } from "$lib/stores/__tests__/harness/fixtures";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";

function recipe(id: string, title: string): RecipeIndexEntry {
  return makeRecipeIndexEntry({
    id,
    title,
    updated: "2026-11-01 10:00:00.000Z",
  });
}

function assertsEmpty(target: HTMLElement): boolean {
  return (target.textContent ?? "").includes("Aucun favori");
}

function retryButton(target: HTMLElement): HTMLButtonElement {
  const button = Array.from(target.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("Réessayer"),
  );
  if (!button) throw new Error("Bouton « Réessayer » introuvable");
  return button;
}

beforeEach(() => {
  navigateMock.mockClear();
  navigateToMock.mockClear();
  formatDateRelativeMock.mockClear();
  ensureFreshMock.mockClear();
  recipesStoreMock.isInitialized = true;
  recipesStoreMock.loading = false;
  recipesStoreMock.syncFailed = null;
  recipesStoreMock.retry.mockClear();
  recipesStoreMock.recipesIndex = [];
  favState.authenticated = true;
  favState.favoriteIds = [];
});

afterEach(() => cleanupSvelte());

describe("LatestFavoritesCard", () => {
  it("sans favori : affirme le vide sans squelette et hydrate une fois", () => {
    const target = mountSvelte(LatestFavoritesCard);

    expect(assertsEmpty(target)).toBe(true);
    expect(target.querySelectorAll(".skeleton")).toHaveLength(0);
    expect(ensureFreshMock).toHaveBeenCalledTimes(1);
  });

  it("des favoris sans issue de passe : squelette, pas de « Aucun favori »", () => {
    favState.favoriteIds = ["r1"];
    recipesStoreMock.syncFailed = null;

    const target = mountSvelte(LatestFavoritesCard);

    expect(assertsEmpty(target)).toBe(false);
    expect(target.querySelectorAll(".skeleton").length).toBeGreaterThan(0);
  });

  it("passe en échec : RetryNotice, et Réessayer relance la passe", () => {
    favState.favoriteIds = ["r1"];
    recipesStoreMock.syncFailed = true;

    const target = mountSvelte(LatestFavoritesCard);

    expect(assertsEmpty(target)).toBe(false);
    expect(target.textContent).toContain("Impossible de charger les favoris.");

    retryButton(target).click();

    expect(recipesStoreMock.retry).toHaveBeenCalledTimes(1);
  });

  it("passe réussie : liste les favoris du plus récent (fin du tableau) d'abord", () => {
    favState.favoriteIds = ["r1", "r2", "r3"];
    recipesStoreMock.syncFailed = false;
    recipesStoreMock.recipesIndex = [
      recipe("r1", "Favori A"),
      recipe("r2", "Favori B"),
      recipe("r3", "Favori C"),
    ];

    const target = mountSvelte(LatestFavoritesCard);
    const titles = Array.from(target.querySelectorAll("span.truncate")).map(
      (el) => el.textContent?.trim(),
    );

    expect(titles).toEqual(["Favori C", "Favori B", "Favori A"]);
    expect(assertsEmpty(target)).toBe(false);
  });

  it("passe réussie sans résolution : ids orphelins, le vide est vérifié", () => {
    favState.favoriteIds = ["r1"];
    recipesStoreMock.syncFailed = false;
    recipesStoreMock.recipesIndex = [];

    const target = mountSvelte(LatestFavoritesCard);

    expect(assertsEmpty(target)).toBe(true);
    expect(target.querySelectorAll(".skeleton")).toHaveLength(0);
  });

  it("un seul favori résolu : il s'affiche sans attendre la passe", () => {
    favState.favoriteIds = ["r1", "r2"];
    recipesStoreMock.syncFailed = null;
    recipesStoreMock.recipesIndex = [recipe("r1", "Favori résolu")];

    const target = mountSvelte(LatestFavoritesCard);

    expect(target.textContent).toContain("Favori résolu");
    expect(assertsEmpty(target)).toBe(false);
    expect(target.querySelectorAll(".skeleton")).toHaveLength(0);
  });

  it("rejet d'ensureFresh absorbé avec log, sans rejet non géré", async () => {
    const failure = new Error("session expirée");
    ensureFreshMock.mockRejectedValueOnce(failure);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      mountSvelte(LatestFavoritesCard);
      await waitForTick(2);

      expect(consoleError).toHaveBeenCalledWith(
        "[LatestFavoritesCard] Rafraîchissement des favoris échoué:",
        failure,
      );
    } finally {
      consoleError.mockRestore();
    }
  });
});
