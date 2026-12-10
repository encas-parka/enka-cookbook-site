/**
 * @vitest-environment happy-dom
 */

/**
 * Fiche recette — câblage des estimations nutrition et coût.
 *
 * Seam : la page réelle, le rail d'ancres réel, le store d'estimations doublé.
 * Les deux composants d'estimation sont remplacés par des sondes qui posent les
 * mêmes repères DOM (bandeau, `id="recipe-estimates"`) : on épingle leur place
 * dans la page et les valeurs de couplage (couverts, qualité, callback), pas
 * leur rendu — couvert par `EstimateBanner.test.ts` et
 * `RecipeEstimatesSection.test.ts`.
 */

vi.mock("$lib/router", async () => {
  const { recipeRouteState } =
    await import("./harness/reactive-recipe-route.svelte");
  return {
    route: {
      pathname: "/recipe/recipe-a",
      get params() {
        return { uuid: recipeRouteState.uuid };
      },
    },
    searchParams: new URLSearchParams(),
    navigate: vi.fn(),
    navigateTo: vi.fn(),
    p: (path: string) => path,
  };
});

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
      plate: 2,
      ingredients: [
        {
          ref: "tomate",
          name: "Tomate",
          originalQuantity: 600,
          originalUnit: "gr.",
          normalizedQuantity: 600,
          normalizedUnit: "gr.",
          comment: "",
          allergens: [],
          type: "legumes",
        },
      ],
      astuces: [],
    })),
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => null },
}));

vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

vi.mock("$lib/stores/RecipeStatsStore.svelte", () => ({
  recipeStatsStore: { get: () => undefined },
}));

/** État pilotable du store d'estimations doublé. */
const estimatesControl = vi.hoisted(() => ({
  visible: true,
  instances: 0,
  loadCalls: [] as Array<{
    ingredients: Array<{ ref: string }>;
    plate: number;
  }>,
}));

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
    hasAny = estimatesControl.visible;
    visible = estimatesControl.visible;
    activePrice = null;

    constructor() {
      estimatesControl.instances += 1;
    }

    load(ingredients: Array<{ ref: string }>, plate: number) {
      estimatesControl.loadCalls.push({ ingredients, plate });
      return Promise.resolve();
    }

    totalFor() {
      return null;
    }

    totalsFor() {
      return {
        conventional: { median: 2.21, p10: 1.14, p90: 3.63 },
        organic: { median: 2.86, p10: 1.52, p90: 4.4 },
      };
    }
  }

  return { RecipeEstimatesStore };
});

// Composants enfants : la page porte le contrat de place, pas leur rendu.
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
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", stubChild);
vi.mock("$lib/components/reviews/RecipeReviewsSection.svelte", stubChild);
vi.mock("$lib/components/recipeEdit/RecipeSharingSummary.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeHistorySection.svelte", stubChild);
vi.mock("$lib/components/ui/PageBack.svelte", stubChild);

