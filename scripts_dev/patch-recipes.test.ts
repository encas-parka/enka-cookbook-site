import { describe, expect, test } from "bun:test";
import {
  applyRecipeLinePatches,
  type CatalogueEntry,
  type LinePatch,
  type RecipeRecord,
} from "./patch-recipes";

const CATALOGUE: CatalogueEntry[] = [
  {
    u: "whpsd8",
    n: "champignons de paris surgelés",
    t: "legumes",
    pF: true,
    pS: false,
    a: [],
  },
];

const SET_REF: LinePatch = {
  recipe: "crepes",
  match: { originalQuantity: 8, originalUnit: "kg" },
  setRef: "whpsd8",
  reason: "test",
};

const REMOVE: LinePatch = {
  recipe: "granola",
  match: { originalQuantity: 250, originalUnit: "gr." },
  remove: true,
  reason: "test",
};

function crepes(): RecipeRecord {
  return {
    id: "crepes",
    title: "Crêpes",
    ingredients: [
      {
        uuid: "c4z22l",
        name: "Epinards surgelés",
        originalQuantity: 8,
        originalUnit: "kg",
        type: "legumes",
        pF: true,
        pS: false,
        allergens: [],
      },
      {
        uuid: "",
        name: "",
        originalQuantity: 8,
        originalUnit: "kg",
        comment: "garder ce commentaire",
        allergens: [],
        type: "",
        pF: false,
        pS: false,
      },
    ],
  };
}

function granola(): RecipeRecord {
  return {
    id: "granola",
    title: "Granola",
    ingredients: [
      {
        uuid: "z9plfy",
        name: "Graines de sésame blanc",
        originalQuantity: 250,
        originalUnit: "gr.",
        type: "sec",
        pF: false,
        pS: false,
        allergens: ["Sésame"],
      },
      {
        uuid: "",
        name: "",
        originalQuantity: 250,
        originalUnit: "gr.",
        comment: "",
        allergens: [],
        type: "",
        pF: false,
        pS: false,
      },
    ],
  };
}

describe("applyRecipeLinePatches", () => {
  test("rattache une ligne fantôme à la ref catalogue et dérive les champs", () => {
    const recipes = [crepes()];
    const report = applyRecipeLinePatches(recipes, CATALOGUE, [SET_REF]);

    expect(report.errors).toEqual([]);
    expect(report.changed).toBe(true);

    const lines = recipes[0].ingredients!;
    expect(lines).toHaveLength(2);
    expect(lines[0].uuid).toBe("c4z22l");
    expect(lines[1].uuid).toBe("whpsd8");
    expect(lines[1].name).toBe("champignons de paris surgelés");
    expect(lines[1].type).toBe("legumes");
    expect(lines[1].pF).toBe(true);
    expect(lines[1].pS).toBe(false);
    expect(lines[1].allergens).toEqual([]);
    // la quantité et le commentaire de la ligne d'origine sont conservés
    expect(lines[1].comment).toBe("garder ce commentaire");
    expect(lines[1].originalQuantity).toBe(8);
  });

  test("idempotent : un second passage ne change rien", () => {
    const recipes = [crepes()];
    applyRecipeLinePatches(recipes, CATALOGUE, [SET_REF]);
    const second = applyRecipeLinePatches(recipes, CATALOGUE, [SET_REF]);

    expect(second.changed).toBe(false);
    expect(second.skipped).toHaveLength(1);
    expect(second.errors).toEqual([]);
    expect(recipes[0].ingredients).toHaveLength(2);
  });

  test("supprime la ligne fantôme", () => {
    const recipes = [granola()];
    const report = applyRecipeLinePatches(recipes, CATALOGUE, [REMOVE]);

    expect(report.errors).toEqual([]);
    expect(report.changed).toBe(true);
    expect(recipes[0].ingredients).toHaveLength(1);
    expect(recipes[0].ingredients![0].uuid).toBe("z9plfy");
  });

  test("suppression idempotente : second passage sans erreur ni changement", () => {
    const recipes = [granola()];
    applyRecipeLinePatches(recipes, CATALOGUE, [REMOVE]);
    const second = applyRecipeLinePatches(recipes, CATALOGUE, [REMOVE]);

    expect(second.changed).toBe(false);
    expect(second.errors).toEqual([]);
    expect(second.warnings).toEqual([]);
    expect(second.skipped).toHaveLength(1);
    expect(recipes[0].ingredients).toHaveLength(1);
  });

  test("ambiguïté : deux lignes candidates → erreur, aucune mutation", () => {
    const recipes = [crepes()];
    recipes[0].ingredients!.push({
      uuid: "",
      name: "",
      originalQuantity: 8,
      originalUnit: "kg",
    });

    const report = applyRecipeLinePatches(recipes, CATALOGUE, [SET_REF]);

    expect(report.errors).toHaveLength(1);
    expect(report.changed).toBe(false);
    expect(recipes[0].ingredients).toHaveLength(3);
    expect(
      recipes[0].ingredients!.filter((l) => (l.uuid ?? "") === ""),
    ).toHaveLength(2);
  });

  test("recette absente : avertissement, pas d'erreur", () => {
    const report = applyRecipeLinePatches([], CATALOGUE, [SET_REF]);

    expect(report.errors).toEqual([]);
    expect(report.warnings).toHaveLength(1);
    expect(report.changed).toBe(false);
  });

  test("ref catalogue absente : erreur, aucune mutation", () => {
    const recipes = [crepes()];
    const report = applyRecipeLinePatches(recipes, [], [SET_REF]);

    expect(report.errors).toHaveLength(1);
    expect(report.changed).toBe(false);
    expect(recipes[0].ingredients![1].uuid).toBe("");
  });

  test("tolère la casse et les espaces de l'unité", () => {
    const recipes = [crepes()];
    const patch: LinePatch = {
      ...SET_REF,
      match: { originalQuantity: 8, originalUnit: " KG " },
    };
    const report = applyRecipeLinePatches(recipes, CATALOGUE, [patch]);

    expect(report.errors).toEqual([]);
    expect(recipes[0].ingredients![1].uuid).toBe("whpsd8");
  });

  test("écrit sur la clé ref quand la ligne n'a pas de uuid", () => {
    const recipes: RecipeRecord[] = [
      {
        id: "crepes",
        ingredients: [
          {
            ref: "",
            name: "",
            originalQuantity: 8,
            originalUnit: "kg",
          },
        ],
      },
    ];

    const report = applyRecipeLinePatches(recipes, CATALOGUE, [SET_REF]);

    expect(report.errors).toEqual([]);
    expect(recipes[0].ingredients![0].ref).toBe("whpsd8");
    expect(recipes[0].ingredients![0].uuid).toBeUndefined();
  });
});
