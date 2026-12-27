/**
 * @vitest-environment happy-dom
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import type { RecipeIngredient } from "$lib/types/recipes.types";
import RecipeIngredientsList from "../RecipeIngredientsList.svelte";

afterEach(cleanupSvelte);

function ingredient(type: string, name: string): RecipeIngredient {
  return {
    ref: name,
    name,
    originalQuantity: 1,
    originalUnit: "u.",
    normalizedQuantity: 1,
    normalizedUnit: "u.",
    comment: "",
    allergens: [],
    type,
  };
}

describe("RecipeIngredientsList — ordre des fieldsets de rayon", () => {
  it("affiche les rayons dans l'ordre canonique, indépendamment de l'ordre des lignes", () => {
    const target = mountSvelte(RecipeIngredientsList, {
      ingredients: [
        ingredient("epices", "Sel"),
        ingredient("animaux", "Poulet"),
        ingredient("sec", "Riz"),
        ingredient("legumes", "Carotte"),
      ],
      servings: 4,
      defaultServings: 4,
    });

    const sections = [...target.querySelectorAll("fieldset[data-section]")].map(
      (el) => el.getAttribute("data-section"),
    );

    expect(sections).toEqual(["legumes", "animaux", "sec", "epices"]);
  });
});
