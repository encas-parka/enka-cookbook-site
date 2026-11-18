/**
 * Dérivation du `versionLabel` — priorités, delta, unicité, accents.
 *
 * Tests purs (aucun montage) : le dériveur est une fonction de décision, la
 * surface d'appel (modale, orchestrateurs) appartient aux lots suivants.
 */

import { describe, it, expect } from "vitest";
import {
  deriveOrientationBadges,
  deriveVersionLabel,
} from "../recipe-version-derive";

const TITLE = "Blanquette de veau";

describe("deriveVersionLabel — correction", () => {
  it("étiquette une correction « corrigée »", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "corriger",
        existing: [],
      }),
    ).toBe("corrigée");
  });

  it("n'expose jamais les motifs dans le label", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "corriger",
        subReasons: ["quantites", "temps"],
        existing: [],
      }),
    ).toBe("corrigée");
  });

  it("« autre » seul suffit à qualifier une correction", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "corriger",
        subReasons: ["autre"],
        // Des cases d'adaptation cochées ne débordent pas sur une correction.
        regime: ["vegetarien"],
        existing: [],
      }),
    ).toBe("corrigée");
  });
});

describe("deriveVersionLabel — priorités d'une variante", () => {
  it("le régime piloté passe avant orientation et saison", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: ["vegetarien"],
        subReasons: ["economique"],
        saison: ["ete"],
        existing: [],
      }),
    ).toBe("végétarienne");
  });

  it("l'orientation passe avant la saison", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: ["gourmande"],
        saison: ["automne"],
        existing: [],
      }),
    ).toBe("gourmande");
  });

  it("la saison seule produit son fragment", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        saison: ["ete"],
        existing: [],
      }),
    ).toBe("d'été");
  });

  it("aucune case cochée retombe sur « variante »", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: [],
        regime: [],
        saison: [],
        existing: [],
      }),
    ).toBe("variante");
  });

  it("entre plusieurs régimes, l'ordre de la table fait foi", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: ["vegan", "vegetarien"],
        existing: [],
      }),
    ).toBe("végétarienne");
  });
});

describe("deriveVersionLabel — delta", () => {
  it("un régime hérité mais non coché ne produit pas de label", () => {
    // La source est déjà végétarienne : la case cochée est la saison, le
    // régime hérité ne doit pas étiqueter la version.
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: [],
        saison: ["printemps"],
        existing: [],
      }),
    ).toBe("de printemps");
  });

  it("un régime non piloté (sans-lactose) ne produit pas de label", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: ["sans-lactose"],
        existing: [],
      }),
    ).toBe("variante");
  });
});

describe("deriveVersionLabel — unicité", () => {
  it("suffixe les collisions successives sur le même titre", () => {
    const existing = [
      { title: TITLE, versionLabel: "végétarienne" },
      { title: TITLE, versionLabel: "végétarienne-2" },
    ];

    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: ["vegetarien"],
        existing,
      }),
    ).toBe("végétarienne-3");
  });

  it("compare le label sans casse ni espaces de bord", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "corriger",
        existing: [{ title: `  ${TITLE} `, versionLabel: " CORRIGÉE " }],
      }),
    ).toBe("corrigée-2");
  });

  it("ignore les labels du même titre portés par une autre recette", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        regime: ["vegetarien"],
        existing: [{ title: "Tarte aux pommes", versionLabel: "végétarienne" }],
      }),
    ).toBe("végétarienne");
  });
});

describe("deriveOrientationBadges", () => {
  it("badge les orientations portées par les sous-raisons", () => {
    expect(
      deriveOrientationBadges({
        versionLabel: "variante",
        forkSubReasons: ["economique", "simple"],
      }),
    ).toEqual([
      { value: "economique", label: "économique" },
      { value: "simple", label: "simple" },
    ]);
  });

  it("suit l'ordre du dictionnaire, pas l'ordre de saisie", () => {
    expect(
      deriveOrientationBadges({
        forkSubReasons: ["gourmande", "economique"],
      }).map((badge) => badge.value),
    ).toEqual(["economique", "gourmande"]);
  });

  it("n'ajoute pas le badge déjà porté par le label", () => {
    expect(
      deriveOrientationBadges({
        versionLabel: "  ÉCONOMIQUE ",
        forkSubReasons: ["economique"],
      }),
    ).toEqual([]);
  });

  it("ignore les motifs de correction, les régimes et les saisons", () => {
    expect(
      deriveOrientationBadges({
        versionLabel: "corrigée",
        forkSubReasons: ["quantites", "temps", "etape", "autre"],
      }),
    ).toEqual([]);
  });

  it("sans sous-raison : aucun badge", () => {
    expect(
      deriveOrientationBadges({
        versionLabel: "variante",
        forkSubReasons: null,
      }),
    ).toEqual([]);
    expect(deriveOrientationBadges({})).toEqual([]);
  });
});
