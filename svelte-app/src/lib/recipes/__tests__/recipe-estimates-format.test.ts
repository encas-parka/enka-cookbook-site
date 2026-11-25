/**
 * Règles de formatage français des estimations (spec nutrition/coût) :
 * kcal au multiple de 5 (plancher si partiel), grammes à une décimale sous
 * 10 g, coût par couvert à deux décimales, coût total à deux décimales sous
 * 10 € puis à l'euro, prix unitaire daté, date JJ/MM/AAAA. Aucun `Intl` ne
 * doit laisser d'espace insécable dans le texte rendu.
 */

import { describe, it, expect } from "vitest";
import {
  confidenceLabel,
  formatCostPerCover,
  formatCostTotal,
  formatGrams,
  formatKcal,
  formatQuantity,
  formatSnapshotDate,
  formatUnitPrice,
  ingredientWord,
  missingReasonLabel,
  priceQualityLabel,
  roundKcal,
} from "../recipe-estimates-format";

describe("formatKcal", () => {
  it("arrondit au multiple de 5 le plus proche", () => {
    expect(roundKcal(53.4)).toBe(55);
    expect(roundKcal(52.4)).toBe(50);
    expect(formatKcal(53.4)).toBe("≈ 55");
    expect(formatKcal(188.8)).toBe("≈ 190");
  });

  it("arrondit vers le bas pour un minimum", () => {
    expect(formatKcal(53.4, "at-least")).toBe("≥ 50");
    expect(formatKcal(60, "at-least")).toBe("≥ 60");
  });

  it("n'invente jamais zéro pour une valeur absente", () => {
    expect(formatKcal(null)).toBe("—");
    expect(formatKcal(null, "at-least")).toBe("—");
  });

  it("utilise l'espace simple de groupement", () => {
    const rendered = formatKcal(1505);
    expect(rendered).toBe("≈ 1 505");
    expect(rendered).not.toMatch(/[\u00a0\u202f]/);
  });
});

describe("formatGrams", () => {
  it("garde une décimale sous 10 g, arrondit à l'unité au-dessus", () => {
    expect(formatGrams(3.94)).toBe("3,9");
    expect(formatGrams(0.7)).toBe("0,7");
    expect(formatGrams(12.34)).toBe("12");
  });

  it("bascule à l'unité quand l'arrondi atteint 10", () => {
    expect(formatGrams(9.96)).toBe("10");
    expect(formatGrams(9.94)).toBe("9,9");
  });

  it("affiche « — » pour null", () => {
    expect(formatGrams(null)).toBe("—");
  });
});

describe("coûts", () => {
  it("affiche deux décimales par couvert", () => {
    expect(formatCostPerCover(0.37)).toBe("0,37 €");
    expect(formatCostPerCover(1)).toBe("1,00 €");
    expect(formatCostPerCover(null)).toBe("—");
  });

  it("garde deux décimales sous 10 €, à l'euro au-dessus", () => {
    expect(formatCostTotal(2.21)).toBe("2,21 €");
    expect(formatCostTotal(9.99)).toBe("9,99 €");
    expect(formatCostTotal(29.05)).toBe("29 €");
    expect(formatCostTotal(10)).toBe("10 €");
    expect(formatCostTotal(null)).toBe("—");
  });

  it("formate le prix unitaire avec son unité de référence", () => {
    expect(formatUnitPrice(3.49, "kg")).toBe("3,49 €/kg");
    expect(formatUnitPrice(2.1, "l")).toBe("2,10 €/l");
    expect(formatUnitPrice(0.32, "unit")).toBe("0,32 €/unité");
    expect(formatUnitPrice(null, "kg")).toBe("—");
  });

  it("formate les quantités du détail sans fausse précision", () => {
    expect(formatQuantity(400)).toBe("400");
    expect(formatQuantity(1.5)).toBe("1,5");
  });
});

describe("dates et libellés", () => {
  it("lit le format PocketBase en JJ/MM/AAAA", () => {
    expect(formatSnapshotDate("2025-11-12 00:00:00.000Z")).toBe("12/11/2025");
    expect(formatSnapshotDate(null)).toBeNull();
    expect(formatSnapshotDate("pas une date")).toBeNull();
  });

  it("garde le vocabulaire de la spec", () => {
    expect(confidenceLabel("haute")).toBe("haute");
    expect(confidenceLabel("basse")).toBe("basse");
    expect(confidenceLabel(null)).toBeNull();
    expect(priceQualityLabel("conventional")).toBe("Conventionnel");
    expect(priceQualityLabel("organic")).toBe("Bio");
  });

  it("nomme les motifs de non-calcul", () => {
    expect(missingReasonLabel("no-data")).toBe("donnée absente");
    expect(missingReasonLabel("unit-incompatible")).toBe("unité incompatible");
    expect(missingReasonLabel("no-conversion")).toBe("conversion absente");
    expect(missingReasonLabel("zero-quantity")).toBe("quantité nulle");
    expect(missingReasonLabel("unquantified")).toBe("non chiffré");
  });

  it("accorde le mot ingrédient", () => {
    expect(ingredientWord(0)).toBe("ingrédient");
    expect(ingredientWord(1)).toBe("ingrédient");
    expect(ingredientWord(2)).toBe("ingrédients");
  });
});
