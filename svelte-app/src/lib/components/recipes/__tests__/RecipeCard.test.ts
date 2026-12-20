/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeCard — badge de note sur les cartes de la liste (docs/svelte-app-testing.md, D).
 *
 * Seam : vrai composant + vrai RecipeStatsStore sur transport factice. Le
 * point de réactivité du run est joué tel quel : la carte est montée avant
 * tout chargement, puis le store charge — le badge doit apparaître sans
 * remontage, et suivre `refresh` (SvelteMap + `$derived`).
 *
 * Contrats épinglés : aucun badge sans agrégat ni avec `ratingCount = 0` ;
 * moyenne à une décimale en virgule française ; nombre de notes affiché avec
 * la moyenne. La carte ne déclenche jamais le fetch (c'est la page qui le
 * fait), et les assertions portent sur le texte, jamais sur le CSS.
 *
 * Footer variantes : la carte est un lien étiré (overlay `a`), le footer est
 * un bouton au-dessus (z-10) ; décompte et badges lus dans l'index du store
 * (mock), brouillons exclus pour un visiteur ; panneau diff embarqué monté
 * paresseusement au premier dépliage, conservé ensuite sans re-fetch.
 */

const globalStateMock = vi.hoisted(() => ({
  userName: "Test User",
  userId: "t12user00000001",
  isAuthenticated: true,
  isDesktop: false,
}));

const recipesStoreMock = vi.hoisted(() => ({
  recipesIndex: [] as unknown[],
  getVariantGroup: vi.fn(),
  getRecipesByUuidsBulk: vi.fn(),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => null },
}));

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
  navigate: vi.fn(),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeRecipeIndexEntry,
  makeRecipeStatsRecord,
  TEST_RECIPE_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
import type { RecipeIndexEntry } from "$lib/types/recipes.types";
import RecipeCard from "../RecipeCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function mountCard() {
  return mountSvelte(RecipeCard, {
    recipe: makeRecipeIndexEntry({ id: TEST_RECIPE_ID }),
  });
}

function ratingBadge(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="recipe-rating"]');
}

function seedStats(ratingCount: number, ratingSum: number): void {
  currentFakePb().seed("recipe_stats", [
    makeRecipeStatsRecord({ recipe: TEST_RECIPE_ID, ratingCount, ratingSum }),
  ]);
}

describe("RecipeCard — badge de note", () => {
  beforeEach(async () => {
    await resetTestState({ stores: [recipeStatsStore], toast: false });
    globalStateMock.isAuthenticated = true;
    recipesStoreMock.recipesIndex = [];
    recipesStoreMock.getVariantGroup.mockReset();
    recipesStoreMock.getVariantGroup.mockResolvedValue({
      root: null,
      variants: [],
      isRoot: false,
    });
    recipesStoreMock.getRecipesByUuidsBulk.mockReset();
    recipesStoreMock.getRecipesByUuidsBulk.mockResolvedValue(new Map());
  });

  afterEach(() => cleanupSvelte());

  it("sans agrégat connu, aucun badge et aucun fetch déclenché par la carte", () => {
    const target = mountCard();

    expect(ratingBadge(target)).toBeNull();
    expect(currentFakePb().fetchCalls("recipe_stats")).toHaveLength(0);
  });

  it("ratingCount = 0 : pas de badge même avec une ligne d'agrégat", async () => {
    seedStats(0, 0);
    await recipeStatsStore.ensureLoaded();

    const target = mountCard();

    expect(ratingBadge(target)).toBeNull();
  });

  it("moyenne à une décimale, virgule française, nombre de notes", async () => {
    seedStats(2, 9);
    await recipeStatsStore.ensureLoaded();

    const badge = ratingBadge(mountCard());

    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("4,5");
    expect(badge?.textContent).toContain("(2)");
  });

  it("le badge apparaît quand le store charge après le premier rendu, puis suit `refresh`", async () => {
    const target = mountCard();
    expect(ratingBadge(target)).toBeNull();

    seedStats(2, 9);
    await recipeStatsStore.ensureLoaded();
    flushSync();

    expect(ratingBadge(target)?.textContent).toContain("4,5");

    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        recipe: TEST_RECIPE_ID,
        ratingCount: 3,
        ratingSum: 13,
        reviewCount: 4,
      }),
    );
    await recipeStatsStore.refresh(TEST_RECIPE_ID);
    flushSync();

    expect(ratingBadge(target)?.textContent).toContain("4,3");
    expect(ratingBadge(target)?.textContent).toContain("(3)");
  });
});

