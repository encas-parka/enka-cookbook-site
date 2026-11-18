/**
 * Suffixage d'unicité du `versionLabel` — mécanisme partagé par le dériveur.
 *
 * Le dériveur (`recipe-version-derive.test.ts`) couvre les labels produits ;
 * ces tests épinglent le helper d'unicité lui-même : périmètre du titre,
 * comparaison insensible à la casse et aux espaces de bord, suffixes successifs.
 */

import { describe, it, expect } from "vitest";
import { uniquifyVersionLabel } from "../recipe-version-label";

const TITLE = "Tarte aux pommes";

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
