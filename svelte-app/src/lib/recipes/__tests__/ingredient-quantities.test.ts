/**
 * Conversions de quantités de recette (`ingredient-quantities.ts`).
 *
 * Table de référence du calcul nutrition / coût : masses directes, volumes et
 * densités, pièces via `UnitConverter`, bottes d'herbes, puis valorisation au
 * kg / l / unité. Chaque cas non convertible doit rendre son motif, sans
 * jamais produire une valeur inventée.
 */

import { describe, it, expect } from "vitest";
import {
  bunchWeight,
  isUnquantifiedUnit,
  knownLiquidDensity,
  liquidDensity,
  toGrams,
  toMeasure,
  toPriceQuantity,
} from "../ingredient-quantities";
import type { PricePer } from "$lib/types/ingredient-estimates";
import type { RecipeIngredient } from "$lib/types/recipes.types";

function ing(overrides: Partial<RecipeIngredient>): RecipeIngredient {
  return {
    ref: "ref-test",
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

function gramsOf(overrides: Partial<RecipeIngredient>): number {
  const result = toGrams(ing(overrides));
  if (!result.ok) throw new Error(`conversion inattendue : ${result.reason}`);
  return result.grams;
}

function reasonOf(overrides: Partial<RecipeIngredient>): string {
  const result = toGrams(ing(overrides));
  if (result.ok) throw new Error(`conversion inattendue : ${result.grams}`);
  return result.reason;
}

// =============================================================================
// MASSE EN GRAMMES
// =============================================================================

interface GramsCase {
  label: string;
  name: string;
  quantity: number;
  unit: string;
  expected: number;
}

const GRAMS_CASES: GramsCase[] = [
  {
    label: "gr. direct",
    name: "Tomate",
    quantity: 200,
    unit: "gr.",
    expected: 200,
  },
  {
    label: "g direct",
    name: "Tomate",
    quantity: 250,
    unit: "g",
    expected: 250,
  },
  {
    label: "kg × 1000",
    name: "Pomme de terre",
    quantity: 1.5,
    unit: "kg",
    expected: 1500,
  },
  {
    label: "ml huile (0,92)",
    name: "Huile d'olive",
    quantity: 100,
    unit: "ml",
    expected: 92,
  },
  {
    label: "ml lait (1,03)",
    name: "Lait demi-écrémé",
    quantity: 250,
    unit: "ml",
    expected: 257.5,
  },
  {
    label: "liquide inconnu (1,0)",
    name: "Bouillon de légumes",
    quantity: 200,
    unit: "ml",
    expected: 200,
  },
  {
    label: "l. × 1000 puis densité",
    name: "Jus d'orange",
    quantity: 0.5,
    unit: "l.",
    expected: 520,
  },
  {
    label: "cl → ml puis densité",
    name: "Crème fraîche",
    quantity: 20,
    unit: "cl",
    expected: 200,
  },
  {
    label: "café de sucre",
    name: "Sucre",
    quantity: 1,
    unit: "café",
    expected: 5,
  },
  {
    label: "soupe d'huile (ml → densité)",
    name: "Huile d'olive",
    quantity: 1,
    unit: "cuillère à soupe",
    expected: 13.8,
  },
  { label: "pincée", name: "Sel", quantity: 2, unit: "pincées", expected: 0.8 },
  {
    label: "gousse d'ail",
    name: "Ail",
    quantity: 2,
    unit: "gousse·s",
    expected: 13,
  },
  {
    label: "tête d'ail",
    name: "Ail",
    quantity: 1,
    unit: "tête·s",
    expected: 80,
  },
  { label: "œuf 50 g", name: "Œuf", quantity: 1, unit: "unité", expected: 50 },
  {
    label: "banane 120 g",
    name: "Banane",
    quantity: 1,
    unit: "unité",
    expected: 120,
  },
  {
    label: "pomme de terre 150 g",
    name: "Pommes de terre",
    quantity: 3,
    unit: "unité",
    expected: 450,
  },
  {
    label: "patate douce 200 g",
    name: "Patate douce",
    quantity: 1,
    unit: "unité",
    expected: 200,
  },
  {
    label: "chou 800 g",
    name: "Chou vert",
    quantity: 1,
    unit: "unité",
    expected: 800,
  },
  {
    label: "concombre 200 g",
    name: "Concombre",
    quantity: 1,
    unit: "unité",
    expected: 200,
  },
  {
    label: "botte de persil 30 g",
    name: "Persil",
    quantity: 1,
    unit: "bottes",
    expected: 30,
  },
  {
    label: "persil plat",
    name: "Persil plat",
    quantity: 1,
    unit: "bottes",
    expected: 30,
  },
  {
    label: "botte de coriandre 30 g",
    name: "Coriandre",
    quantity: 1,
    unit: "bottes",
    expected: 30,
  },
  {
    label: "botte de menthe 20 g",
    name: "Menthe",
    quantity: 1,
    unit: "bottes",
    expected: 20,
  },
  {
    label: "botte de basilic 20 g",
    name: "Basilic",
    quantity: 1,
    unit: "bottes",
    expected: 20,
  },
  {
    label: "botte de ciboulette 20 g",
    name: "Ciboulette",
    quantity: 1,
    unit: "bottes",
    expected: 20,
  },
  {
    label: "botte d'aneth 20 g",
    name: "Aneth",
    quantity: 1,
    unit: "bottes",
    expected: 20,
  },
  {
    label: "botte de thym 10 g",
    name: "Thym",
    quantity: 1,
    unit: "bottes",
    expected: 10,
  },
  {
    label: "botte de romarin 10 g",
    name: "Romarin",
    quantity: 1,
    unit: "bottes",
    expected: 10,
  },
];

describe("toGrams — masse exploitable", () => {
  it.each(GRAMS_CASES)("$label", ({ name, quantity, unit, expected }) => {
    expect(
      gramsOf({ name, normalizedQuantity: quantity, normalizedUnit: unit }),
    ).toBeCloseTo(expected, 6);
  });
});

interface FailureCase {
  label: string;
  name: string;
  quantity: number;
  unit: string;
  expected: string;
}

const FAILURE_CASES: FailureCase[] = [
  {
    label: "botte d'épinards sans poids",
    name: "Épinards",
    quantity: 1,
    unit: "bottes",
    expected: "no-conversion",
  },
  {
    label: "pièce sans règle",
    name: "Mangue",
    quantity: 1,
    unit: "unité",
    expected: "no-conversion",
  },
  {
    label: "œuf de caille",
    name: "Œuf de caille",
    quantity: 1,
    unit: "unité",
    expected: "no-conversion",
  },
  {
    label: "gousse non-ail",
    name: "Vanille",
    quantity: 2,
    unit: "gousse·s",
    expected: "no-conversion",
  },
  {
    label: "unité vide",
    name: "Farine",
    quantity: 100,
    unit: "",
    expected: "no-conversion",
  },
  {
    label: "unité inconnue",
    name: "Farine",
    quantity: 1,
    unit: "sachet",
    expected: "no-conversion",
  },
  {
    label: "quantité nulle",
    name: "Tomate",
    quantity: 0,
    unit: "gr.",
    expected: "zero-quantity",
  },
  {
    label: "quantité négative",
    name: "Tomate",
    quantity: -5,
    unit: "gr.",
    expected: "zero-quantity",
  },
  {
    label: "quantité NaN",
    name: "Tomate",
    quantity: Number.NaN,
    unit: "gr.",
    expected: "zero-quantity",
  },
  {
    label: "au goût",
    name: "Sel",
    quantity: 1,
    unit: "au goût",
    expected: "unquantified",
  },
];

describe("toGrams — non calculable", () => {
  it.each(FAILURE_CASES)("$label", ({ name, quantity, unit, expected }) => {
    expect(
      reasonOf({ name, normalizedQuantity: quantity, normalizedUnit: unit }),
    ).toBe(expected);
  });
});

describe("toMeasure — dimension", () => {
  it("masse en grammes", () => {
    expect(
      toMeasure(ing({ normalizedQuantity: 200, normalizedUnit: "gr." })),
    ).toEqual({
      ok: true,
      measure: { kind: "mass", grams: 200 },
    });
  });

  it("volume en millilitres", () => {
    expect(
      toMeasure(ing({ normalizedQuantity: 0.5, normalizedUnit: "l." })),
    ).toEqual({
      ok: true,
      measure: { kind: "volume", millilitres: 500 },
    });
  });

  it("décompte d'unités", () => {
    expect(
      toMeasure(ing({ normalizedQuantity: 2, normalizedUnit: "unité" })),
    ).toEqual({
      ok: true,
      measure: { kind: "count", units: 2 },
    });
  });

  it("botte convertie en masse", () => {
    expect(
      toMeasure(
        ing({
          name: "Persil",
          normalizedQuantity: 1,
          normalizedUnit: "bottes",
        }),
      ),
    ).toEqual({ ok: true, measure: { kind: "mass", grams: 30 } });
  });
});

// =============================================================================
// VALEUR POUR UN PRIX
// =============================================================================

interface PriceCase {
  label: string;
  name: string;
  quantity: number;
  unit: string;
  pricePer: PricePer;
  expected: number;
}

const PRICE_CASES: PriceCase[] = [
  {
    label: "kg × gr.",
    name: "Tomate",
    quantity: 500,
    unit: "gr.",
    pricePer: "kg",
    expected: 0.5,
  },
  {
    label: "kg × kg",
    name: "Tomate",
    quantity: 1,
    unit: "kg",
    pricePer: "kg",
    expected: 1,
  },
  {
    label: "kg × ml (densité liquide)",
    name: "Lait",
    quantity: 250,
    unit: "ml",
    pricePer: "kg",
    expected: 0.2575,
  },
  {
    label: "kg × bottes (poids de botte)",
    name: "Persil",
    quantity: 1,
    unit: "bottes",
    pricePer: "kg",
    expected: 0.03,
  },
  {
    label: "l × ml",
    name: "Lait",
    quantity: 250,
    unit: "ml",
    pricePer: "l",
    expected: 0.25,
  },
  {
    label: "l × gr. (densité connue)",
    name: "Lait",
    quantity: 1030,
    unit: "gr.",
    pricePer: "l",
    expected: 1,
  },
  {
    label: "l × huile au gramme",
    name: "Huile d'olive",
    quantity: 920,
    unit: "gr.",
    pricePer: "l",
    expected: 1,
  },
  {
    label: "l × cl",
    name: "Jus d'orange",
    quantity: 25,
    unit: "cl",
    pricePer: "l",
    expected: 0.25,
  },
  {
    label: "unit × unité",
    name: "Œuf",
    quantity: 6,
    unit: "unité",
    pricePer: "unit",
    expected: 6,
  },
  {
    label: "kg × pièce au poids connu",
    name: "Œuf",
    quantity: 6,
    unit: "unité",
    pricePer: "kg",
    expected: 0.3,
  },
];

describe("toPriceQuantity — valorisation", () => {
  it.each(PRICE_CASES)(
    "$label",
    ({ name, quantity, unit, pricePer, expected }) => {
      const result = toPriceQuantity(
        ing({ name, normalizedQuantity: quantity, normalizedUnit: unit }),
        pricePer,
      );
      if (!result.ok)
        throw new Error(`valorisation inattendue : ${result.reason}`);
      expect(result.quantity).toBeCloseTo(expected, 6);
    },
  );
});

interface IncompatibleCase {
  label: string;
  name: string;
  quantity: number;
  unit: string;
  pricePer: PricePer;
  expected: string;
}

const INCOMPATIBLE_CASES: IncompatibleCase[] = [
  {
    label: "botte à l'unité",
    name: "Persil",
    quantity: 1,
    unit: "bottes",
    pricePer: "unit",
    expected: "unit-incompatible",
  },
  {
    label: "gousse à l'unité",
    name: "Ail",
    quantity: 2,
    unit: "gousse·s",
    pricePer: "unit",
    expected: "unit-incompatible",
  },
  {
    label: "masse à l'unité",
    name: "Farine",
    quantity: 100,
    unit: "gr.",
    pricePer: "unit",
    expected: "unit-incompatible",
  },
  {
    label: "masse → volume sans densité connue",
    name: "Farine",
    quantity: 500,
    unit: "gr.",
    pricePer: "l",
    expected: "unit-incompatible",
  },
  {
    label: "pièce au kg",
    name: "Mangue",
    quantity: 1,
    unit: "unité",
    pricePer: "kg",
    expected: "no-conversion",
  },
  {
    label: "au goût",
    name: "Sel",
    quantity: 1,
    unit: "au goût",
    pricePer: "kg",
    expected: "unquantified",
  },
  {
    label: "quantité nulle",
    name: "Tomate",
    quantity: 0,
    unit: "gr.",
    pricePer: "kg",
    expected: "zero-quantity",
  },
];

describe("toPriceQuantity — non valorisable", () => {
  it.each(INCOMPATIBLE_CASES)(
    "$label",
    ({ name, quantity, unit, pricePer, expected }) => {
      const result = toPriceQuantity(
        ing({ name, normalizedQuantity: quantity, normalizedUnit: unit }),
        pricePer,
      );
      if (result.ok)
        throw new Error(`valorisation inattendue : ${result.quantity}`);
      expect(result.reason).toBe(expected);
    },
  );
});

// =============================================================================
// TABLES
// =============================================================================

describe("tables de conversion", () => {
  it("densité connue par nom", () => {
    expect(liquidDensity("Huile de tournesol")).toBe(0.92);
    expect(liquidDensity("Miel liquide")).toBe(1.42);
    expect(liquidDensity("Sauce soja")).toBe(1.2);
    expect(liquidDensity("Vinaigre de cidre")).toBe(1.01);
    expect(liquidDensity("Jus de citron")).toBe(1.04);
    expect(liquidDensity("Lait entier")).toBe(1.03);
    expect(liquidDensity("Crème fraîche")).toBe(1);
  });

  it("densité par défaut pour un liquide inconnu", () => {
    expect(liquidDensity("Bouillon de légumes")).toBe(1);
    expect(knownLiquidDensity("Bouillon de légumes")).toBeNull();
    expect(knownLiquidDensity("Huile d'olive")).toBe(0.92);
  });

  it("poids de botte inconnu", () => {
    expect(bunchWeight("Épinards")).toBeNull();
    expect(bunchWeight("")).toBeNull();
    expect(bunchWeight("Persil frisé")).toBe(30);
  });

  it("détection « au goût »", () => {
    expect(isUnquantifiedUnit("au goût")).toBe(true);
    expect(isUnquantifiedUnit("Au Goût")).toBe(true);
    expect(isUnquantifiedUnit("gr.")).toBe(false);
    expect(isUnquantifiedUnit("")).toBe(false);
  });
});
