/**
 * Helpers du module d'identité de version — suffixage d'unicité et
 * composition du nom d'affichage.
 *
 * Le dériveur (`recipe-version-derive.test.ts`) couvre les labels produits ;
 * ces tests épinglent les helpers eux-mêmes : périmètre du titre, comparaison
 * insensible à la casse et aux espaces de bord, suffixes successifs, puis la
 * convention d'affichage (titre puis libellé, libellé absent ou historique,
 * jamais d'inférence depuis la racine).
 */

import { describe, it, expect } from "vitest";
import {
  RECIPE_DISPLAY_NAME_SEPARATOR,
  recipeDisplayName,
  recipeVersionLabel,
  uniquifyVersionLabel,
} from "../recipe-version-label";

const TITLE = "Tarte aux pommes";

/** Une version héritée sans libellé : la composition ne doit pas lire la racine. */
const VERSIONED_WITHOUT_LABEL = {
  title: TITLE,
  rootRecipeId: "root-recipe-1",
};

describe("uniquifyVersionLabel", () => {
  it("rend le libellé tel quel quand le couple est libre", () => {
    expect(uniquifyVersionLabel("végétarienne", TITLE, [])).toBe(
      "végétarienne",
    );
  });

  it("suffixe automatiquement un couple titre + libellé déjà pris", () => {
    const existing = [
      { title: TITLE, versionLabel: "corrigée" },
      { title: TITLE, versionLabel: "corrigée-2" },
      { title: "Autre recette", versionLabel: "corrigée-3" },
    ];

    expect(uniquifyVersionLabel("corrigée", TITLE, existing)).toBe(
      "corrigée-3",
    );
  });

  it("ignore les libellés du même titre portés par une autre recette", () => {
    expect(
      uniquifyVersionLabel("végétarienne", TITLE, [
        { title: "Autre recette", versionLabel: "végétarienne" },
      ]),
    ).toBe("végétarienne");
  });

  it("compare titres et libellés sans casse ni espaces de bord", () => {
    expect(
      uniquifyVersionLabel("végétarienne", `  ${TITLE} `, [
        { title: TITLE, versionLabel: " VÉGÉTARIENNE " },
      ]),
    ).toBe("végétarienne-2");
  });
});

describe("recipeVersionLabel", () => {
  it("retourne null quand le libellé est absent", () => {
    expect(recipeVersionLabel({ title: TITLE })).toBeNull();
    expect(recipeVersionLabel({ title: TITLE, versionLabel: null })).toBeNull();
    expect(
      recipeVersionLabel({ title: TITLE, versionLabel: undefined }),
    ).toBeNull();
    expect(recipeVersionLabel({ title: TITLE, versionLabel: "" })).toBeNull();
    expect(
      recipeVersionLabel({ title: TITLE, versionLabel: "   " }),
    ).toBeNull();
  });

  it("nettoie les espaces de bord du libellé", () => {
    expect(
      recipeVersionLabel({ title: TITLE, versionLabel: "  végétarienne " }),
    ).toBe("végétarienne");
  });

  it("rend un libellé historique tel quel", () => {
    expect(
      recipeVersionLabel({ title: TITLE, versionLabel: "v2 - Camille" }),
    ).toBe("v2 - Camille");
  });
});

describe("recipeDisplayName", () => {
  it("rend le titre seul quand le libellé est absent", () => {
    expect(recipeDisplayName({ title: TITLE })).toBe(TITLE);
    expect(recipeDisplayName({ title: TITLE, versionLabel: null })).toBe(TITLE);
    expect(recipeDisplayName({ title: TITLE, versionLabel: "" })).toBe(TITLE);
    expect(recipeDisplayName({ title: TITLE, versionLabel: "   " })).toBe(
      TITLE,
    );
  });

  it("compose titre puis libellé avec le séparateur canonique", () => {
    expect(RECIPE_DISPLAY_NAME_SEPARATOR).toBe(" — ");
    expect(
      recipeDisplayName({ title: TITLE, versionLabel: "végétarienne" }),
    ).toBe(`Tarte aux pommes${RECIPE_DISPLAY_NAME_SEPARATOR}végétarienne`);
  });

  it("nettoie le libellé avant de composer", () => {
    expect(
      recipeDisplayName({ title: TITLE, versionLabel: "  végétarienne  " }),
    ).toBe("Tarte aux pommes — végétarienne");
  });

  it("rend un libellé historique tel quel, sans réinterprétation", () => {
    expect(
      recipeDisplayName({ title: TITLE, versionLabel: "v2 - Camille" }),
    ).toBe("Tarte aux pommes — v2 - Camille");
  });

  it("ne déduit jamais le libellé du rattachement à une racine", () => {
    expect(recipeVersionLabel(VERSIONED_WITHOUT_LABEL)).toBeNull();
    expect(recipeDisplayName(VERSIONED_WITHOUT_LABEL)).toBe(TITLE);
  });
});
