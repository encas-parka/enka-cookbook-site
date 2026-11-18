/**
 * RecipeEditPage — validation du `versionLabel` (patterns d'édition).
 *
 * Contrat : le pattern accepte les accents français et l'apostrophe des saisons
 * dérivées (« d'été »), au même titre que le titre ; les caractères hors
 * famille restent refusés avec le message historique.
 */

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { globalStateStub } =
    await import("$lib/test/global-state-stub.svelte");
  return { globalState: globalStateStub };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: { recipesIndex: [] },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { validateRecipe, type ValidationError } from "../RecipeEditPage";

const MESSAGE =
  "La version ne peut contenir que des caractères alphanumériques, des espaces et des tirets";

function makeForm(versionLabel: string | null) {
  return {
    title: "Tarte aux pommes",
    versionLabel,
    ingredients: [],
    astuces: [],
    prepAlt: [],
    typeR: "dessert",
    cuisson: false,
    serveHot: false,
    check: true,
    plate: 6,
    quantite_desc: "",
    description: "",
    region: "",
    draft: false,
    teams: null,
    status: "public",
    rootRecipeId: null,
    eventIds: [],
    forkReason: null,
    forkSubReasons: null,
    manuallyAddedVariants: [],
    variantsToRemove: [],
  } as any;
}

function versionError(versionLabel: string | null): string | undefined {
  const errors = { value: {} as ValidationError };
  validateRecipe(makeForm(versionLabel), errors);
  return errors.value.versionLabel;
}

beforeEach(() => vi.clearAllMocks());

describe("validateRecipe — versionLabel", () => {
  it("accepte les labels accentués dérivés", () => {
    expect(versionError("végétarienne")).toBeUndefined();
    expect(versionError("corrigée")).toBeUndefined();
    expect(versionError("végane")).toBeUndefined();
  });

  it("accepte l'apostrophe des saisons dérivées", () => {
    expect(versionError("d'été")).toBeUndefined();
  });

  it("accepte les labels existants et l'absence de label", () => {
    expect(versionError("v2 - Camille")).toBeUndefined();
    expect(versionError("v1-ev-fete-des-voisins")).toBeUndefined();
    expect(versionError(null)).toBeUndefined();
  });

  it("refuse les caractères hors famille, message inchangé", () => {
    expect(versionError("végétarienne!")).toBe(MESSAGE);
  });
});
