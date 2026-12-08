/**
 * recipe-markdown-export — sérialisation d'une fiche recette.
 *
 * Contrat : le Markdown porte le titre, les métadonnées utiles (couverts,
 * quantité, régimes, catégories), les ingrédients (nom, quantité, unité,
 * commentaire) et la préparation ; les champs absents ou vides ne laissent ni
 * section ni ligne vide parasite.
 */

import { describe, expect, it } from "vitest";
import {
  exportRecipeToMarkdown,
  type RecipeMarkdownInput,
} from "../recipe-markdown-export";

function makeRecipe(
  overrides: Partial<RecipeMarkdownInput> = {},
): RecipeMarkdownInput {
  return {
    title: "Tarte aux pommes",
    description: "Le classique du dimanche.",
    plate: 6,
    quantite_desc: "6 personnes",
    regime: ["végétarien"],
    categories: ["Dessert"],
    ingredients: [
      { name: "Pomme", originalQuantity: 6, originalUnit: "" },
      {
        name: "Farine",
        originalQuantity: 200,
        originalUnit: "gr.",
        comment: "tamisée",
      },
      { name: "Sel", originalQuantity: 0, originalUnit: "au goût" },
    ],
    preparation: "Éplucher les pommes.\n\nCuire 30 minutes.",
    ...overrides,
  };
}

describe("exportRecipeToMarkdown", () => {
  it("sérialise une recette complète", () => {
    const md = exportRecipeToMarkdown(makeRecipe());

    expect(md.startsWith("---\n# Tarte aux pommes")).toBe(true);
    expect(md).toContain("_Le classique du dimanche._");
    expect(md).toContain("- **Couverts** : 6");
    expect(md).toContain("- **Quantité** : 6 personnes");
    expect(md).toContain("- **Régimes** : végétarien");
    expect(md).toContain("- **Catégories** : Dessert");

    expect(md).toContain("## Ingrédients");
    expect(md).toContain("- Pomme : 6");
    expect(md).toContain("- Farine : 200 gr. (tamisée)");
    expect(md).toContain("- Sel : au goût");

    expect(md).toContain("## Préparation");
    expect(md).toContain("Éplucher les pommes.\n\nCuire 30 minutes.");
  });

  it("ajoute la préparation à l'avance quand elle existe", () => {
    const md = exportRecipeToMarkdown(
      makeRecipe({ preparation24h: "Laisser reposer la pâte une nuit." }),
    );

    expect(md).toContain("## Préparation à l'avance");
    expect(md).toContain("Laisser reposer la pâte une nuit.");
  });

  it("omet les champs absents sans laisser de section parasite", () => {
    const md = exportRecipeToMarkdown({
      title: "Bouillon",
      description: "  ",
      plate: null,
      quantite_desc: " ",
      regime: null,
      categories: [],
      ingredients: [],
      preparation: "",
      preparation24h: null,
    });

    expect(md).toBe("---\n# Bouillon");
  });

  it("ignore les listes faites de valeurs vides et les ingrédients sans nom", () => {
    const md = exportRecipeToMarkdown({
      title: "Bouillon",
      regime: ["", "  "],
      categories: ["", "Entrée"],
      ingredients: [{ name: " ", originalQuantity: 1, originalUnit: "l" }],
    });

    expect(md).toContain("- **Catégories** : Entrée");
    expect(md).not.toContain("Régimes");
    expect(md).not.toContain("## Ingrédients");
  });

  it("garde le nom sans quantité quand la quantité est absente", () => {
    const md = exportRecipeToMarkdown({
      title: "Sauce",
      ingredients: [{ name: "Poivre", originalQuantity: null }],
    });

    expect(md).toContain("- Poivre");
    expect(md).not.toContain("- Poivre :");
  });
});
