/**
 * @vitest-environment happy-dom
 */

/**
 * EventRecipesPage — filtres actifs de l'en-tête (docs/svelte-app-testing.md).
 *
 * Contrat : les chips reflètent l'URL (`meal`, `recipe`, `ingredient`) ; le
 * retrait d'une chip n'efface que sa facette ; « Tout effacer » à partir de
 * deux filtres vide les trois paramètres ; la chip d'une recette porte son nom
 * d'affichage, pas un libellé générique.
 *
 * Seam : vraie page, stores d'events et de recettes doublés, `searchParams`
 * réactif (SvelteMap) pour que la dérivation depuis l'URL suive la suppression.
 */

vi.mock("$lib/router", async () => {
  const { SvelteMap } = await import("svelte/reactivity");
  const store = new SvelteMap<string, string>();
  return {
    route: {
      params: { id: "t13eventrecipes01" },
      pathname: "/event/t13eventrecipes01",
    },
    searchParams: {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, value: string) => {
        store.set(key, value);
      },
      delete: (key: string) => {
        store.delete(key);
      },
      has: (key: string) => store.has(key),
    },
    navigate: vi.fn(),
    navigateTo: vi.fn(),
    p: (path: string) => path,
    blockNavigation: vi.fn(() => vi.fn()),
  };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: null,
    userName: null,
    isAuthenticated: false,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: {
    isInitialized: true,
    syncFailed: null,
    getEventDocumentsByTag: () => [],
    getEventDocuments: () => [],
  },
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: {
    isInitialized: false,
    loading: false,
    initialize: vi.fn(async () => {}),
  },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/db-sync/pb-sync", () => ({
  db: {
    products: {
      where: () => ({ equals: () => ({ toArray: async () => [] }) }),
    },
  },
  useLiveQuery: () => ({ current: [] }),
  RecordWriteDeniedError: class RecordWriteDeniedError extends Error {},
}));

const state = vi.hoisted(() => ({
  event: null as unknown,
  recipes: new Map<string, unknown>(),
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: (id: string) =>
      (state.event as { id?: string } | null)?.id === id ? state.event : null,
  },
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    recipesIndex: [],
    getRecipeIndexByUuid: (id: string) => state.recipes.get(id),
    getRecipesByUuidsBulk: async (uuids: string[]) =>
      new Map(
        uuids
          .filter((id) => state.recipes.has(id))
          .map((id) => [id, state.recipes.get(id)]),
      ),
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { searchParams } from "$lib/router";
import { makeRecipeRecord } from "$lib/stores/__tests__/harness/fixtures";
import EventRecipesPage from "../EventRecipesPage.svelte";

const EVENT_ID = "t13eventrecipes01";
const MEAL_DATE = "2026-04-15T12:00:00.000Z";
const RECIPE_ID = "t13recipe00000001";

const params = searchParams as unknown as {
  get(key: string): string | null;
  set(key: string, value: string): void;
  delete(key: string): void;
};

function chip(target: HTMLElement, facet: string): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(`[data-facet="${facet}"]`);
}

function menuEvent(meals: unknown[] = []) {
  return {
    id: EVENT_ID,
    name: "Repas d'été",
    dateStart: "2026-04-15",
    dateEnd: "2026-04-15",
    status: "confirmed",
    meals,
  };
}

async function mountAndWaitForChips(): Promise<HTMLElement> {
  const target = mountSvelte(EventRecipesPage);
  await waitForCondition(
    () => target.querySelector("[data-facet]") !== null,
    "les chips de filtres actifs sont rendues",
    200,
    flushSync,
  );
  return target;
}

beforeEach(() => {
  params.delete("meal");
  params.delete("recipe");
  params.delete("ingredient");
  state.event = menuEvent();
  state.recipes = new Map();
});

afterEach(() => cleanupSvelte());

describe("EventRecipesPage — chips de filtres actifs", () => {
  it("retirer une chip n'efface que sa facette", async () => {
    params.set("meal", MEAL_DATE);
    params.set("ingredient", "tomate");
    const target = await mountAndWaitForChips();

    expect(chip(target, "meal")).not.toBeNull();
    expect(chip(target, "ingredient")?.textContent).toContain("tomate");

    chip(target, "ingredient")!.click();
    flushSync();

    expect(params.get("ingredient")).toBeNull();
    expect(params.get("meal")).toBe(MEAL_DATE);
    expect(chip(target, "ingredient")).toBeNull();
    expect(chip(target, "meal")).not.toBeNull();
  });

  it("« Tout effacer » n'apparaît qu'à partir de deux filtres et vide les trois paramètres", async () => {
    params.set("meal", MEAL_DATE);
    params.set("ingredient", "tomate");
    const target = await mountAndWaitForChips();

    const reset = target.querySelector<HTMLButtonElement>(
      '[data-action="reset-filters"]',
    )!;
    expect(reset).not.toBeNull();
    reset.click();
    flushSync();

    expect(params.get("meal")).toBeNull();
    expect(params.get("recipe")).toBeNull();
    expect(params.get("ingredient")).toBeNull();
    expect(target.querySelector("[data-facet]")).toBeNull();
  });

  it("la chip de recette porte le nom d'affichage de la recette", async () => {
    state.event = menuEvent([
      {
        id: "t13meal000000001",
        date: MEAL_DATE,
        guests: 2,
        recipes: [{ recipeUuid: RECIPE_ID, plates: 2, typeR: "plat" }],
      },
    ]);
    const recipe = {
      ...makeRecipeRecord({
        id: RECIPE_ID,
        title: "Soupe de légumes",
        versionLabel: null,
      }),
      ingredients: [],
      astuces: [],
    };
    state.recipes = new Map([[RECIPE_ID, recipe]]);
    params.set("recipe", RECIPE_ID);

    const target = await mountAndWaitForChips();

    expect(chip(target, "recipe")?.textContent).toContain("Soupe de légumes");
  });
});
