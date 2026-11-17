/**
 * @vitest-environment jsdom
 */

/**
 * RecipeCreatePage — duplication classique via la modale de raison (docs/svelte-app-testing.md).
 *
 * Contrat : une duplication ouvre la modale unifiée (pré-sélection
 * « adapter »), n'ouvre le formulaire qu'après confirmation, puis transmet la
 * raison et la note à la création. La convention de libellé `v{n} - {user}`
 * reste portée par le flux existant.
 */

const recipeStoreMock = vi.hoisted(() => ({
  getRecipeByUuid: vi.fn(),
  getVariantGroup: vi.fn(),
  createRecipe: vi.fn(),
  recipesIndex: [] as Array<{
    id: string;
    title: string;
    versionLabel: string | null;
  }>,
}));

const routerMock = vi.hoisted(() => ({
  navigate: vi.fn(),
  navigateTo: vi.fn(),
}));

vi.mock("$lib/router", () => ({
  route: { params: { uuid: "source000000001" } },
  navigate: routerMock.navigate,
  navigateTo: routerMock.navigateTo,
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { globalStateStub } =
    await import("$lib/test/global-state-stub.svelte");
  return { globalState: globalStateStub };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipeStoreMock,
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: {
    materiel: [],
    categories: [],
    regimes: [],
    ingredients: [],
    isInitialized: true,
    loading: false,
    initialize: vi.fn(async () => {}),
    searchIngredientsFuzzy: () => [],
    getIngredientByRef: () => undefined,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => undefined },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teams: [] },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: vi.fn(),
  resolveUserNames: vi.fn(async () => new Map()),
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { globalStateStub } from "$lib/test/global-state-stub.svelte";
import { makeRecipeRecord } from "$lib/stores/__tests__/harness/fixtures";
import RecipeCreatePage from "../RecipeCreatePage.svelte";

const SOURCE_ID = "source000000001";
const USER_ID = "user00000000001";

const SOURCE = makeRecipeRecord({
  id: SOURCE_ID,
  title: "Tarte aux pommes",
  plate: 6,
  preparation: "Éplucher les pommes.",
  typeR: "dessert",
  cuisson: false,
  serveHot: false,
  check: true,
  draft: false,
  ingredients: [
    {
      ref: "pomme",
      name: "Pomme",
      originalQuantity: 1,
      originalUnit: "kg",
      normalizedQuantity: 1,
      normalizedUnit: "kg",
      comment: "",
      allergens: [],
      type: "fruits",
    },
  ],
});

function dialog(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="dialog"]');
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  recipeStoreMock.getRecipeByUuid.mockReset();
  recipeStoreMock.getVariantGroup.mockReset();
  recipeStoreMock.createRecipe.mockReset();
  routerMock.navigate.mockReset();
  routerMock.navigateTo.mockReset();
  recipeStoreMock.getRecipeByUuid.mockResolvedValue(SOURCE);
  recipeStoreMock.getVariantGroup.mockResolvedValue({
    root: null,
    variants: [],
    isRoot: true,
  });
  recipeStoreMock.createRecipe.mockResolvedValue({
    id: "created00000001",
    title: "Tarte aux pommes maison",
  });
  globalStateStub.userId = USER_ID;
  globalStateStub.userName = "Camille";
  globalStateStub.isMobile = true;
});

afterEach(() => cleanupSvelte());

describe("RecipeCreatePage — duplication via la modale de raison", () => {
  it("pré-sélectionne « adapter » et attend la confirmation avant le formulaire", async () => {
    const target = mountSvelte(RecipeCreatePage);

    await waitForCondition(
      () => dialog(target) !== null,
      "la modale de raison s'ouvre",
      200,
      flushSync,
    );

    const adapter = target.querySelector<HTMLInputElement>(
      'input[type="radio"][value="adapter"]',
    );
    expect(adapter?.checked).toBe(true);
    expect(text(dialog(target) as HTMLElement)).toContain(
      "Créer une version de la recette",
    );

    // Tant que la modale n'est pas confirmée, aucune création ne part.
    expect(recipeStoreMock.createRecipe).not.toHaveBeenCalled();
  });

  it("transmet la raison et la note à la création", async () => {
    const target = mountSvelte(RecipeCreatePage);

    await waitForCondition(
      () => dialog(target) !== null,
      "la modale de raison s'ouvre",
      200,
      flushSync,
    );

    const note = target.querySelector<HTMLTextAreaElement>(
      '[role="dialog"] textarea',
    );
    if (!note) throw new Error("Champ de note introuvable");
    setInputValue(note, "Moins sucrée");

    getByText(dialog(target) as HTMLElement, "button", "Continuer").click();
    flushSync();

    expect(dialog(target)).toBeNull();

    const title = target.querySelector<HTMLInputElement>("#recipe-title");
    if (!title) throw new Error("Champ titre introuvable");
    setInputValue(title, "Tarte aux pommes maison");

    getByText(target, "button", "Créer la recette").click();

    await waitForCondition(
      () => recipeStoreMock.createRecipe.mock.calls.length > 0,
      "la création part",
      200,
      flushSync,
    );

    const [payload] = recipeStoreMock.createRecipe.mock.calls[0]!;
    expect(payload).toMatchObject({
      title: "Tarte aux pommes maison",
      forkReason: "adapter",
      forkNote: "Moins sucrée",
      rootRecipeId: SOURCE_ID,
      versionLabel: "v1 - Camille",
      // La duplication classique ne recopie jamais le consentement d'event.
      eventIds: [],
    });
  });
});
