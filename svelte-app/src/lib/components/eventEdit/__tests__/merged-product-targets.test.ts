/**
 * Construction de la map des fusions produits → cibles (lecture seule,
 * pour la mention sur les cartes recettes).
 *
 * Contrats épinglés : ref source = ingredientRef trimé ; cible résolue par
 * id dans le même lot ; produit manuel (ref vide) et cible absente ou sans
 * nom produisent aucune entrée plutôt qu'une mention cassée.
 */

import { describe, expect, it } from "vitest";
import {
  buildMergedTargetsByRef,
  type ProductMergeRow,
} from "../merged-product-targets";

function row(overrides: Partial<ProductMergeRow>): ProductMergeRow {
  return {
    id: "produit000000001",
    ingredientRef: null,
    mergedInto: null,
    productName: "Produit",
    ...overrides,
  };
}

describe("buildMergedTargetsByRef", () => {
  it("une fusion simple donne ref source → nom de la cible", () => {
    const rows = [
      row({
        id: "beurre0000000001",
        ingredientRef: " beurre ",
        mergedInto: "margarine0000001",
        productName: "Beurre",
      }),
      row({ id: "margarine0000001", productName: "Margarine" }),
    ];

    expect(buildMergedTargetsByRef(rows)).toEqual(
      new Map([["beurre", "Margarine"]]),
    );
  });

  it("produit manuel fusionné (sans ingredientRef) : aucune entrée", () => {
    // Sans ref d'ingrédient, la source ne désigne aucune ligne de recette :
    // la mention n'a rien à signaler.
    const rows = [
      row({
        id: "manuel000000001",
        mergedInto: "margarine0000001",
        productName: "Achat perso",
      }),
      row({ id: "margarine0000001", productName: "Margarine" }),
    ];

    expect(buildMergedTargetsByRef(rows)).toEqual(new Map());
  });

  it("cible absente du lot ou sans nom : aucune entrée", () => {
    const rows = [
      row({
        id: "beurre0000000001",
        ingredientRef: "beurre",
        mergedInto: "cible_absente_00001",
        productName: "Beurre",
      }),
      row({
        id: "creme00000000001",
        ingredientRef: "creme",
        mergedInto: "cible0000000001",
        productName: "Crème",
      }),
      row({ id: "cible0000000001", productName: "  " }),
    ];

    expect(buildMergedTargetsByRef(rows)).toEqual(new Map());
  });

  it("produits non fusionnés : map vide", () => {
    const rows = [
      row({ id: "beurre0000000001", ingredientRef: "beurre" }),
      row({ id: "farine0000000001", ingredientRef: "farine" }),
    ];

    expect(buildMergedTargetsByRef(rows)).toEqual(new Map());
  });
});
