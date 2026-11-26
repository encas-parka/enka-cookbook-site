/**
 * ingredient-search — prévention des doublons du catalogue.
 *
 * Le moteur remplace fuzzysort sur les ingrédients : normalisation
 * (ligatures, accents, casse, ponctuation), tokens, pluriel s/x, union
 * (un token reconnu suffit à proposer le nom, la couverture règle le tri),
 * tolérance de frappe et surlignage échappé.
 */

import { describe, it, expect } from "vitest";
import type { Ingredient } from "$lib/types/recipes.types";
import {
  foldIngredientText,
  highlightIngredientName,
  searchIngredientCatalog,
  tokenizeIngredientText,
} from "../ingredient-search";

function ingredient(name: string, ref = name): Ingredient {
  return { ref, name, type: "autres" };
}

const CATALOG: Ingredient[] = [
  ingredient("Ail", "ail"),
  ingredient("Gousse d'ail", "gousse-ail"),
  ingredient("Chou-fleur", "chou-fleur"),
  ingredient("Chou blanc", "chou-blanc"),
  ingredient("Choux de Bruxelles", "choux-bruxelles"),
  ingredient("Courgette", "courgette"),
  ingredient("Courge", "courge"),
  ingredient("huile d'olive", "huile-olive"),
  ingredient("Huile de tournesol", "huile-tournesol"),
  ingredient("Jus de citron", "jus-citron"),
  ingredient("Levure boulangère", "levure-boulangere"),
  ingredient("Levure de boulanger", "levure-boulanger"),
  ingredient("Levure fraîche", "levure-fraiche"),
  ingredient("Oeuf", "oeuf"),
  ingredient("Oeuf de caille", "oeuf-caille"),
  ingredient("Oignon", "oignon"),
  ingredient("Poivron", "poivron"),
  ingredient("Pomme de terre", "pomme-de-terre"),
  ingredient("Rognon de porc", "rognon"),
  ingredient("Semoule grosse (blé)", "semoule-grosse"),
  ingredient("Semoule moyenne (blé)", "semoule-moyenne"),
  ingredient("Tomate", "tomate"),
  ingredient("Tomate (conserve)", "tomate-conserve"),
  ingredient("Tomates cerises", "tomates-cerises"),
];

function names(query: string, limit = 50): string[] {
  return searchIngredientCatalog(query, CATALOG, { limit }).map(
    (result) => result.ingredient.name,
  );
}

describe("ingredient-search — normalisation", () => {
  it("déplie ligatures, accents, casse et ponctuation", () => {
    expect(foldIngredientText("Chou-fleur")).toBe("chou fleur");
    expect(foldIngredientText("Œufs à la coque")).toBe("oeufs a la coque");
    expect(foldIngredientText("Crème fraîche")).toBe("creme fraiche");
    expect(foldIngredientText("Tête d'ail")).toBe("tete d ail");
    expect(foldIngredientText(" Tête  d ’ail ")).toBe("tete d ail");
  });

  it("découpe en tokens, retire les mots vides et neutralise le pluriel s/x", () => {
    expect(tokenizeIngredientText("Pommes de terre")).toEqual([
      "pomme",
      "terre",
    ]);
    expect(tokenizeIngredientText("Choux-fleurs")).toEqual(["chou", "fleur"]);
    expect(tokenizeIngredientText("Semoule grosse (blé)")).toEqual([
      "semoule",
      "grosse",
      "ble",
    ]);
    expect(tokenizeIngredientText("Gousses d'ail")).toEqual(["gousse", "ail"]);
  });

  it("une requête réduite à un mot vide reste cherchable", () => {
    expect(tokenizeIngredientText("a")).toEqual(["a"]);
    expect(tokenizeIngredientText("de")).toEqual(["de"]);
  });
});

describe("ingredient-search — variantes d'écriture", () => {
  it("tirets, espaces et pluriels retombent sur le même produit", () => {
    expect(names("choux fleur")[0]).toBe("Chou-fleur");
    expect(names("choux-fleurs")[0]).toBe("Chou-fleur");
    expect(names("chou fleurs")[0]).toBe("Chou-fleur");
    expect(names("oeufs")[0]).toBe("Oeuf");
    expect(names("pommes de terre")[0]).toBe("Pomme de terre");
    expect(names("poivrons")[0]).toBe("Poivron");
    expect(names("courgettes")[0]).toBe("Courgette");
  });

  it("l'ordre des mots n'est pas exigé", () => {
    expect(names("semoule grosse")[0]).toBe("Semoule grosse (blé)");
    expect(names("citron jus")[0]).toBe("Jus de citron");
  });

  it("une faute de frappe simple reste couverte", () => {
    expect(names("chou fler")[0]).toBe("Chou-fleur");
    expect(names("ognons")[0]).toBe("Oignon");
  });

  it("ne confond pas les produits proches", () => {
    const onionMatches = names("ognons");
    expect(onionMatches).not.toContain("Rognon de porc");
    const courgetteMatches = names("courgettes");
    expect(courgetteMatches).not.toContain("Courge");
  });
});

describe("ingredient-search — union et classement", () => {
  it("un token entier suffit à proposer le nom, la couverture règle le tri", () => {
    const matches = names("levure boulangere");
    expect(matches[0]).toBe("Levure boulangère");
    expect(matches.indexOf("Levure fraîche")).toBeGreaterThan(
      matches.indexOf("Levure boulangère"),
    );
  });

  it("un mot absent du catalogue ne supprime pas les produits proches", () => {
    const oliveMatches = names("huile d'olive vierge");
    expect(oliveMatches[0]).toBe("huile d'olive");
    expect(oliveMatches).toContain("Huile de tournesol");
  });

  it("un mot absent du catalogue ne supprime pas les produits proches (tomate)", () => {
    const tomatoMatches = names("tomate pelé");
    expect(tomatoMatches[0]).toBe("Tomate");
    expect(tomatoMatches).toContain("Tomate (conserve)");
  });

  it("un nom exact passe devant ses variantes", () => {
    const ailMatches = names("ail");
    expect(ailMatches[0]).toBe("Ail");
    expect(ailMatches).toContain("Gousse d'ail");

    const tomatoMatches = names("tomate");
    expect(tomatoMatches[0]).toBe("Tomate");
    expect(tomatoMatches).toContain("Tomates cerises");
  });

  it("une requête sans aucun token reconnu ne renvoie rien", () => {
    expect(names("xyzzynonexistant")).toEqual([]);
    expect(names("")).toEqual([]);
  });

  it("respecte la limite de résultats", () => {
    expect(names("ail", 1)).toHaveLength(1);
  });
});

describe("ingredient-search — surlignage", () => {
  it("marque les mots couverts et conserve les séparateurs", () => {
    expect(
      highlightIngredientName(
        "Chou-fleur",
        tokenizeIngredientText("choux fleur"),
      ),
    ).toBe("<mark>Chou</mark>-<mark>fleur</mark>");
    expect(
      highlightIngredientName(
        "Jus de citron",
        tokenizeIngredientText("citron"),
      ),
    ).toBe("Jus de <mark>citron</mark>");
    expect(
      highlightIngredientName(
        "Tomate (conserve)",
        tokenizeIngredientText("tomate"),
      ),
    ).toBe("<mark>Tomate</mark> (conserve)");
  });

  it("échappe le HTML du nom avant d'injecter les balises", () => {
    expect(
      highlightIngredientName("<script>", tokenizeIngredientText("script")),
    ).toBe("&lt;<mark>script</mark>&gt;");
  });
});
