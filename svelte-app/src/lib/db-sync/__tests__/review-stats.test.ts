/**
 * Agrégat d'avis — logique pure partagée avec les hooks JSVM
 * (`pocketbase/pb_hooks/lib/review-stats.js`).
 *
 * Le test importe le module réel chargé par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le même code.
 */

import { describe, expect, it } from "vitest";

import * as stats from "../../../../../pocketbase/pb_hooks/lib/review-stats.js";

interface ReviewInput {
  rating?: number | null;
}

interface RecipeStats {
  ratingSum: number;
  ratingCount: number;
  reviewCount: number;
}

const compute = (
  stats as unknown as {
    computeRecipeStats: (reviews: ReviewInput[] | undefined) => RecipeStats;
  }
).computeRecipeStats;

describe("computeRecipeStats", () => {
  it("retourne des zéros sans avis", () => {
    expect(compute([])).toEqual({
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 0,
    });
  });

  it("compte toutes les notes de 1 à 5", () => {
    expect(compute([1, 2, 3, 4, 5].map((rating) => ({ rating })))).toEqual({
      ratingSum: 15,
      ratingCount: 5,
      reviewCount: 5,
    });
  });

  it("traite la note 0 comme un avis sans note", () => {
    expect(compute([{ rating: 0 }, { rating: 0 }])).toEqual({
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 2,
    });
  });

  it("mélange notés et non notés sans fausser les compteurs", () => {
    expect(
      compute([
        { rating: 5 },
        { rating: 0 },
        { rating: 3 },
        {},
        { rating: null },
      ]),
    ).toEqual({
      ratingSum: 8,
      ratingCount: 2,
      reviewCount: 5,
    });
  });

  it("ignore une note négative (défensif, le schéma l'interdit)", () => {
    expect(compute([{ rating: -2 }, { rating: 4 }])).toEqual({
      ratingSum: 4,
      ratingCount: 1,
      reviewCount: 2,
    });
  });

  it("ignore une note non numérique", () => {
    // Le hook lit `record.getNumber("rating")` ; ce garde-fou couvre une entrée
    // construite à la main (import, futur appelant).
    expect(compute([{ rating: "4" as unknown as number }])).toEqual({
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });
  });

  it("tolère une entrée absente", () => {
    expect(compute(undefined)).toEqual({
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 0,
    });
  });
});
