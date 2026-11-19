/**
 * Diff d'ingrédients entre variantes (`recipe-diff.ts`) — domaine pur.
 *
 * Contrats épinglés : base commune = couverts de la fiche en cours ; verdict =
 * égalité des valeurs arrondies à l'affichage ; appariement par `ref` avec
 * repli sur le nom ; sommation des doublons ; rendu delta vs flèche selon la
 * famille d'unités ; « au goût » comparé sur la présence seule.
 */

import { describe, it, expect } from "vitest";
import {
  diffRecipes,
  formatChangedItem,
  formatPresenceItem,
  renderChanged,
} from "../recipe-diff";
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

function side(
  ingredients: RecipeIngredient[],
  plate = 6,
): { ingredients: RecipeIngredient[]; plate: number } {
  return { ingredients, plate };
}

describe("diffRecipes — verdicts de base", () => {
  it("recettes identiques : aucun changement, compteur d'identiques", () => {
    const ingredients = [
      ing({ ref: "a", name: "Farine", normalizedQuantity: 300 }),
      ing({ ref: "b", name: "Beurre", normalizedQuantity: 50 }),
    ];
    const result = diffRecipes(side(ingredients), side(ingredients));

    expect(result.totalChanges).toBe(0);
    expect(result.identicalCount).toBe(2);
    expect(result.changed).toHaveLength(0);
    expect(result.added).toHaveLength(0);
    expect(result.removed).toHaveLength(0);
  });

  it("quantité différente : changed avec delta signé (base = couverts de la fiche en cours)", () => {
    const current = side(
      [ing({ ref: "a", name: "Farine", normalizedQuantity: 300 })],
      6,
    );
    const variant = side(
      [ing({ ref: "a", name: "Farine", normalizedQuantity: 360 })],
      6,
    );

    const result = diffRecipes(current, variant);

    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]?.delta).toBe(60);
    expect(result.changed[0]?.current?.value).toBe(300);
    expect(result.changed[0]?.variant?.value).toBe(360);
    expect(result.identicalCount).toBe(0);
  });

  it("variante avec d'autres couverts : les quantités sont ramenées à la base commune", () => {
    const current = side(
      [ing({ ref: "a", name: "Farine", normalizedQuantity: 300 })],
      6,
    );
    // 150 gr. pour 3 couverts ≡ 300 gr. pour 6 couverts → identique.
    const same = diffRecipes(
      current,
      side([ing({ ref: "a", name: "Farine", normalizedQuantity: 150 })], 3),
    );
    expect(same.totalChanges).toBe(0);
    expect(same.identicalCount).toBe(1);

    // 90 gr. pour 3 couverts ≡ 180 gr. pour 6 couverts → écart de -120.
    const different = diffRecipes(
      current,
      side([ing({ ref: "a", name: "Farine", normalizedQuantity: 90 })], 3),
    );
    expect(different.changed).toHaveLength(1);
    expect(different.changed[0]?.delta).toBe(-120);
  });

  it("arrondi à la base commune : 350.5 gr. pour 7 couverts ≡ 300 gr. pour 6", () => {
    const result = diffRecipes(
      side([ing({ ref: "a", name: "Riz", normalizedQuantity: 300 })], 6),
      side([ing({ ref: "a", name: "Riz", normalizedQuantity: 350.5 })], 7),
    );

    // 350.5 × 6/7 = 300.43 → arrondi à 300 : identiques à l'affichage.
    expect(result.totalChanges).toBe(0);
    expect(result.identicalCount).toBe(1);
  });

  it("ajout et retrait, chacun dans l'ordre de sa liste source", () => {
    const current = side([
      ing({ ref: "p", name: "Poulet", normalizedQuantity: 300 }),
      ing({ ref: "f", name: "Farine", normalizedQuantity: 250 }),
    ]);
    const variant = side([
      ing({ ref: "t", name: "Tofu", normalizedQuantity: 200 }),
      ing({
        ref: "c",
        name: "Coriandre",
        normalizedQuantity: 1,
        normalizedUnit: "botte",
      }),
      ing({ ref: "f", name: "Farine", normalizedQuantity: 250 }),
    ]);

    const result = diffRecipes(current, variant);

    expect(result.removed.map((i) => i.name)).toEqual(["Poulet"]);
    expect(result.added.map((i) => i.name)).toEqual(["Tofu", "Coriandre"]);
    expect(result.identicalCount).toBe(1);
    expect(result.totalChanges).toBe(3);
  });

  it("plate nul ou négatif : traité comme 1 couvert", () => {
    const result = diffRecipes(
      side([ing({ ref: "a", name: "Sel", normalizedQuantity: 6 })], 0),
      side([ing({ ref: "a", name: "Sel", normalizedQuantity: 6 })], 0),
    );

    expect(result.totalChanges).toBe(0);
  });
});

describe("diffRecipes — appariement", () => {
  it("repli sur le nom normalisé quand la ref manque (casse et espaces)", () => {
    const result = diffRecipes(
      side([ing({ ref: "", name: "Beurre ", normalizedQuantity: 50 })]),
      side([ing({ ref: "", name: "beurre", normalizedQuantity: 50 })]),
    );

    expect(result.totalChanges).toBe(0);
    expect(result.identicalCount).toBe(1);
  });

  it("doublons d'un même ingrédient : sommés par unité avant comparaison", () => {
    const current = side([
      ing({ ref: "o", name: "Oignons", normalizedQuantity: 100 }),
      ing({ ref: "o", name: "Oignons", normalizedQuantity: 50 }),
    ]);
    const same = diffRecipes(
      current,
      side([ing({ ref: "o", name: "Oignons", normalizedQuantity: 150 })]),
    );
    expect(same.totalChanges).toBe(0);

    const different = diffRecipes(
      current,
      side([ing({ ref: "o", name: "Oignons", normalizedQuantity: 120 })]),
    );
    expect(different.changed).toHaveLength(1);
    expect(different.changed[0]?.delta).toBe(-30);
  });
});

