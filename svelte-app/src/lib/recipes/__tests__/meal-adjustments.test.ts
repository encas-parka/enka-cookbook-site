/**
 * Ajustements d'ingrédients pour un repas (`meal-adjustments.ts`) — domaine pur.
 *
 * Contrats épinglés : substitution en place par le snapshot, omission
 * retirée des lignes effectives, orphelin inerte mais retourné, dernier
 * ajustement d'une même ref gagnant, aucun repli sur le nom (la clé est
 * la ref), entrées jamais mutées.
 */

import { describe, expect, it } from "vitest";
import {
  applyMealIngredientAdjustments,
  toBaseQuantity,
  toDisplayedQuantity,
} from "../meal-adjustments";
import type { MealIngredientAdjustment } from "$lib/types/events.d";
import type { RecipeIngredient } from "$lib/types/recipes.types";

function ing(overrides: Partial<RecipeIngredient>): RecipeIngredient {
  return {
    ref: "",
    name: "Ingrédient",
    originalQuantity: overrides.normalizedQuantity ?? 0,
    originalUnit: overrides.normalizedUnit ?? "gr.",
    normalizedQuantity: 0,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "autres",
    ...overrides,
  };
}

function lignes(): RecipeIngredient[] {
  return [
    ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
    ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 50 }),
    ing({
      ref: "lait",
      name: "Lait",
      normalizedQuantity: 500,
      normalizedUnit: "ml",
    }),
  ];
}

const margarine = ing({
  ref: "margarine",
  name: "Margarine",
  normalizedQuantity: 50,
});

describe("applyMealIngredientAdjustments — substitutions et omissions", () => {
  it("substitution : la ligne est remplacée en place par le snapshot, l'ordre est préservé", () => {
    const result = applyMealIngredientAdjustments(lignes(), [
      { ref: "beurre", mode: "substituted", replacement: margarine },
    ]);

    expect(result.effective.map((i) => i.name)).toEqual([
      "Farine",
      "Margarine",
      "Lait",
    ]);
    expect(result.effective[1]).toEqual(margarine);
    expect(result.orphaned).toEqual([]);
  });

  it("omission : la ligne est retirée des lignes effectives", () => {
    const result = applyMealIngredientAdjustments(lignes(), [
      { ref: "beurre", mode: "omitted" },
    ]);

    expect(result.effective.map((i) => i.name)).toEqual(["Farine", "Lait"]);
    expect(result.orphaned).toEqual([]);
  });

  it("les lignes et les ajustements d'entrée ne sont pas mutés", () => {
    const ingredients = lignes();
    const adjustments: MealIngredientAdjustment[] = [
      { ref: "beurre", mode: "omitted" },
    ];

    applyMealIngredientAdjustments(ingredients, adjustments);

    expect(ingredients.map((i) => i.name)).toEqual([
      "Farine",
      "Beurre",
      "Lait",
    ]);
    expect(adjustments).toEqual([{ ref: "beurre", mode: "omitted" }]);
  });
});

describe("applyMealIngredientAdjustments — orphelins", () => {
  it("ref absente des lignes : ajustement inerte, retourné dans orphaned avec sa note", () => {
    const adjustments: MealIngredientAdjustment[] = [
      { ref: "sucre", mode: "omitted", note: "déjà sucré" },
      { ref: "sel", mode: "substituted", replacement: margarine },
    ];

    const result = applyMealIngredientAdjustments(lignes(), adjustments);

    expect(result.effective.map((i) => i.name)).toEqual([
      "Farine",
      "Beurre",
      "Lait",
    ]);
    expect(result.orphaned).toEqual(adjustments);
  });

  it("aucun repli sur le nom : une ref sans correspondance reste orpheline parmi des lignes sans ref", () => {
    const ingredients = [
      ing({ ref: "", name: "Beurre", normalizedQuantity: 50 }),
      ing({ ref: "", name: "Farine", normalizedQuantity: 300 }),
    ];
    const adjustments: MealIngredientAdjustment[] = [
      { ref: "beurre", mode: "substituted", replacement: margarine },
    ];

    const result = applyMealIngredientAdjustments(ingredients, adjustments);

    expect(result.effective.map((i) => i.name)).toEqual(["Beurre", "Farine"]);
    expect(result.orphaned).toEqual(adjustments);
  });

  it("un ajustement à ref vide n'a pas de clé : orphelin, jamais apparié à une ligne sans ref", () => {
    const ingredients = [
      ing({ ref: "", name: "Beurre", normalizedQuantity: 50 }),
    ];
    const adjustments: MealIngredientAdjustment[] = [
      { ref: "", mode: "omitted" },
    ];

    const result = applyMealIngredientAdjustments(ingredients, adjustments);

    expect(result.effective.map((i) => i.name)).toEqual(["Beurre"]);
    expect(result.orphaned).toEqual(adjustments);
  });
});

