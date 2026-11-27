import { describe, expect, test } from "bun:test";
import {
  isLegacyLine,
  normalizeLegacyRecipeLines,
  parseLegacyRef,
  type CatalogueEntry,
  type RecipeRecord,
} from "./normalize-legacy-recipe-lines";

const CATALOGUE: CatalogueEntry[] = [
  {
    u: "18dy4e",
    n: "Pomme de terre",
    t: "legumes",
    pF: true,
    pS: false,
    a: [],
  },
  { u: "ljzb7j", n: "Eau", t: "autres", pF: false, pS: false, a: [] },
  {
    u: "o627mw",
    n: "Farine de pois chiche",
    t: "lof",
    pF: false,
    pS: false,
    a: [],
  },
  { u: "7jceco", n: "Curry", t: "epices", pF: false, pS: false, a: [] },
  {
    u: "fetrpe",
    n: "Coriandre fraîche",
    t: "epices",
    pF: true,
    pS: false,
    a: [],
  },
  {
    u: "mltl42",
    n: "Semoule fine (blé)",
    t: "sec",
    pF: false,
    pS: false,
    a: ["Gluten"],
  },
];

function legacyRecipe(): RecipeRecord {
  return {
    id: "pakora",
    ingredients: [
      {
        ingredient: "pomme-de-terre_18dy4e",
        quantite: 160,
        unit: "gr.",
        commentaire: "",
      },
      {
        ingredient: "farine-de-pois-chiche_o627mw",
        quantite: 200,
        unit: "gr.",
        commentaire: "tamisée",
      },
      {
        ingredient: "curry_7jceco",
        quantite: 1,
        unit: "c. à café",
        commentaire: "",
      },
      {
        ingredient: "coriandre-fraiche_fetrpe",
        quantite: 0.2,
        unit: "bottes",
        commentaire: "",
      },
      { ingredient: "eau_ljzb7j", quantite: 200, unit: "ml", commentaire: "" },
    ],
  };
}

describe("parseLegacyRef", () => {
  test("prend le suffixe après le dernier underscore", () => {
    expect(parseLegacyRef("pomme-de-terre_18dy4e")).toBe("18dy4e");
    expect(parseLegacyRef("farine-de-pois-chiche_o627mw")).toBe("o627mw");
    expect(parseLegacyRef("  eau_ljzb7j  ")).toBe("ljzb7j");
  });

  test("sans underscore : aucune ref", () => {
    expect(parseLegacyRef("eau")).toBe("");
  });
});

describe("isLegacyLine", () => {
  test("détecte le schéma hérité", () => {
    expect(
      isLegacyLine({ ingredient: "eau_ljzb7j", quantite: 1, unit: "l." }),
    ).toBe(true);
  });

  test("ignore une ligne standard et une ligne sans identité", () => {
    expect(isLegacyLine({ ref: "ljzb7j", name: "Eau" })).toBe(false);
    expect(isLegacyLine({ uuid: "", name: "" })).toBe(false);
    expect(isLegacyLine(null)).toBe(false);
  });
});

