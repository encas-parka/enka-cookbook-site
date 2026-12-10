/**
 * @vitest-environment happy-dom
 */

/**
 * Fiche recette — toggle favori (docs/svelte-app-testing.md : écriture UI sur état dérivé).
 *
 * La page est montée pour réel avec les seuls seams pilotés : identité,
 * catalogue (une fiche minimale), router et store favori. Les composants
 * enfants sont stubés : le contrat testé est le bouton du header, pas leur
 * rendu propre.
 */

vi.mock("$lib/router", () => ({
  route: { pathname: "/recipe/recipe-a", params: { uuid: "recipe-a" } },
  searchParams: new URLSearchParams(),
  navigate: vi.fn(),
  navigateTo: vi.fn(),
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
      userId: "user1",
      userName: "Test",
      isDesktop: true,
      isMobile: false,
    },
  };
});

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn(), clearConfig: vi.fn() },
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    recipesIndex: [],
    count: 0,
    getRecipeByUuid: vi.fn(async () => ({
      id: "recipe-a",
      title: "Recette A",
      typeR: "autre",
      versionLabel: "v1",
      regime: [],
      categories: [],
      ingredients: [],
      astuces: [],
    })),
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: () => null,
  },
}));

vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

// Estimations : hors périmètre de ce test, doublées pour rester hermétique
// (pas de vrai service ni de lecture Dexie derrière le montage).
vi.mock("$lib/recipes/recipe-estimates-store.svelte", () => {
  class RecipeEstimatesStore {
    nutrition = null;
    price = null;
    activeQuality = "conventional";
    loading = false;
    refreshing = false;
    nutritionError = false;
    priceError = false;
    plate = 1;
    hasAny = false;
    visible = false;
    activePrice = null;
    load = () => Promise.resolve();
    totalFor = () => null;
    totalsFor = () => null;
  }
  return { RecipeEstimatesStore };
});

// Composants enfants : le header porte le contrat, pas leur rendu.
async function stubChild() {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/StubComponent.svelte");
  return { default: Stub };
}
vi.mock("$lib/components/recipes/RecipeRegimeBadges.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeIngredientsList.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipePreparation.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeAlerts.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeAlternatives.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeVariants.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeSectionNav.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", stubChild);
vi.mock("$lib/components/reviews/RecipeReviewsSection.svelte", stubChild);
vi.mock("$lib/components/recipeEdit/RecipeSharingSummary.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeHistorySection.svelte", stubChild);
vi.mock("$lib/components/recipes/EstimateBanner.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeEstimatesSection.svelte", stubChild);
vi.mock("$lib/components/ui/PageBack.svelte", stubChild);

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "@testing-library/user-event";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  favState,
  toggleMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import RecipeDetailPage from "../RecipeDetailPage.svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";

const lastNavConfig = () =>
  vi.mocked(navBarStore.setConfig).mock.lastCall?.[0] as
    { actions?: unknown } | undefined;

const mountPage = async () => {
  const target = mountSvelte(RecipeDetailPage);
  await waitForCondition(
    () =>
      target.querySelector('[data-role="favorite-toggle"]') !== null ||
      target.textContent?.includes("Recette A") === true,
    "rendu de la fiche",
  );
  flushSync();
  return target;
};

describe("RecipeDetailPage — toggle favori", () => {
  beforeEach(() => {
    favState.isFavorite = false;
    favState.authenticated = true;
    toggleMock.mockClear();
  });

  afterEach(() => cleanupSvelte());

  it("affiche le bouton pour un compte, pas pour un visiteur", async () => {
    const target = await mountPage();
    expect(
      target.querySelector('[data-role="favorite-toggle"]'),
    ).not.toBeNull();

    cleanupSvelte();
    favState.authenticated = false;
    const visitorTarget = await mountPage();
    expect(
      visitorTarget.querySelector('[data-role="favorite-toggle"]'),
    ).toBeNull();
  });

  it("ne pose des actions que pour un compte et une fiche chargée", async () => {
    await mountPage();
    expect(typeof lastNavConfig()?.actions).toBe("function");

    cleanupSvelte();
    favState.authenticated = false;
    await mountPage();
    expect(lastNavConfig()?.actions).toBeUndefined();
  });

  it("appelle toggle avec l'id et reflète l'état actif", async () => {
    const target = await mountPage();
    const button = target.querySelector<HTMLButtonElement>(
      '[data-role="favorite-toggle"]',
    );
    expect(button?.getAttribute("aria-label")).toBe("Ajouter aux favoris");
    expect(button?.getAttribute("aria-pressed")).toBe("false");

    await userEvent.click(button as HTMLButtonElement);
    flushSync();
    expect(toggleMock).toHaveBeenCalledWith("recipe-a");

    favState.isFavorite = true;
    flushSync();
    expect(
      target
        .querySelector('[data-role="favorite-toggle"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      target
        .querySelector('[data-role="favorite-toggle"]')
        ?.getAttribute("aria-label"),
    ).toBe("Retirer des favoris");
  });
});
