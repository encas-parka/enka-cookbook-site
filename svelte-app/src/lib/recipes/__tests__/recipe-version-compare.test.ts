import { describe, expect, it } from "vitest";
import {
  compareRecipeVersion,
  toVersionDisplay,
} from "../recipe-version-compare";
import type { RecipeIngredient } from "$lib/types/recipes.types";

function ingredient(
  overrides: Partial<RecipeIngredient> = {},
): RecipeIngredient {
  return {
    ref: "farine",
    name: "Farine",
    originalQuantity: 100,
    originalUnit: "gr.",
    normalizedQuantity: 100,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "feculent",
    ...overrides,
  };
}

function current(
  overrides: Partial<{
    ingredients: RecipeIngredient[];
    preparation: string | null;
    preparation24h: string | null;
  }> = {},
) {
  return {
    ingredients: [ingredient()],
    preparation: "Mélanger.",
    preparation24h: null,
    ...overrides,
  };
}

function version(
  overrides: Partial<{
    plate: number;
    ingredients: RecipeIngredient[];
    preparation: string | null;
    preparation24h: string | null;
  }> = {},
) {
  return toVersionDisplay({
    title: "Tarte",
    plate: 4,
    preparation: "Mélanger.",
    ingredients: [ingredient()],
    ...overrides,
  });
}

describe("compareRecipeVersion", () => {
  it("version identique : aucun ingrédient signalé, textes inchangés", () => {
    const result = compareRecipeVersion(current(), version());

    expect(result.changedIngredientKeys.size).toBe(0);
    expect(result.addedIngredientCount).toBe(0);
    expect(result.preparationModified).toBe(false);
    expect(result.preparation24hModified).toBe(false);
  });

  it("quantité modifiée : la ligne de la version historique est signalée", () => {
    const result = compareRecipeVersion(
      current({ ingredients: [ingredient({ normalizedQuantity: 150 })] }),
      version(),
    );

    expect(result.changedIngredientKeys.has("ref:farine")).toBe(true);
    expect(result.addedIngredientCount).toBe(0);
  });

  it("unité modifiée : signalée", () => {
    const result = compareRecipeVersion(
      current({
        ingredients: [
          ingredient({ normalizedUnit: "kg", normalizedQuantity: 0.1 }),
        ],
      }),
      version(),
    );

    expect(result.changedIngredientKeys.has("ref:farine")).toBe(true);
  });

  it("commentaire modifié : signalé", () => {
    const result = compareRecipeVersion(
      current({ ingredients: [ingredient({ comment: "tamisée" })] }),
      version(),
    );

    expect(result.changedIngredientKeys.has("ref:farine")).toBe(true);
  });

  it("ingrédient ajouté depuis : compté, pas signalé dans la version", () => {
    const result = compareRecipeVersion(
      current({
        ingredients: [
          ingredient(),
          ingredient({ ref: "sucre", name: "Sucre" }),
        ],
      }),
      version(),
    );

    expect(result.changedIngredientKeys.size).toBe(0);
    expect(result.addedIngredientCount).toBe(1);
  });

  it("ingrédient retiré depuis : la ligne historique est signalée", () => {
    const result = compareRecipeVersion(
      current({ ingredients: [] }),
      version(),
    );

    expect(result.changedIngredientKeys.has("ref:farine")).toBe(true);
  });

  it("changement de couverts seul : aucun ingrédient signalé", () => {
    const result = compareRecipeVersion(current(), version({ plate: 8 }));

    expect(result.changedIngredientKeys.size).toBe(0);
    expect(result.addedIngredientCount).toBe(0);
  });

  it("préparations modifiées : les deux champs sont signalés séparément", () => {
    const result = compareRecipeVersion(
      current({
        preparation: "Mélanger puis cuire.",
        preparation24h: "Reposer une nuit.",
      }),
      version({
        preparation: "Mélanger.",
        preparation24h: null,
      }),
    );

    expect(result.preparationModified).toBe(true);
    expect(result.preparation24hModified).toBe(true);
  });

  it("appariement par nom quand la ref est absente", () => {
    const result = compareRecipeVersion(
      current({
        ingredients: [
          ingredient({ ref: "", name: "Farine", normalizedQuantity: 150 }),
        ],
      }),
      version({
        ingredients: [ingredient({ ref: "", name: "farine" })],
      }),
    );

    expect(result.changedIngredientKeys.has("name:farine")).toBe(true);
  });
});

describe("toVersionDisplay", () => {
  it("normalise les champs absents et les ingrédients legacy", () => {
    const display = toVersionDisplay({
      title: "Tarte",
      plate: null,
      ingredients: [JSON.stringify(ingredient())],
      astuces: ["Beurrer le moule"],
    });

    expect(display.plate).toBe(1);
    expect(display.preparation).toBe("");
    expect(display.ingredients).toHaveLength(1);
    expect(display.astuces).toHaveLength(1);
    expect(display.astuces[0]?.astuce).toBe("Beurrer le moule");
  });

  it("normalise le matériel du snapshot en {ref,name}[] sans convertir le legacy string[]", () => {
    const display = toVersionDisplay({
      title: "Tarte",
      materiel: [{ ref: "gamelle", name: "Marmite" }, "Four"],
    } as never);

    expect(display.materiel).toEqual([{ ref: "gamelle", name: "Marmite" }]);
  });
});
