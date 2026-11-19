/**
 * RecipeEditPage — validation du `versionLabel` et de l'identité de version.
 *
 * Contrat : le pattern accepte les accents français et l'apostrophe des saisons
 * dérivées (« d'été »), au même titre que le titre ; les caractères hors
 * famille restent refusés avec un message exact. L'identité d'une version est
 * le couple (titre, libellé) : une collision de couple s'affiche sur le
 * libellé, une collision de titre seul sur le titre, et une version vidée de
 * son libellé est refusée.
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
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { validateRecipe, type ValidationError } from "../RecipeEditPage";

const MESSAGE =
  "La version ne peut contenir que des lettres, chiffres, espaces, tirets et apostrophes";

function makeForm(
  versionLabel: string | null,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: "current-recipe",
    title: "Tarte aux pommes",
    versionLabel,
    rootRecipeId: null,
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
    eventIds: [],
    forkReason: null,
    forkSubReasons: null,
    manuallyAddedVariants: [],
    variantsToRemove: [],
    ...overrides,
  } as any;
}

function validate(
  versionLabel: string | null,
  overrides: Record<string, unknown> = {},
) {
  const form = makeForm(versionLabel, overrides);
  const errors = { value: {} as ValidationError };
  validateRecipe(form, errors);
  return { form, errors: errors.value };
}

function versionError(
  versionLabel: string | null,
  overrides: Record<string, unknown> = {},
): string | undefined {
  return validate(versionLabel, overrides).errors.versionLabel;
}

function index(entries: Array<Record<string, unknown>>) {
  recipesStore.recipesIndex = entries as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  recipesStore.recipesIndex = [];
});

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

  it("refuse les caractères hors famille, message exact", () => {
    expect(versionError("végétarienne!")).toBe(MESSAGE);
  });

  it("le libellé est persisté trimé", () => {
    const { form } = validate("  corrigée  ");
    expect(form.versionLabel).toBe("corrigée");
  });

  it("un libellé fait d'espaces vaut absence", () => {
    expect(versionError("   ")).toBeUndefined();
  });
});

describe("validateRecipe — identité de version", () => {
  it("une version vidée de son libellé est refusée", () => {
    expect(versionError("", { rootRecipeId: "root-recipe" })).toBe(
      "Le libellé de version est obligatoire",
    );
    expect(versionError(null, { rootRecipeId: "root-recipe" })).toBe(
      "Le libellé de version est obligatoire",
    );
  });

  it("une racine de groupe (rootRecipeId = id) sans libellé reste valide", () => {
    expect(
      versionError(null, {
        id: "root-recipe",
        rootRecipeId: "root-recipe",
      }),
    ).toBeUndefined();
  });

  it("une recette de base sans libellé reste valide", () => {
    expect(versionError(null)).toBeUndefined();
  });
});

describe("validateRecipe — unicité", () => {
  it("couple déjà pris : l'erreur appartient au libellé, pas au titre", () => {
    index([
      {
        id: "other-recipe",
        title: "Tarte aux pommes",
        versionLabel: "corrigée",
      },
    ]);

    const { errors } = validate(" CORRIGÉE ", { rootRecipeId: "root-recipe" });

    expect(errors.versionLabel).toBe(
      "Une recette avec ce nom et cette version existe déjà",
    );
    expect(errors.title).toBeUndefined();
  });

  it("même titre sans version des deux côtés : l'erreur reste sur le titre", () => {
    index([
      { id: "other-recipe", title: "Tarte aux pommes", versionLabel: null },
    ]);

    const { errors } = validate(null);

    expect(errors.title).toBe("Une recette porte déjà ce nom (sans version)");
    expect(errors.versionLabel).toBeUndefined();
  });

  it("même titre, libellés différents : aucun conflit", () => {
    index([
      {
        id: "other-recipe",
        title: "Tarte aux pommes",
        versionLabel: "économique",
      },
    ]);

    expect(
      versionError("corrigée", { rootRecipeId: "root-recipe" }),
    ).toBeUndefined();
    expect(
      versionError("économique-2", { rootRecipeId: "root-recipe" }),
    ).toBeUndefined();
  });

  it("une version ne conflicte pas avec la recette de base du même titre", () => {
    index([
      { id: "other-recipe", title: "Tarte aux pommes", versionLabel: null },
    ]);

    expect(
      versionError("corrigée", { rootRecipeId: "root-recipe" }),
    ).toBeUndefined();
  });

  it("la recette elle-même n'est jamais son propre conflit", () => {
    index([
      {
        id: "current-recipe",
        title: "Tarte aux pommes",
        versionLabel: "corrigée",
      },
    ]);

    expect(
      versionError("corrigée", { rootRecipeId: "root-recipe" }),
    ).toBeUndefined();
  });
});