describe("applyMealIngredientAdjustments — doublons de ref", () => {
  it("le dernier ajustement d'une même ref gagne, dans les deux sens", () => {
    const ingredients = [
      ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
      ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 50 }),
    ];
    const huile = ing({ ref: "huile", name: "Huile", normalizedQuantity: 40 });
    const adjustments: MealIngredientAdjustment[] = [
      // Farine : substituée puis omise → omise.
      { ref: "farine", mode: "substituted", replacement: margarine },
      // Beurre : omis puis substitué → substitué.
      { ref: "beurre", mode: "omitted" },
      { ref: "farine", mode: "omitted" },
      { ref: "beurre", mode: "substituted", replacement: huile },
    ];

    const result = applyMealIngredientAdjustments(ingredients, adjustments);

    expect(result.effective.map((i) => i.name)).toEqual(["Huile"]);
    expect(result.effective[0]).toEqual(huile);
    expect(result.orphaned).toEqual([]);
  });
});

describe("applyMealIngredientAdjustments — sans ajustement", () => {
  it("tableau vide : les lignes telles quelles, aucun orphelin", () => {
    const ingredients = lignes();

    const result = applyMealIngredientAdjustments(ingredients, []);

    expect(result.effective).toEqual(ingredients);
    expect(result.orphaned).toEqual([]);
  });

  it("ajustements absents (omission du paramètre, undefined, null) : les lignes telles quelles", () => {
    const ingredients = lignes();

    expect(applyMealIngredientAdjustments(ingredients).effective).toEqual(
      ingredients,
    );
    expect(
      applyMealIngredientAdjustments(ingredients, undefined).effective,
    ).toEqual(ingredients);
    expect(applyMealIngredientAdjustments(ingredients, null).orphaned).toEqual(
      [],
    );
  });
});

describe("quantités de repas — conversion aller-retour", () => {
  it("la quantité affichée est celle de la recette multipliée par le facteur", () => {
    expect(toDisplayedQuantity(2, 3)).toBe(6);
    expect(toDisplayedQuantity(0.5, 2)).toBe(1);
  });

  it("la quantité stockée revient au référentiel de la recette", () => {
    expect(toBaseQuantity(6, 3)).toBe(2);
    expect(toBaseQuantity(5, 1.5)).toBe(3.333);
  });

  it("l'aller-retour saisie → stockage → saisie ne dérive pas", () => {
    // 5 c. à soupe pour 18 couverts d'une recette de 12 : 3,333 stockés,
    // réaffichés 5 — l'arrondi de stockage à trois décimales suffit.
    const base = toBaseQuantity(5, 1.5);
    expect(toDisplayedQuantity(base, 1.5)).toBe(5);
  });

  it("facteur neutre ou invalide : la quantité passe telle quelle", () => {
    expect(toDisplayedQuantity(4, 1)).toBe(4);
    expect(toBaseQuantity(4, 1)).toBe(4);
    expect(toBaseQuantity(4, 0)).toBe(4);
    expect(toDisplayedQuantity(4, Number.NaN)).toBe(4);
  });
});
