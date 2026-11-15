/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { RecipeIndexEntry } from "$lib/types/recipes.types";

const navigateMock = vi.hoisted(() => vi.fn());
const recipesStoreMock = vi.hoisted(() => ({
  isInitialized: true,
  count: 0,
  syncFailed: null as boolean | null,
  loading: false,
  retry: vi.fn(),
  recipesIndex: [] as RecipeIndexEntry[],
}));
const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001",
  userName: "Test User",
  isMobile: false,
}));
const formatDateRelativeMock = vi.hoisted(() =>
  vi.fn((date: string) => `date:${date}`),
);

vi.mock("$lib/router", () => ({ navigate: navigateMock }));
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
}));
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/utils/date-helpers", () => ({
  formatDateRelative: formatDateRelativeMock,
}));

import LatestRecipesCard from "../LatestRecipesCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  makeRecipeIndexEntry,
  TEST_USER_ID,
} from "$lib/stores/__tests__/harness/fixtures";

function recipe(
  id: string,
  title: string,
  updated: string,
  createdBy = TEST_USER_ID,
) {
  return makeRecipeIndexEntry({ id, title, updated, createdBy });
}

/** Le CTA porteur d'une action nommée. */
function action(
  target: HTMLElement,
  name: "view-all" | "create",
): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `[data-action="${name}"]`,
  );
  if (!button) throw new Error(`Action « ${name} » introuvable`);
  return button;
}

beforeEach(() => {
  navigateMock.mockClear();
  formatDateRelativeMock.mockClear();
  recipesStoreMock.isInitialized = true;
  recipesStoreMock.count = 0;
  recipesStoreMock.syncFailed = false;
  recipesStoreMock.loading = false;
  recipesStoreMock.retry.mockClear();
  recipesStoreMock.recipesIndex = [];
});

afterEach(() => cleanupSvelte());

describe("LatestRecipesCard", () => {
  it("rend son titre en h3 sous le titre de la carte", () => {
    const target = mountSvelte(LatestRecipesCard, {});

    expect(target.querySelector("h3")?.textContent).toContain(
      "Vos dernières recettes",
    );
    expect(target.querySelector("h2")).toBeNull();
  });

  it("filtre l'auteur, trie par updated et plafonne à cinq", () => {
    const recipes = [
      recipe("r1", "Recette A", "2026-01-01T00:00:00.000Z"),
      recipe("r2", "Recette B", "2026-01-02T00:00:00.000Z"),
      recipe("r3", "Recette C", "2026-01-03T00:00:00.000Z"),
      recipe("r4", "Recette D", "2026-01-04T00:00:00.000Z"),
      recipe("r5", "Recette E", "2026-01-05T00:00:00.000Z"),
      recipe("r6", "Recette F", "2026-01-06T00:00:00.000Z"),
      recipe("r7", "Recette autre", "2026-01-07T00:00:00.000Z", "autre"),
    ];
    recipesStoreMock.recipesIndex = recipes;
    recipesStoreMock.count = recipes.length;

    const target = mountSvelte(LatestRecipesCard, {});
    const text = target.textContent ?? "";

    expect(target.querySelectorAll('[role="button"]')).toHaveLength(5);
    expect(text).toContain("Recette F");
    expect(text).toContain("Recette B");
    expect(text).not.toContain("Recette A");
    expect(text).not.toContain("Recette autre");

    const positions = [
      "Recette F",
      "Recette E",
      "Recette D",
      "Recette C",
      "Recette B",
    ].map((title) => text.indexOf(title));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("utilise created quand updated est absent", () => {
    recipesStoreMock.recipesIndex = [
      makeRecipeIndexEntry({
        id: "r1",
        title: "Sans updated",
        createdBy: TEST_USER_ID,
        updated: "",
        created: "2026-02-03T00:00:00.000Z",
      }),
    ];
    recipesStoreMock.count = 1;

    mountSvelte(LatestRecipesCard, {});

    expect(formatDateRelativeMock).toHaveBeenCalledWith(
      "2026-02-03T00:00:00.000Z",
    );
  });

  it("sans recette de l'utilisateur : aucune carte, CTA de création actif", () => {
    recipesStoreMock.count = 1;

    const target = mountSvelte(LatestRecipesCard, {});

    expect(target.querySelectorAll('[role="button"]')).toHaveLength(0);

    action(target, "create").click();

    expect(navigateMock).toHaveBeenCalledWith("/recipe/new");
  });

  it("les CTA routent vers la création et la liste", () => {
    recipesStoreMock.recipesIndex = [
      recipe("r1", "Recette A", "2026-01-01T00:00:00.000Z"),
    ];
    recipesStoreMock.count = 1;

    const target = mountSvelte(LatestRecipesCard, {});

    action(target, "view-all").click();
    action(target, "create").click();

    expect(navigateMock).toHaveBeenCalledWith("/recipe/my");
    expect(navigateMock).toHaveBeenCalledWith("/recipe/new");
  });
});
