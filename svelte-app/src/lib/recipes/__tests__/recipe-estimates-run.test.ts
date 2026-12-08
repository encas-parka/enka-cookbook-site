/**
 * Passe d'estimation à la demande (`recipe-estimates-run.ts`) — domaine pur.
 *
 * Contrats épinglés : empreinte déterministe et sensible à chaque champ
 * d'origine (couverts, `ref`, nom, quantité, unité), sans écrasement par une
 * `ref` partagée ; ordre des ingrédients significatif ; quantité absente et
 * quantité nulle indistinguables à l'empreinte. Garde de génération : couverts
 * finis ≥ 1, et au moins un ingrédient réellement chiffrable.
 */

import { describe, it, expect } from "vitest";
import {
  estimateBlockReason,
  estimateRunSignature,
} from "../recipe-estimates-run";
import type { RecipeIngredient } from "$lib/types/recipes.types";

/** Quantité absente telle qu'un formulaire peut la porter en runtime. */
const MISSING_QUANTITY = null as unknown as number;

function ing(overrides: Partial<RecipeIngredient> = {}): RecipeIngredient {
  return {
    ref: "far",
    name: "Farine",
    originalQuantity: 200,
    originalUnit: "gr.",
    normalizedQuantity: 200,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "autres",
    ...overrides,
  };
}

describe("estimateRunSignature — empreinte des entrées", () => {
  it("mêmes couverts et mêmes ingrédients : empreinte identique", () => {
    const ingredients = [ing(), ing({ ref: "beu", name: "Beurre" })];

    expect(estimateRunSignature(ingredients, 4)).toBe(
      estimateRunSignature([ing(), ing({ ref: "beu", name: "Beurre" })], 4),
    );
  });

  it("quantité d'origine modifiée : empreinte différente", () => {
    expect(estimateRunSignature([ing({ originalQuantity: 200 })], 4)).not.toBe(
      estimateRunSignature([ing({ originalQuantity: 250 })], 4),
    );
  });

  it("unité d'origine modifiée : empreinte différente", () => {
    expect(estimateRunSignature([ing({ originalUnit: "gr." })], 4)).not.toBe(
      estimateRunSignature([ing({ originalUnit: "kg" })], 4),
    );
  });

  it("nom modifié : empreinte différente", () => {
    expect(estimateRunSignature([ing({ name: "Farine" })], 4)).not.toBe(
      estimateRunSignature([ing({ name: "Farine de blé" })], 4),
    );
  });

  it("couverts modifiés : empreinte différente", () => {
    expect(estimateRunSignature([ing()], 4)).not.toBe(
      estimateRunSignature([ing()], 6),
    );
  });

  it("quantité absente et quantité zéro : même empreinte", () => {
    const missing = [ing({ originalQuantity: MISSING_QUANTITY })];
    const zero = [ing({ originalQuantity: 0 })];

    expect(estimateRunSignature(missing, 4)).toBe(
      estimateRunSignature(zero, 4),
    );
  });

  it("deux ingrédients de même ref : chacun compte, pas d'écrasement", () => {
    const twoLines = [
      ing({ ref: "oig", name: "Oignons", originalQuantity: 100 }),
      ing({ ref: "oig", name: "Oignons", originalQuantity: 150 }),
    ];
    const otherSecond = [
      ing({ ref: "oig", name: "Oignons", originalQuantity: 100 }),
      ing({ ref: "oig", name: "Oignons", originalQuantity: 200 }),
    ];

    expect(estimateRunSignature(twoLines, 4)).not.toBe(
      estimateRunSignature(otherSecond, 4),
    );
  });

  it("ordre des ingrédients inversé : empreinte différente", () => {
    const farine = ing({ ref: "far", name: "Farine" });
    const beurre = ing({ ref: "beu", name: "Beurre" });

    expect(estimateRunSignature([farine, beurre], 4)).not.toBe(
      estimateRunSignature([beurre, farine], 4),
    );
  });
});

describe("estimateBlockReason — garde de disponibilité", () => {
  it("couverts absents, nuls, non finis ou négatifs : no-plate", () => {
    const ingredients = [ing()];

    expect(estimateBlockReason(ingredients, null)).toBe("no-plate");
    expect(estimateBlockReason(ingredients, undefined)).toBe("no-plate");
    expect(estimateBlockReason(ingredients, 0)).toBe("no-plate");
    expect(estimateBlockReason(ingredients, Number.NaN)).toBe("no-plate");
    expect(estimateBlockReason(ingredients, -2)).toBe("no-plate");
  });

  it("couverts valides et liste d'ingrédients vide : no-ingredients", () => {
    expect(estimateBlockReason([], 4)).toBe("no-ingredients");
  });

  it("couverts valides et toutes les quantités à zéro : no-ingredients", () => {
    const ingredients = [
      ing({ originalQuantity: 0 }),
      ing({ ref: "beu", name: "Beurre", originalQuantity: 0 }),
    ];

    expect(estimateBlockReason(ingredients, 4)).toBe("no-ingredients");
  });

  it("couverts valides et tous les ingrédients « au goût » : no-ingredients", () => {
    const ingredients = [
      ing({ name: "Sel", originalUnit: "au goût" }),
      ing({ ref: "poi", name: "Poivre", originalUnit: "au goût" }),
    ];

    expect(estimateBlockReason(ingredients, 4)).toBe("no-ingredients");
  });

  it("un ingrédient chiffré parmi des non chiffrés : génération possible", () => {
    const ingredients = [
      ing({ name: "Sel", originalUnit: "au goût" }),
      ing({
        ref: "far",
        name: "Farine",
        originalQuantity: 200,
        originalUnit: "gr.",
      }),
      ing({ ref: "eau", name: "Eau", originalQuantity: 0, originalUnit: "ml" }),
    ];

    expect(estimateBlockReason(ingredients, 4)).toBeNull();
  });

  it("deux couverts et un ingrédient chiffré : génération possible", () => {
    expect(estimateBlockReason([ing()], 2)).toBeNull();
  });
});