describe("RecipeCard — matériel", () => {
  afterEach(() => cleanupSvelte());

  it("affiche le nom courant du catalogue pour un ref résolu", () => {
    const target = mountSvelte(RecipeCard, {
      recipe: makeRecipeIndexEntry({
        id: TEST_RECIPE_ID,
        materiel: [{ ref: "gamelle", name: "Marmite" }],
      }),
    });

    expect(target.textContent).toContain("Gamelle");
    expect(target.textContent).not.toContain("Marmite");
  });
});

describe("RecipeCard — footer variantes", () => {
  const OTHER_ID = "recipe00000002";
  const DRAFT_ID = "recipe00000003";

  function textOf(el: Element | null): string {
    return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  function footer(target: HTMLElement): HTMLElement | null {
    return target.querySelector<HTMLElement>("[data-role='variants-footer']");
  }

  function seedIndex(entries: RecipeIndexEntry[]): void {
    recipesStoreMock.recipesIndex = entries;
  }

  it("aucun footer sans variante dans le groupe", () => {
    seedIndex([makeRecipeIndexEntry({ id: TEST_RECIPE_ID })]);

    const target = mountCard();

    expect(footer(target)).toBeNull();
    expect(
      target.querySelector("[data-role='card-variants-panel']"),
    ).toBeNull();
  });

  it("footer : décompte, labels de version, badges d'orientation, lien étiré", () => {
    seedIndex([
      makeRecipeIndexEntry({ id: TEST_RECIPE_ID, rootRecipeId: null }),
      makeRecipeIndexEntry({
        id: OTHER_ID,
        rootRecipeId: TEST_RECIPE_ID,
        versionLabel: "économique",
        forkSubReasons: ["economique"],
      }),
      makeRecipeIndexEntry({
        id: DRAFT_ID,
        rootRecipeId: TEST_RECIPE_ID,
        versionLabel: "corrigée",
        forkReason: "corriger",
      }),
    ]);

    const target = mountCard();

    const strip = footer(target);
    expect(strip?.getAttribute("data-variant-count")).toBe("2");
    expect(strip?.getAttribute("aria-expanded")).toBe("false");
    expect(textOf(strip)).toContain("2 variantes");
    expect(textOf(strip)).toContain("économique");
    expect(textOf(strip)).toContain("corrigée");
    // Orientation déjà portée par le label : pas de badge en double.
    expect(strip?.querySelectorAll("[data-orientation]")).toHaveLength(0);

    // La carte navigue via le lien étiré (vrai lien, pas un a englobant).
    expect(
      target.querySelector(`a[href='/recipe/${TEST_RECIPE_ID}']`),
    ).not.toBeNull();
  });

  it("visiteur : les variantes en brouillon ne comptent pas", () => {
    globalStateMock.isAuthenticated = false;
    seedIndex([
      makeRecipeIndexEntry({ id: TEST_RECIPE_ID, rootRecipeId: null }),
      makeRecipeIndexEntry({
        id: OTHER_ID,
        rootRecipeId: TEST_RECIPE_ID,
        versionLabel: "économique",
      }),
      makeRecipeIndexEntry({
        id: DRAFT_ID,
        rootRecipeId: TEST_RECIPE_ID,
        versionLabel: "corrigée-brouillon",
        draft: true,
      }),
    ]);

    const target = mountCard();

    expect(footer(target)?.getAttribute("data-variant-count")).toBe("1");
    expect(textOf(footer(target))).not.toContain("corrigée-brouillon");
  });

  it("le clic déplie le panneau embarqué ; replier ne démonte pas ni ne re-fetch", async () => {
    const group = [
      makeRecipeIndexEntry({ id: TEST_RECIPE_ID, rootRecipeId: null }),
      makeRecipeIndexEntry({
        id: OTHER_ID,
        rootRecipeId: TEST_RECIPE_ID,
        versionLabel: "économique",
      }),
    ];
    seedIndex(group);
    recipesStoreMock.getVariantGroup.mockResolvedValue({
      root: group[0],
      variants: group,
      isRoot: true,
    });

    const target = mountCard();
    footer(target)?.click();
    flushSync();

    const panel = target.querySelector(
      "[data-role='card-variants-panel']",
    ) as HTMLElement;
    expect(panel).not.toBeNull();
    expect(footer(target)?.getAttribute("aria-expanded")).toBe("true");

    await waitForCondition(
      () => target.querySelector("[data-variant-id]") !== null,
      "les lignes du panneau embarqué sont rendues",
      200,
      flushSync,
    );
    expect(recipesStoreMock.getVariantGroup).toHaveBeenCalledTimes(1);

    footer(target)?.click();
    flushSync();

    const panelAfter = target.querySelector(
      "[data-role='card-variants-panel']",
    ) as HTMLElement;
    expect(panelAfter).not.toBeNull();
    expect(footer(target)?.getAttribute("aria-expanded")).toBe("false");
    expect(recipesStoreMock.getVariantGroup).toHaveBeenCalledTimes(1);
  });
});
