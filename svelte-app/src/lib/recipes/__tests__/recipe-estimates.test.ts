/**
 * Calcul pur « nutrition et coût » (`recipe-estimates.ts`).
 *
 * Cas tabulaires, sans DOM ni réseau : jointure par `ref`, conversions en
 * grammes, couverture hors « au goût », propagation des `null`, deux qualités
 * d'estimation, fourchettes p10–p90, confiance agrégée et scaling des couverts.
 */

import { describe, it, expect } from "vitest";
import {
  computeNutritionEstimate,
  computePriceEstimate,
  totalForServings,
} from "../recipe-estimates";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
  NutritionValues,
  PriceQuality,
} from "$lib/types/ingredient-estimates";
import type { RecipeIngredient } from "$lib/types/recipes.types";

// =============================================================================
// FIXTURES
// =============================================================================

const UPDATED =
  "2026-11-24 10:00:00.000Z" as CachedIngredientNutrition["updated"];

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

function nutritionValues(
  overrides: Partial<NutritionValues> = {},
): NutritionValues {
  return {
    energyKcal: 0,
    proteinG: 0,
    carbohydrateG: 0,
    sugarsG: 0,
    fatG: 0,
    saturatedFatG: 0,
    fiberG: 0,
    saltG: 0,
    ...overrides,
  };
}

function nutritionRow(
  ref: string,
  values: NutritionValues | null,
  overrides: Partial<CachedIngredientNutrition> = {},
): CachedIngredientNutrition {
  return {
    id: `nut-${ref}`,
    ref,
    values,
    source: "ciqual",
    confidence: "A",
    updated: UPDATED,
    ...overrides,
  };
}

function priceRow(
  ref: string,
  quality: PriceQuality,
  overrides: Partial<CachedIngredientPrice> = {},
): CachedIngredientPrice {
  return {
    id: `price-${ref}-${quality}`,
    ref,
    country: "FR",
    currency: "EUR",
    quality,
    pricePer: "kg",
    median: 10,
    p10: 8,
    p90: 12,
    confidence: "A",
    snapshotDate: "2026-11-23",
    updated: UPDATED,
    ...overrides,
  };
}

const QUALITIES: readonly PriceQuality[] = ["conventional", "organic"];

// =============================================================================
// NUTRITION
// =============================================================================