describe("diffRecipes — cas d'unités", () => {
  it("unités de nature différente à même ref : changed sans delta, unitMismatch", () => {
    const result = diffRecipes(
      side([ing({ ref: "s", name: "Sel", normalizedQuantity: 5 })]),
      side([
        ing({
          ref: "s",
          name: "Sel",
          normalizedQuantity: 1,
          normalizedUnit: "c.à.s",
        }),
      ]),
    );

    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]?.unitMismatch).toBe(true);
    expect(result.changed[0]?.delta).toBeUndefined();
  });

  it("« au goût » des deux côtés : présence seule, jamais un ajustement", () => {
    const result = diffRecipes(
      side([
        ing({
          ref: "p",
          name: "Piment",
          normalizedQuantity: 1,
          normalizedUnit: "au goût",
        }),
      ]),
      side([
        ing({
          ref: "p",
          name: "Piment",
          normalizedQuantity: 3,
          normalizedUnit: "au goût",
        }),
      ]),
    );

    expect(result.totalChanges).toBe(0);
    expect(result.identicalCount).toBe(1);
  });

  it("« au goût » d'un côté seulement : changed en rendu flèche", () => {
    const result = diffRecipes(
      side([ing({ ref: "p", name: "Piment", normalizedQuantity: 2 })]),
      side([
        ing({
          ref: "p",
          name: "Piment",
          normalizedQuantity: 1,
          normalizedUnit: "au goût",
        }),
      ]),
    );

    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]?.unitMismatch).toBe(true);
  });
});

describe("formatChangedItem — rendu delta vs flèche", () => {
  it("même famille d'unités : valeur variante puis écart signé", () => {
    const result = diffRecipes(
      side([ing({ ref: "b", name: "Beurre", normalizedQuantity: 50 })], 6),
      side([ing({ ref: "b", name: "Beurre", normalizedQuantity: 80 })], 6),
    );

    expect(formatChangedItem(result.changed[0]!)).toBe(
      "Beurre : 80 gr. (+30 gr.)",
    );
  });

  it("delta négatif avec unité volume", () => {
    const result = diffRecipes(
      side(
        [
          ing({
            ref: "l",
            name: "Lait",
            normalizedQuantity: 500,
            normalizedUnit: "ml",
          }),
        ],
        4,
      ),
      side(
        [
          ing({
            ref: "l",
            name: "Lait",
            normalizedQuantity: 2000,
            normalizedUnit: "ml",
          }),
        ],
        20,
      ),
    );

    // Base commune = 4 couverts : variante 400 ml, écart -100 ml.
    expect(formatChangedItem(result.changed[0]!)).toBe(
      "Lait : 400 ml (-100 ml)",
    );
  });

  it("traversée de la frontière gr./kg entre les côtés : delta dans l'unité de la variante", () => {
    const result = diffRecipes(
      side([ing({ ref: "r", name: "Riz", normalizedQuantity: 900 })], 6),
      side([ing({ ref: "r", name: "Riz", normalizedQuantity: 1100 })], 6),
    );

    // Même famille métrique : 900 gr. → 1.1 kg, écart exprimé en kg côté variante.
    expect(formatChangedItem(result.changed[0]!)).toBe(
      "Riz : 1.1 kg (+0.2 kg)",
    );
    expect(renderChanged(result.changed[0]!)?.mode).toBe("delta");
  });

  it("unitMismatch : rendu flèche courante → variante", () => {
    const result = diffRecipes(
      side([ing({ ref: "s", name: "Sucre", normalizedQuantity: 50 })], 6),
      side([
        ing({
          ref: "s",
          name: "Sucre",
          normalizedQuantity: 3,
          normalizedUnit: "c.à.s",
        }),
      ]),
    );

    expect(formatChangedItem(result.changed[0]!)).toBe(
      "Sucre : 50 gr. → 3 c.à.s",
    );
  });
});

describe("formatPresenceItem — rendu des ajouts/retraits", () => {
  it("ajout : nom + quantité variante ramenée à la base commune", () => {
    const result = diffRecipes(
      side([], 6),
      side([ing({ ref: "t", name: "Tofu", normalizedQuantity: 100 })], 3),
    );

    // 100 gr. pour 3 couverts → 200 gr. pour 6 couverts.
    expect(formatPresenceItem(result.added[0]!)).toBe("Tofu (200 gr.)");
  });

  it("ajout d'un ingrédient coûteux qui passe au kg à l'affichage", () => {
    const result = diffRecipes(
      side([], 6),
      side([ing({ ref: "x", name: "Homard", normalizedQuantity: 1000 })], 6),
    );

    expect(formatPresenceItem(result.added[0]!)).toBe("Homard (1 kg)");
  });

  it("retrait : quantité côté fiche en cours", () => {
    const result = diffRecipes(
      side([ing({ ref: "l", name: "Lardons", normalizedQuantity: 100 })], 6),
      side([], 6),
    );

    expect(formatPresenceItem(result.removed[0]!)).toBe("Lardons (100 gr.)");
  });
});
