/**
 * Libellé de duplication — convention `v{n} - {utilisateur}`, unicité.
 */

import { describe, it, expect } from "vitest";
import { buildDuplicateVersionLabel } from "../recipe-version-label";

describe("buildDuplicateVersionLabel", () => {
  it("suit la convention v{n} - {utilisateur} quand le couple est libre", () => {
    expect(
      buildDuplicateVersionLabel({
        title: "Tarte aux pommes",
        rank: 2,
        userName: "Camille",
        existing: [],
      }),
    ).toBe("v2 - Camille");
  });

  it("suffixe automatiquement un couple titre + libellé déjà pris", () => {
    const existing = [
      { title: "Tarte aux pommes", versionLabel: "v2 - Camille" },
      { title: "Tarte aux pommes", versionLabel: "v2 - Camille-2" },
      { title: "Autre recette", versionLabel: "v2 - Camille-3" },
    ];

    expect(
      buildDuplicateVersionLabel({
        title: "Tarte aux pommes",
        rank: 2,
        userName: "Camille",
        existing,
      }),
    ).toBe("v2 - Camille-3");
  });

  it("autorise deux versions d'un même titre avec des libellés différents", () => {
    expect(
      buildDuplicateVersionLabel({
        title: "Tarte aux pommes",
        rank: 3,
        userName: "Camille",
        existing: [{ title: "Tarte aux pommes", versionLabel: "v2 - Camille" }],
      }),
    ).toBe("v3 - Camille");
  });

  it("compare titres et libellés sans casse ni espaces de bord", () => {
    expect(
      buildDuplicateVersionLabel({
        title: "  tarte aux pommes ",
        rank: 2,
        userName: "Camille",
        existing: [
          { title: "Tarte aux pommes", versionLabel: "V2 - camille " },
        ],
      }),
    ).toBe("v2 - Camille-2");
  });
});
