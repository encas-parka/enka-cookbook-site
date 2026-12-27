import { describe, it, expect, vi } from "vitest";

// products-display importe des icônes @lucide/svelte (composants, non compilés
// par vitest) — mock de la liste exportée utilisée par getProductTypeInfo
vi.mock("@lucide/svelte", () => ({
  Bean: {},
  Beef: {},
  Carrot: {},
  CandyCane: {},
  Egg: {},
  ChefHat: {},
  Leaf: {},
  Refrigerator: {},
  Package: {},
}));

import {
  formatPurchasesWithBadges,
  getProductTypeInfo,
  getProductTypeRawKey,
  groupIngredientsByType,
} from "../products-display";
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
    type: "sec",
    ...overrides,
  };
}

// Les badges consommés par ProductCard / ProductCardCompact : prouve que la
// date de livraison y est affichée formatée, jamais au format brut PocketBase
describe("getProductTypeInfo — rayon non-alimentaire", () => {
  it("affiche « Non-alimentaire » et se résout dans les deux sens", () => {
    expect(getProductTypeInfo("non-alimentaire").displayName).toBe(
      "Non-alimentaire",
    );
    expect(getProductTypeRawKey("Non-alimentaire")).toBe("non-alimentaire");
    // distinct du fourre-tout alimentaire existant
    expect(getProductTypeInfo("autres").displayName).toBe("Autres");
  });
});

describe("formatPurchasesWithBadges", () => {
  it("formate deliveryDate (fr-FR) et n'expose jamais le format brut PB", () => {
    const [badge] = formatPurchasesWithBadges([
      {
        status: "ordered",
        unit: "unit",
        quantity: 2,
        deliveryDate: "2026-05-08 00:00:00.000Z",
      },
    ]);

    expect(badge.deliveryDate).toBeDefined();
    expect(badge.deliveryDate).toMatch(/[a-zà-ÿ]/i);
    expect(badge.deliveryDate).not.toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(badge.deliveryDate).not.toContain(":");
  });

  it("laisse deliveryDate indéfini sans date de livraison", () => {
    const [badge] = formatPurchasesWithBadges([
      { status: "ordered", unit: "unit", quantity: 1, deliveryDate: "" },
    ]);

    expect(badge.deliveryDate).toBeUndefined();
  });
});

describe("groupIngredientsByType", () => {
  it("regroupe par rayon dans l'ordre canonique, indépendamment de l'ordre des lignes", () => {
    const lines = [
      ingredient({ ref: "sel", name: "Sel", type: "epices" }),
      ingredient({ ref: "poulet", name: "Poulet", type: "animaux" }),
      ingredient({ ref: "carotte", name: "Carotte", type: "legumes" }),
      ingredient({ ref: "beurre", name: "Beurre", type: "frais" }),
    ];

    const groups = groupIngredientsByType(lines);
    expect(groups.map(([type]) => type)).toEqual([
      "legumes",
      "animaux",
      "frais",
      "epices",
    ]);
    expect(groups.map(([, items]) => items.map((i) => i.ref))).toEqual([
      ["carotte"],
      ["poulet"],
      ["beurre"],
      ["sel"],
    ]);

    const reordered = groupIngredientsByType([...lines].reverse());
    expect(reordered.map(([type]) => type)).toEqual(
      groups.map(([type]) => type),
    );
  });

  it("conserve l'ordre des lignes dans un rayon et rabat les types vides sur « autres »", () => {
    const groups = groupIngredientsByType([
      ingredient({ ref: "a", name: "A", type: "" }),
      ingredient({ ref: "b", name: "B", type: "sec" }),
      ingredient({ ref: "c", name: "C", type: "sec" }),
    ]);

    expect(groups.map(([type]) => type)).toEqual(["sec", "autres"]);
    expect(groups[0]![1].map((i) => i.ref)).toEqual(["b", "c"]);
  });

  it("rejette les types inconnus en fin, par ordre alphabétique de libellé", () => {
    const groups = groupIngredientsByType([
      ingredient({ ref: "z", name: "Z", type: "zebra" }),
      ingredient({ ref: "a", name: "A", type: "alpha" }),
      ingredient({ ref: "l", name: "L", type: "legumes" }),
    ]);

    expect(groups.map(([type]) => type)).toEqual(["legumes", "alpha", "zebra"]);
  });
});
