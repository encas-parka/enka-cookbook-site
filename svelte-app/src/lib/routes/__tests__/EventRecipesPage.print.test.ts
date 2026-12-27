/**
 * @vitest-environment happy-dom
 */

/**
 * EventRecipesPage — périmètre imprimé (docs/ui-conventions.md § Impression).
 *
 * Contrat : la pagination progressive ne rend qu'une tranche de repas (un
 * repas par page), or `window.print()` n'imprime que le DOM monté. Le geste
 * d'impression monte donc tout le périmètre filtré avant d'appeler
 * `window.print()`, puis replie la liste à `afterprint` — le périmètre imprimé
 * égale celui de l'export Markdown.
 *
 * Seam : vraie page, stores doublés, et la sonde des actions de navbar (vrai
 * `NavBarStore`) pour cliquer le bouton réellement confié par la page.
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
import { makeRecipeRecord } from "$lib/stores/__tests__/harness/fixtures";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import EventRecipesPage from "../EventRecipesPage.svelte";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";

const EVENT_ID = "t13eventrecipes01";
const MEAL_A = "2026-04-15T12:00:00.000Z";
const MEAL_B = "2026-04-16T12:00:00.000Z";
const RECIPE_A = "t13recipe00000001";
const RECIPE_B = "t13recipe00000002";

function recipe(id: string, title: string) {
  return {
    ...makeRecipeRecord({ id, title, versionLabel: null }),
    ingredients: [],
    astuces: [],
  };
}

/** Deux repas datés : la pagination n'en rend qu'un à l'écran. */
function twoMealsEvent() {
  return {
    id: EVENT_ID,
    name: "Repas d'été",
    dateStart: "2026-04-15",
    dateEnd: "2026-04-16",
    status: "confirmed",
    meals: [
      {
        id: "t13meal000000001",
        date: MEAL_A,
        guests: 2,
        recipes: [{ recipeUuid: RECIPE_A, plates: 2, typeR: "plat" }],
      },
      {
        id: "t13meal000000002",
        date: MEAL_B,
        guests: 2,
        recipes: [{ recipeUuid: RECIPE_B, plates: 2, typeR: "plat" }],
      },
    ],
  };
}

/** Un en-tête de repas rendu = `id="meal-<date>"`. */
function mealBlocks(target: HTMLElement): number {
  return target.querySelectorAll('[id^="meal-"]').length;
}

const originalPrint = window.print;

beforeEach(() => {
  navBarStore.reset();
  window.print = vi.fn();
  state.event = twoMealsEvent();
  state.recipes = new Map([
    [RECIPE_A, recipe(RECIPE_A, "Soupe de légumes")],
    [RECIPE_B, recipe(RECIPE_B, "Tarte aux pommes")],
  ]);
});

afterEach(() => {
  cleanupSvelte();
  window.print = originalPrint;
});

describe("EventRecipesPage — périmètre imprimé", () => {
  it("monte tout le périmètre filtré avant d'imprimer, puis replie à afterprint", async () => {
    const target = mountSvelte(EventRecipesPage);
    await waitForCondition(
      () => mealBlocks(target) === 1,
      "la première tranche paginée est rendue",
      200,
      flushSync,
    );

    const actions = mountNavActionsProbe();
    const printButton = actions.querySelector<HTMLButtonElement>(
      '[aria-label="Imprimer les recettes"]',
    );
    if (!printButton) throw new Error("Bouton d'impression introuvable");

    printButton.click();
    await waitForCondition(
      () =>
        mealBlocks(target) === 2 &&
        vi.mocked(window.print).mock.calls.length === 1,
      "les deux repas sont montés avant window.print()",
      200,
      flushSync,
    );

    // La preview emporte le périmètre entier, pas seulement le repas chargé.
    expect(window.print).toHaveBeenCalledOnce();
    expect(mealBlocks(target)).toBe(2);

    // Le dialogue clos, la liste retombe sur sa tranche paginée.
    window.dispatchEvent(new Event("afterprint"));
    flushSync();
    expect(mealBlocks(target)).toBe(1);
  });
});
