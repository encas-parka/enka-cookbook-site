/**
 * @vitest-environment jsdom
 */

/**
 * Fiche recette — instance du favori dans la barre d'actions mobile.
 *
 * Le test de page (`RecipeDetailPage.favorites.test.ts`) monte la page seule :
 * l'instance de barre, rendue par la coquille `App`, lui échappe. Ici on monte
 * la page réelle **et** le vrai `PageActionDock` à côté (même `NavBarStore`),
 * sans le poids de `App` — même seam que `mountPageWithDock` du parcours
 * d'édition. Le contrat : la barre porte le favori, son clic appelle le même
 * store, `aria-pressed` suit ; sans fiche chargée ou sans compte, aucune
 * action n'est posée.
 */

const RECIPE = {
  id: "recipe-a",
  title: "Recette A",
  typeR: "autre",
  versionLabel: "v1",
  regime: [],
  categories: [],
  ingredients: [],
  astuces: [],
  createdBy: "user1",
};

/**
 * Chargement de la fiche piloté par le test : `"deferred"` laisse la fiche
 * non chargée (état initial), `"immediate"` la résout au montage.
 */
const loadState = vi.hoisted(() => ({
  mode: "immediate" as "deferred" | "immediate",
  resolve: null as null | ((value: unknown) => void),
}));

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
      isDesktop: false,
      isMobile: true,
    },
  };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    recipesIndex: [],
    count: 0,
    getRecipeByUuid: vi.fn(() => {
      if (loadState.mode === "deferred") {
        return new Promise((resolve) => {
          loadState.resolve = resolve;
        });
      }
      return Promise.resolve(RECIPE);
    }),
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

// Estimations : hors périmètre de ce test, doublées pour rester hermétique.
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

// Composants enfants : le contrat testé est le favori de la barre.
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
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  favState,
  toggleMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
import RecipeDetailPage from "../RecipeDetailPage.svelte";

const mountPage = async (target: HTMLElement) => {
  await waitForCondition(
    () =>
      target.querySelector('[data-role="favorite-toggle"]') !== null ||
      target.textContent?.includes("Recette A") === true,
    "rendu de la fiche",
  );
  flushSync();
};

const mountDock = (): { target: HTMLElement; bar: HTMLElement | null } => {
  const target = mountSvelte(PageActionDock);
  return {
    target,
    bar: target.querySelector<HTMLElement>('[role="toolbar"]'),
  };
};

const favoriteButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-role="favorite-toggle"]');

describe("RecipeDetailPage — favori dans la barre", () => {
  beforeEach(() => {
    loadState.mode = "immediate";
    loadState.resolve = null;
    favState.isFavorite = false;
    favState.favoriteIds = [];
    favState.authenticated = true;
    toggleMock.mockClear();
    navBarStore.reset();
    window.print = vi.fn();
  });

  afterEach(() => cleanupSvelte());

  it("sans fiche chargée, aucune action n'est posée dans la barre", () => {
    loadState.mode = "deferred";
    mountSvelte(RecipeDetailPage);

    expect(navBarStore.actions).toBeUndefined();
    expect(navBarStore.dockActions).toBeUndefined();

    const { bar } = mountDock();
    expect(bar).toBeNull();
  });

  it("un visiteur ne voit pas le favori ni d'action de barre", async () => {
    favState.authenticated = false;
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    expect(favoriteButton(target)).toBeNull();
    expect(navBarStore.actions).toBeUndefined();
    expect(navBarStore.dockActions).toBeUndefined();

    const { bar } = mountDock();
    expect(bar).toBeNull();
  });

  it("la barre compose favori, overflow d'impression, version alternative et édition", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    // L'instance contenu reste montée, masquée sous `lg` par classe (jsdom
    // ne calcule pas les styles : on épingle la classe, pas la visibilité).
    const content = favoriteButton(target);
    expect(content).not.toBeNull();
    expect(content!.classList.contains("max-lg:hidden")).toBe(true);

    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    // Une seule implémentation, deux points de montage : la barre porte sa
    // propre instance, marquée pour le carré d'icône.
    const dockFavorite = favoriteButton(bar);
    expect(dockFavorite).not.toBeNull();
    expect(dockFavorite).not.toBe(content);
    expect(dockFavorite!.hasAttribute("data-dock-icon")).toBe(true);

    const overflow = bar.querySelector<HTMLElement>("details.dropdown");
    const summary = overflow?.querySelector("summary");
    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.hasAttribute("data-dock-icon")).toBe(true);
    expect(summary?.hasAttribute("data-dock-overflow")).toBe(true);
    // v2.1 : le burger est le dernier item de la barre, au bord droit.
    expect(
      bar.querySelector(".page-action-dock__actions")?.lastElementChild,
    ).toBe(overflow);
    expect(bar.textContent).toContain("Version alternative");
    expect(bar.textContent).toContain("Éditer");

    // L'impression est dans l'overflow, pas un bouton de premier plan.
    overflow!.open = true;
    overflow!.dispatchEvent(new Event("toggle"));
    flushSync();
    const print = [
      ...overflow!.querySelectorAll<HTMLButtonElement>(
        ".dropdown-content button",
      ),
    ].find((button) => button.textContent?.trim() === "Imprimer");
    if (!print) throw new Error("Entrée Imprimer introuvable");
    print.click();
    flushSync();
    expect(window.print).toHaveBeenCalledOnce();
  });

  it("le favori de la barre appelle le même store et aria-pressed suit", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");
    const dockFavorite = favoriteButton(bar);
    if (!dockFavorite) throw new Error("Favori de barre introuvable");

    expect(dockFavorite.getAttribute("aria-label")).toBe("Ajouter aux favoris");
    expect(dockFavorite.getAttribute("aria-pressed")).toBe("false");

    dockFavorite.click();
    flushSync();
    expect(toggleMock).toHaveBeenCalledWith("recipe-a");

    favState.isFavorite = true;
    flushSync();
    expect(favoriteButton(bar)?.getAttribute("aria-pressed")).toBe("true");
    expect(favoriteButton(bar)?.getAttribute("aria-label")).toBe(
      "Retirer des favoris",
    );
  });
});