describe("computeNutritionEstimate — conversions et division par couvert", () => {
  it("grammes directs, divisés par les couverts", () => {
    const ingredients = [
      ing({
        ref: "tomate",
        name: "Tomate",
        normalizedQuantity: 200,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      nutritionRow(
        "tomate",
        nutritionValues({ energyKcal: 20, proteinG: 1, fatG: 0.2 }),
      ),
    ];

    const estimation = computeNutritionEstimate(ingredients, 4, rows);

    expect(estimation.includedCount).toBe(1);
    expect(estimation.countableCount).toBe(1);
    expect(estimation.missing).toEqual([]);
    expect(estimation.unquantified).toEqual([]);
    expect(estimation.values.energyKcal.perCover).toBeCloseTo(10, 10);
    expect(estimation.values.proteinG.perCover).toBeCloseTo(0.5, 10);
    expect(estimation.values.fatG.perCover).toBeCloseTo(0.1, 10);
    expect(estimation.values.energyKcal.partial).toBe(false);
  });

  it("kg converti en grammes", () => {
    const ingredients = [
      ing({
        ref: "pdt",
        name: "Pomme de terre",
        normalizedQuantity: 1,
        normalizedUnit: "kg",
      }),
    ];
    const rows = [nutritionRow("pdt", nutritionValues({ energyKcal: 80 }))];

    const estimation = computeNutritionEstimate(ingredients, 2, rows);

    // 1000 g × 80 kcal / 100 g = 800 kcal, / 2 couverts
    expect(estimation.values.energyKcal.perCover).toBeCloseTo(400, 10);
  });

  it("ml d'huile convertis par la densité", () => {
    const ingredients = [
      ing({
        ref: "huile",
        name: "Huile d'olive",
        normalizedQuantity: 100,
        normalizedUnit: "ml",
      }),
    ];
    const rows = [nutritionRow("huile", nutritionValues({ energyKcal: 900 }))];

    const estimation = computeNutritionEstimate(ingredients, 2, rows);

    // 100 ml × 0,92 = 92 g ; 92 × 900 / 100 = 828 kcal, / 2
    expect(estimation.values.energyKcal.perCover).toBeCloseTo(414, 10);
  });

  it("liquide inconnu converti à la densité 1,0", () => {
    const ingredients = [
      ing({
        ref: "bouillon",
        name: "Bouillon de légumes",
        normalizedQuantity: 200,
        normalizedUnit: "ml",
      }),
    ];
    const rows = [
      nutritionRow("bouillon", nutritionValues({ energyKcal: 10 })),
    ];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    expect(estimation.values.energyKcal.perCover).toBeCloseTo(20, 10);
  });

  it("œufs à l'unité convertis par le poids pièce", () => {
    const ingredients = [
      ing({
        ref: "oeuf",
        name: "Œuf",
        normalizedQuantity: 2,
        normalizedUnit: "unité",
      }),
    ];
    const rows = [nutritionRow("oeuf", nutritionValues({ proteinG: 13 }))];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    // 2 × 50 g = 100 g ; 100 × 13 / 100 = 13 g
    expect(estimation.values.proteinG.perCover).toBeCloseTo(13, 10);
  });

  it("botte de persil convertie en grammes", () => {
    const ingredients = [
      ing({
        ref: "persil",
        name: "Persil",
        normalizedQuantity: 1,
        normalizedUnit: "bottes",
      }),
    ];
    const rows = [nutritionRow("persil", nutritionValues({ fiberG: 3 }))];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    // 30 g × 3 / 100 = 0,9 g
    expect(estimation.values.fiberG.perCover).toBeCloseTo(0.9, 10);
  });

  it("les huit clés sont toujours présentes", () => {
    const estimation = computeNutritionEstimate([], 1, []);
    expect(Object.keys(estimation.values).sort()).toEqual(
      [
        "carbohydrateG",
        "energyKcal",
        "fatG",
        "fiberG",
        "proteinG",
        "saltG",
        "saturatedFatG",
        "sugarsG",
      ].sort(),
    );
  });
});

describe("computeNutritionEstimate — couverture et motifs", () => {
  it("« au goût » exclu du dénominateur et listé à part", () => {
    const ingredients = [
      ing({
        ref: "sel",
        name: "Sel",
        normalizedQuantity: 0,
        normalizedUnit: "au goût",
      }),
      ing({
        ref: "tomate",
        name: "Tomate",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [nutritionRow("tomate", nutritionValues({ energyKcal: 20 }))];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    expect(estimation.countableCount).toBe(1);
    expect(estimation.includedCount).toBe(1);
    expect(estimation.unquantified).toEqual([
      { ref: "sel", name: "Sel", reason: "unquantified" },
    ]);
    expect(estimation.missing).toEqual([]);
  });

  it("consommable non-alimentaire : ni compté, ni manquant, ni « au goût »", () => {
    const ingredients = [
      ing({
        ref: "pvyqkq",
        name: "papier aluminium",
        normalizedQuantity: 4,
        normalizedUnit: "unité",
        type: "non-alimentaire",
      }),
      ing({
        ref: "tomate",
        name: "Tomate",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [nutritionRow("tomate", nutritionValues({ energyKcal: 20 }))];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    expect(estimation.countableCount).toBe(1);
    expect(estimation.includedCount).toBe(1);
    expect(estimation.missing).toEqual([]);
    expect(estimation.unquantified).toEqual([]);
    expect(estimation.values.energyKcal.perCover).toBe(20);
  });

  it("ref vide et quantité nulle restent dans le dénominateur", () => {
    const ingredients = [
      ing({
        ref: "",
        name: "Ingrédient libre",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
      ing({
        ref: "sucre",
        name: "Sucre",
        normalizedQuantity: 0,
        normalizedUnit: "gr.",
      }),
    ];

    const estimation = computeNutritionEstimate(ingredients, 2, []);

    expect(estimation.countableCount).toBe(2);
    expect(estimation.includedCount).toBe(0);
    expect(estimation.missing).toEqual([
      { ref: "", name: "Ingrédient libre", reason: "no-data" },
      { ref: "sucre", name: "Sucre", reason: "zero-quantity" },
    ]);
    expect(estimation.values.energyKcal.perCover).toBeNull();
    expect(estimation.values.energyKcal.partial).toBe(false);
  });

  it("ligne sans règle de conversion : no-conversion", () => {
    const ingredients = [
      ing({
        ref: "mangue",
        name: "Mangue",
        normalizedQuantity: 1,
        normalizedUnit: "unité",
      }),
    ];

    const estimation = computeNutritionEstimate(ingredients, 1, [
      nutritionRow("mangue", nutritionValues({ energyKcal: 60 })),
    ]);

    expect(estimation.missing).toEqual([
      { ref: "mangue", name: "Mangue", reason: "no-conversion" },
    ]);
    expect(estimation.includedCount).toBe(0);
  });

  it("ligne de cache aux valeurs nulles : no-data", () => {
    const ingredients = [
      ing({
        ref: "x",
        name: "Inconnu",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];

    const estimation = computeNutritionEstimate(ingredients, 1, [
      nutritionRow("x", null),
    ]);

    expect(estimation.missing).toEqual([
      { ref: "x", name: "Inconnu", reason: "no-data" },
    ]);
  });
});

describe("computeNutritionEstimate — propagation des null", () => {
  it("un nutriment null sur une ligne incluse rend le total partiel", () => {
    const ingredients = [
      ing({
        ref: "a",
        name: "A",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
      ing({
        ref: "b",
        name: "B",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      nutritionRow("a", nutritionValues({ energyKcal: 100, fatG: null })),
      nutritionRow("b", nutritionValues({ energyKcal: 100, fatG: 10 })),
    ];

    const estimation = computeNutritionEstimate(ingredients, 2, rows);

    expect(estimation.values.energyKcal.perCover).toBeCloseTo(100, 10);
    expect(estimation.values.energyKcal.partial).toBe(false);
    expect(estimation.values.fatG.perCover).toBeCloseTo(5, 10);
    expect(estimation.values.fatG.partial).toBe(true);
  });

  it("nutriment entièrement absent : null, jamais zéro", () => {
    const ingredients = [
      ing({
        ref: "a",
        name: "A",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      nutritionRow("a", nutritionValues({ energyKcal: 50, fatG: null })),
    ];

    const estimation = computeNutritionEstimate(ingredients, 1, rows);

    expect(estimation.values.fatG.perCover).toBeNull();
    expect(estimation.values.fatG.partial).toBe(true);
    expect(estimation.values.energyKcal.perCover).toBeCloseTo(50, 10);
  });

  it("recette vide : aucun total", () => {
    const estimation = computeNutritionEstimate([], 2, []);

    expect(estimation.includedCount).toBe(0);
    expect(estimation.countableCount).toBe(0);
    for (const key of Object.keys(
      estimation.values,
    ) as (keyof NutritionValues)[]) {
      expect(estimation.values[key].perCover).toBeNull();
      expect(estimation.values[key].partial).toBe(false);
    }
  });

  it("plate 0 ou négatif retombe sur 1", () => {
    const ingredients = [
      ing({
        ref: "a",
        name: "A",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [nutritionRow("a", nutritionValues({ energyKcal: 100 }))];

    expect(
      computeNutritionEstimate(ingredients, 0, rows).values.energyKcal.perCover,
    ).toBeCloseTo(100, 10);
    expect(
      computeNutritionEstimate(ingredients, -3, rows).values.energyKcal
        .perCover,
    ).toBeCloseTo(100, 10);
  });
});

// =============================================================================
// PRIX
// =============================================================================

/** Trois ingrédients valorisables, deux qualités complètes, 2 couverts. */
function pricedRecipe(): {
  ingredients: RecipeIngredient[];
  rows: CachedIngredientPrice[];
} {
  const ingredients = [
    ing({
      ref: "tomate",
      name: "Tomate",
      normalizedQuantity: 500,
      normalizedUnit: "gr.",
    }),
    ing({
      ref: "lait",
      name: "Lait",
      normalizedQuantity: 250,
      normalizedUnit: "ml",
    }),
    ing({
      ref: "oeuf",
      name: "Œuf",
      normalizedQuantity: 6,
      normalizedUnit: "unité",
    }),
  ];

  const rows: CachedIngredientPrice[] = [
    priceRow("tomate", "conventional", {
      pricePer: "kg",
      median: 4,
      p10: 3,
      p90: 5,
    }),
    priceRow("tomate", "organic", {
      pricePer: "kg",
      median: 8,
      p10: 6,
      p90: 10,
    }),
    priceRow("lait", "conventional", {
      pricePer: "l",
      median: 1.2,
      p10: 1,
      p90: 1.5,
    }),
    priceRow("lait", "organic", { pricePer: "l", median: 2.4, p10: 2, p90: 3 }),
    priceRow("oeuf", "conventional", {
      pricePer: "unit",
      median: 0.3,
      p10: 0.25,
      p90: 0.4,
    }),
    priceRow("oeuf", "organic", {
      pricePer: "unit",
      median: 0.6,
      p10: 0.5,
      p90: 0.7,
    }),
  ];

  return { ingredients, rows };
}

describe("computePriceEstimate — deux qualités, kg / l / unité", () => {
  it("somme des médianes, p10 et p90 par qualité", () => {
    const { ingredients, rows } = pricedRecipe();
    const estimation = computePriceEstimate(ingredients, 2, rows);

    const conventional = estimation.byQuality.conventional;
    expect(conventional.includedCount).toBe(3);
    expect(conventional.countableCount).toBe(3);
    expect(conventional.medianTotal).toBeCloseTo(4.1, 10);
    expect(conventional.p10Total).toBeCloseTo(3.25, 10);
    expect(conventional.p90Total).toBeCloseTo(5.275, 10);
    expect(conventional.medianPerCover).toBeCloseTo(2.05, 10);
    expect(conventional.p10PerCover).toBeCloseTo(1.625, 10);
    expect(conventional.p90PerCover).toBeCloseTo(2.6375, 10);
    expect(conventional.confidence).toBe("haute");

    const organic = estimation.byQuality.organic;
    expect(organic.medianTotal).toBeCloseTo(8.2, 10);
    expect(organic.medianPerCover).toBeCloseTo(4.1, 10);
    expect(organic.p10Total).toBeCloseTo(6.5, 10);
    expect(organic.p90Total).toBeCloseTo(9.95, 10);
  });

  it("chaque ligne porte les deux qualités et le prix unitaire stocké", () => {
    const { ingredients, rows } = pricedRecipe();
    const estimation = computePriceEstimate(ingredients, 2, rows);

    expect(estimation.lines).toHaveLength(3);
    expect(estimation.lines.map((line) => line.ref)).toEqual([
      "tomate",
      "lait",
      "oeuf",
    ]);

    expect(estimation.lines[0].byQuality.conventional).toEqual({
      pricePer: "kg",
      unitPrice: 4,
      cost: 2,
    });
    expect(estimation.lines[0].byQuality.organic?.cost).toBeCloseTo(4, 10);
    expect(estimation.lines[1].byQuality.conventional?.cost).toBeCloseTo(
      0.3,
      10,
    );
    expect(estimation.lines[2].byQuality.conventional?.cost).toBeCloseTo(
      1.8,
      10,
    );
    expect(estimation.lines[0].missingReason).toEqual({});
  });

  it("une qualité absente vaut null sans bloquer l'autre", () => {
    const ingredients = [
      ing({
        ref: "tomate",
        name: "Tomate",
        normalizedQuantity: 500,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      priceRow("tomate", "conventional", { median: 4, p10: 3, p90: 5 }),
    ];

    const estimation = computePriceEstimate(ingredients, 2, rows);

    expect(estimation.byQuality.conventional.medianTotal).toBeCloseTo(2, 10);
    expect(estimation.byQuality.organic.includedCount).toBe(0);
    expect(estimation.byQuality.organic.medianTotal).toBeNull();
    expect(estimation.byQuality.organic.medianPerCover).toBeNull();
    expect(estimation.byQuality.organic.confidence).toBeNull();
    expect(estimation.lines[0].byQuality.organic).toBeNull();
    expect(estimation.lines[0].missingReason.organic).toBe("no-data");
    expect(estimation.byQuality.organic.missing).toEqual([
      { ref: "tomate", name: "Tomate", reason: "no-data" },
    ]);
  });

  it("bottes à l'unité, au goût et sans donnée : trois motifs distincts", () => {
    const ingredients = [
      ing({
        ref: "persil",
        name: "Persil",
        normalizedQuantity: 1,
        normalizedUnit: "bottes",
      }),
      ing({
        ref: "sel",
        name: "Sel",
        normalizedQuantity: 0,
        normalizedUnit: "au goût",
      }),
      ing({
        ref: "mangue",
        name: "Mangue",
        normalizedQuantity: 1,
        normalizedUnit: "unité",
      }),
    ];
    const rows = [
      priceRow("persil", "conventional", { pricePer: "unit", median: 1.5 }),
      priceRow("persil", "organic", { pricePer: "unit", median: 2.5 }),
    ];

    const estimation = computePriceEstimate(ingredients, 1, rows);

    expect(estimation.lines).toHaveLength(3);
    expect(estimation.lines[0].missingReason).toEqual({
      conventional: "unit-incompatible",
      organic: "unit-incompatible",
    });
    expect(estimation.lines[1].missingReason).toEqual({
      conventional: "unquantified",
      organic: "unquantified",
    });
    expect(estimation.lines[2].missingReason).toEqual({
      conventional: "no-data",
      organic: "no-data",
    });
    for (const quality of QUALITIES) {
      expect(estimation.byQuality[quality].countableCount).toBe(2);
      expect(estimation.byQuality[quality].includedCount).toBe(0);
      expect(estimation.byQuality[quality].medianTotal).toBeNull();
      expect(estimation.byQuality[quality].confidence).toBeNull();
      expect(estimation.byQuality[quality].unquantified).toEqual([
        { ref: "sel", name: "Sel", reason: "unquantified" },
      ]);
    }
  });

  it("consommable non-alimentaire : prix calculé s'il existe, manquant générique sinon", () => {
    const ingredients = [
      ing({
        ref: "pvyqkq",
        name: "papier aluminium",
        normalizedQuantity: 4,
        normalizedUnit: "unité",
        type: "non-alimentaire",
      }),
      ing({
        ref: "dtvho0",
        name: "Brochette en bois",
        normalizedQuantity: 8,
        normalizedUnit: "unité",
        type: "non-alimentaire",
      }),
    ];
    const rows = [
      priceRow("pvyqkq", "conventional", { pricePer: "unit", median: 0.5 }),
      priceRow("pvyqkq", "organic", { pricePer: "unit", median: 0.8 }),
    ];

    const estimation = computePriceEstimate(ingredients, 1, rows);

    // Ligne prixée : aucun traitement spécial selon le type.
    expect(estimation.lines[0].missingReason).toEqual({});
    expect(estimation.lines[0].byQuality.conventional?.cost).toBeCloseTo(2);
    // Ligne sans prix : manquant générique, dans le dénominateur.
    expect(estimation.lines[1].missingReason).toEqual({
      conventional: "no-data",
      organic: "no-data",
    });
    for (const quality of QUALITIES) {
      expect(estimation.byQuality[quality].countableCount).toBe(2);
      expect(estimation.byQuality[quality].includedCount).toBe(1);
      expect(estimation.byQuality[quality].missing).toEqual([
        { ref: "dtvho0", name: "Brochette en bois", reason: "no-data" },
      ]);
    }
    expect(estimation.byQuality.conventional.medianTotal).toBeCloseTo(2);
  });

  it("ligne sans ref : non valorisée, dénominateur inchangé", () => {
    const ingredients = [
      ing({
        ref: "",
        name: "Ingrédient libre",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];

    const estimation = computePriceEstimate(ingredients, 1, []);

    expect(estimation.byQuality.conventional.countableCount).toBe(1);
    expect(estimation.byQuality.conventional.includedCount).toBe(0);
    expect(estimation.byQuality.conventional.missing).toEqual([
      { ref: "", name: "Ingrédient libre", reason: "no-data" },
    ]);
    expect(estimation.lines[0].byQuality).toEqual({
      conventional: null,
      organic: null,
    });
  });

  it("borne absente : le total p10 reste null, jamais complété", () => {
    const ingredients = [
      ing({
        ref: "tomate",
        name: "Tomate",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      priceRow("tomate", "conventional", {
        pricePer: "kg",
        median: 10,
        p10: Number.NaN,
        p90: 12,
      }),
    ];

    const estimation = computePriceEstimate(ingredients, 1, rows);

    expect(estimation.byQuality.conventional.medianTotal).toBeCloseTo(1, 10);
    expect(estimation.byQuality.conventional.p10Total).toBeNull();
    expect(estimation.byQuality.conventional.p10PerCover).toBeNull();
    expect(estimation.byQuality.conventional.p90Total).toBeCloseTo(1.2, 10);
  });

  it("recette vide : aucun total, aucune ligne", () => {
    const estimation = computePriceEstimate([], 6, []);

    expect(estimation.lines).toEqual([]);
    for (const quality of QUALITIES) {
      expect(estimation.byQuality[quality].medianTotal).toBeNull();
      expect(estimation.byQuality[quality].includedCount).toBe(0);
      expect(estimation.byQuality[quality].confidence).toBeNull();
    }
    expect(estimation.country).toBe("FR");
    expect(estimation.currency).toBe("EUR");
    expect(estimation.snapshotDate).toBeNull();
  });
});

describe("computePriceEstimate — confiance", () => {
  function confidenceCase(
    rowCount: number,
    overrides: (index: number) => Partial<CachedIngredientPrice> = () => ({}),
  ): string | null {
    const ingredients = Array.from({ length: 10 }, (_, index) =>
      ing({
        ref: `r${index}`,
        name: `Ingrédient ${index}`,
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    );
    const rows = Array.from({ length: rowCount }, (_, index) =>
      priceRow(`r${index}`, "conventional", overrides(index)),
    );

    return computePriceEstimate(ingredients, 1, rows).byQuality.conventional
      .confidence;
  }

  it("haute : aucune ligne D, couverture 100 %", () => {
    expect(confidenceCase(10)).toBe("haute");
  });

  it("haute : aucune ligne D, couverture 90 %", () => {
    expect(confidenceCase(9)).toBe("haute");
  });

  it("moyenne : aucune ligne D, couverture 70 %", () => {
    expect(confidenceCase(7)).toBe("moyenne");
  });

  it("basse : couverture sous 70 %", () => {
    expect(confidenceCase(6)).toBe("basse");
  });

  it("basse : une seule ligne de grade D suffit", () => {
    expect(
      confidenceCase(9, (index) => (index === 0 ? { confidence: "D" } : {})),
    ).toBe("basse");
  });

  it("null : aucune ligne incluse", () => {
    expect(confidenceCase(0)).toBeNull();
  });
});

describe("computePriceEstimate — pays, devise et date de snapshot", () => {
  it("snapshot le plus récent des lignes incluses", () => {
    const ingredients = [
      ing({
        ref: "a",
        name: "A",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
      ing({
        ref: "b",
        name: "B",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      priceRow("a", "conventional", { snapshotDate: "2026-11-20" }),
      priceRow("b", "conventional", { snapshotDate: "2026-11-23" }),
    ];

    expect(computePriceEstimate(ingredients, 1, rows).snapshotDate).toBe(
      "2026-11-23",
    );
  });

  it("première ligne pour le pays et la devise", () => {
    const ingredients = [
      ing({
        ref: "a",
        name: "A",
        normalizedQuantity: 100,
        normalizedUnit: "gr.",
      }),
    ];
    const rows = [
      priceRow("a", "conventional", { country: "BE", currency: "EUR" }),
    ];

    const estimation = computePriceEstimate(ingredients, 1, rows);
    expect(estimation.country).toBe("BE");
    expect(estimation.currency).toBe("EUR");
  });
});

// =============================================================================
// SCALING DES COUVERTS
// =============================================================================

describe("totalForServings", () => {
  it("met le total à l'échelle des couverts demandés", () => {
    expect(totalForServings(4.1, 2, 8)).toBeCloseTo(16.4, 10);
    expect(totalForServings(4.1, 2, 1)).toBeCloseTo(2.05, 10);
    expect(totalForServings(4.1, 6, 60)).toBeCloseTo(41, 10);
  });

  it("le coût par couvert est invariant", () => {
    const perCover = totalForServings(4.1, 2, 10) / 10;
    expect(perCover).toBeCloseTo(4.1 / 2, 10);
  });

  it("null se propage", () => {
    expect(totalForServings(null, 2, 8)).toBeNull();
  });

  it("garde plate : 0 ou négatif retombe sur 1", () => {
    expect(totalForServings(4.1, 0, 8)).toBeCloseTo(32.8, 10);
    expect(totalForServings(4.1, -2, 8)).toBeCloseTo(32.8, 10);
  });

  it("couverts non calculables : null", () => {
    expect(totalForServings(4.1, 2, 0)).toBeNull();
    expect(totalForServings(4.1, 2, -1)).toBeNull();
    expect(totalForServings(4.1, 2, Number.NaN)).toBeNull();
  });
});