describe("normalizeLegacyRecipeLines", () => {
  test("convertit les lignes héritées au schéma standard", () => {
    const recipes = [legacyRecipe()];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toEqual([]);
    expect(report.changed).toBe(true);
    expect(report.lines).toBe(5);
    expect(report.recipes).toEqual([{ recipe: "pakora", lines: 5 }]);

    const lines = recipes[0].ingredients as Record<string, unknown>[];
    expect(lines).toHaveLength(5);

    for (const line of lines) {
      expect(line.ingredient).toBeUndefined();
      expect(line.quantite).toBeUndefined();
      expect(line.unit).toBeUndefined();
      expect(line.commentaire).toBeUndefined();
      expect(typeof line.ref).toBe("string");
      expect(typeof line.name).toBe("string");
      expect(typeof line.originalQuantity).toBe("number");
      expect(typeof line.originalUnit).toBe("string");
      expect(typeof line.normalizedQuantity).toBe("number");
      expect(typeof line.normalizedUnit).toBe("string");
      expect(typeof line.comment).toBe("string");
    }

    const [patate, farine, curry, coriandre, eau] = lines;

    expect(patate.ref).toBe("18dy4e");
    expect(patate.name).toBe("Pomme de terre");
    expect(patate.type).toBe("legumes");
    expect(patate.pF).toBe(true);
    expect(patate.normalizedQuantity).toBe(160);
    expect(patate.normalizedUnit).toBe("gr.");

    // métadonnées et commentaire recopiés
    expect(farine.ref).toBe("o627mw");
    expect(farine.comment).toBe("tamisée");

    // cuillère à café de curry → grammes (règle du convertisseur de l'app)
    expect(curry.normalizedUnit).toBe("gr.");
    expect(curry.normalizedQuantity).toBe(2);

    // unité non convertible : conservée telle quelle
    expect(coriandre.normalizedUnit).toBe("bottes");
    expect(coriandre.normalizedQuantity).toBe(0.2);

    // ml reste ml
    expect(eau.normalizedUnit).toBe("ml");
  });

  test("convertit kg en gr et l. en ml", () => {
    const recipes: RecipeRecord[] = [
      {
        id: "qizha",
        ingredients: [
          {
            ingredient: "semoule-fine-ble_mltl42",
            quantite: 2,
            unit: "Kg",
            commentaire: "",
          },
        ],
      },
    ];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toEqual([]);
    const line = (recipes[0].ingredients as Record<string, unknown>[])[0];
    expect(line.normalizedQuantity).toBe(2000);
    expect(line.normalizedUnit).toBe("gr.");
    expect(line.allergens).toEqual(["Gluten"]);
  });

  test("idempotent : un second passage ne change rien", () => {
    const recipes = [legacyRecipe()];
    normalizeLegacyRecipeLines(recipes, CATALOGUE);
    const snapshot = JSON.stringify(recipes);
    const second = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(second.changed).toBe(false);
    expect(second.lines).toBe(0);
    expect(JSON.stringify(recipes)).toBe(snapshot);
  });

  test("laisse intactes les lignes déjà standard (mélange)", () => {
    const recipes: RecipeRecord[] = [
      {
        id: "mixte",
        ingredients: [
          {
            ref: "ljzb7j",
            name: "Eau",
            originalQuantity: 1,
            originalUnit: "l.",
          },
          {
            ingredient: "pomme-de-terre_18dy4e",
            quantite: 160,
            unit: "gr.",
            commentaire: "",
          },
        ],
      },
    ];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toEqual([]);
    expect(report.lines).toBe(1);
    const lines = recipes[0].ingredients as Record<string, unknown>[];
    expect(lines[0].ref).toBe("ljzb7j");
    expect(lines[1].ref).toBe("18dy4e");
  });

  test("ref absente du catalogue : erreur, ligne inchangée", () => {
    const recipes: RecipeRecord[] = [
      {
        id: "inconnu",
        ingredients: [
          { ingredient: "mystere_zzzzzz", quantite: 1, unit: "gr." },
        ],
      },
    ];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toHaveLength(1);
    expect(report.changed).toBe(false);
    expect(
      (recipes[0].ingredients as Record<string, unknown>[])[0].ingredient,
    ).toBe("mystere_zzzzzz");
  });

  test("quantité invalide : erreur, ligne inchangée", () => {
    const recipes: RecipeRecord[] = [
      {
        id: "casse",
        ingredients: [
          { ingredient: "eau_ljzb7j", quantite: "beaucoup", unit: "l." },
        ],
      },
    ];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toHaveLength(1);
    expect(report.changed).toBe(false);
  });

  test("unité absente : erreur, ligne inchangée", () => {
    const recipes: RecipeRecord[] = [
      { id: "casse", ingredients: [{ ingredient: "eau_ljzb7j", quantite: 1 }] },
    ];
    const report = normalizeLegacyRecipeLines(recipes, CATALOGUE);

    expect(report.errors).toHaveLength(1);
    expect(report.changed).toBe(false);
  });
});