// Sondes : mêmes repères DOM que les vrais composants, rendu réduit.
vi.mock("$lib/components/recipes/EstimateBanner.svelte", async () => ({
  default: (await import("./stubs/EstimateBannerProbe.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeEstimatesSection.svelte", async () => ({
  default: (await import("./stubs/EstimatesSectionProbe.svelte")).default,
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "@testing-library/user-event";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { favState } from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import { recipeRouteState } from "./harness/reactive-recipe-route.svelte";
import RecipeDetailPage from "../RecipeDetailPage.svelte";

const mountPage = async () => {
  const target = mountSvelte(RecipeDetailPage);
  await waitForCondition(
    () => target.querySelector('[data-role="estimates-banner-stub"]') !== null,
    "rendu de la fiche et du bandeau d'estimations",
  );
  flushSync();
  return target;
};

/** `after` suit `before` dans l'ordre du document. */
const follows = (before: Element, after: Element): boolean =>
  (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

describe("RecipeDetailPage — câblage des estimations", () => {
  beforeEach(() => {
    favState.authenticated = true;
    recipeRouteState.uuid = "recipe-a";
    estimatesControl.visible = true;
    estimatesControl.instances = 0;
    estimatesControl.loadCalls = [];
  });

  afterEach(() => cleanupSvelte());

  it("place le bandeau dans la carte et la section après, avec son ancre", async () => {
    const target = await mountPage();

    const card = target.querySelector("#recipe-top");
    const banner = target.querySelector('[data-role="estimates-banner-stub"]');
    const section = target.querySelector(
      '[data-role="estimates-section-stub"]',
    );

    expect(card).not.toBeNull();
    expect(banner).not.toBeNull();
    expect(section).not.toBeNull();

    // Bandeau dans la carte, section hors de la carte et après elle.
    expect(card!.contains(banner!)).toBe(true);
    expect(card!.contains(section!)).toBe(false);
    expect(follows(card!, section!)).toBe(true);

    // Bandeau sous le contrôle des couverts, avec les couverts de la recette.
    const servingsInput = target.querySelector("#servings-input");
    expect(servingsInput).not.toBeNull();
    expect(follows(servingsInput!, banner!)).toBe(true);
    expect(banner!.getAttribute("data-servings")).toBe("2");

    // Section avant la grille existante, avec l'id attendu par le rail.
    expect(section!.id).toBe("recipe-estimates");
    expect(follows(section!, target.querySelector("#recipe-variants")!)).toBe(
      true,
    );
  });

  it("ajoute l'entrée de rail seulement quand la section est rendue", async () => {
    const target = await mountPage();
    expect(
      target.querySelector(
        '[data-role="section-nav-entry"][data-anchor="recipe-estimates"]',
      ),
    ).not.toBeNull();

    cleanupSvelte();
    estimatesControl.visible = false;
    const emptyTarget = await mountPage();
    expect(
      emptyTarget.querySelector('[data-role="estimates-section-stub"]'),
    ).toBeNull();
    expect(
      emptyTarget.querySelector(
        '[data-role="section-nav-entry"][data-anchor="recipe-estimates"]',
      ),
    ).toBeNull();
  });

  it("charge les estimations avec les ingrédients et les couverts de la recette", async () => {
    await mountPage();
    await waitForCondition(
      () => estimatesControl.loadCalls.length === 1,
      "chargement des estimations",
    );

    expect(estimatesControl.loadCalls.at(-1)?.plate).toBe(2);
    expect(
      estimatesControl.loadCalls.at(-1)?.ingredients.map((i) => i.ref),
    ).toEqual(["tomate"]);
  });

  it("recrée le store au changement de recette", async () => {
    await mountPage();
    const instancesAfterMount = estimatesControl.instances;

    // Navigation A→B : sv-router réutilise la page, le store doit être recréé.
    recipeRouteState.uuid = "recipe-b";
    flushSync();
    await waitForCondition(
      () => estimatesControl.loadCalls.length === 2,
      "rechargement des estimations pour la recette B",
    );
    flushSync();

    expect(estimatesControl.instances).toBe(instancesAfterMount + 1);
    expect(estimatesControl.loadCalls.at(-1)?.plate).toBe(2);
  });

  it("recharge les estimations depuis le bouton de réessai", async () => {
    const target = await mountPage();
    await waitForCondition(
      () => estimatesControl.loadCalls.length === 1,
      "chargement initial des estimations",
    );

    await userEvent.click(
      target.querySelector<HTMLButtonElement>(
        '[data-role="estimates-section-retry-stub"]',
      )!,
    );
    await waitForCondition(
      () => estimatesControl.loadCalls.length === 2,
      "rechargement après réessai",
    );

    expect(estimatesControl.loadCalls.at(-1)?.plate).toBe(2);
    expect(
      estimatesControl.loadCalls.at(-1)?.ingredients.map((i) => i.ref),
    ).toEqual(["tomate"]);
  });

  it("transmet les totaux des deux qualités à la section", async () => {
    const target = await mountPage();
    const section = target.querySelector(
      '[data-role="estimates-section-stub"]',
    );

    expect(section?.getAttribute("data-total-conventional")).toBe("2.21");
    expect(section?.getAttribute("data-total-organic")).toBe("2.86");
  });
});
