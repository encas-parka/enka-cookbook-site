/**
 * Dérivation du `versionLabel` — raisons, orientations, unicité, accents.
 *
 * Tests purs (aucun montage) : le dériveur est une fonction de décision, la
 * surface d'appel (modale, orchestrateurs) appartient aux lots suivants.
 * Régime et saison n'entrent plus dans le label (arbitrage du 18-11) : leurs
 * anciens fragments, comme « végétarienne », ne sont plus que des labels
 * saisis à la main.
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
        existing: [],
      }),
    ).toBe("corrigée");
  });
});

describe("deriveVersionLabel — orientations d'une variante", () => {
  it("l'orientation cochée produit son fragment", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: ["gourmande"],
        existing: [],
      }),
    ).toBe("gourmande");
  });

  it("aucune case cochée retombe sur « variante »", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: [],
        existing: [],
      }),
    ).toBe("variante");
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        existing: [],
      }),
    ).toBe("variante");
  });

  it("entre plusieurs orientations, l'ordre du dictionnaire fait foi", () => {
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: ["gourmande", "simple"],
        existing: [],
      }),
    ).toBe("simple");
  });
});

describe("deriveVersionLabel — unicité", () => {
  it("suffixe les collisions successives sur le même titre", () => {
    const existing = [
      { title: TITLE, versionLabel: "économique" },
      { title: TITLE, versionLabel: "économique-2" },
    ];

    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: ["economique"],
        existing,
      }),
    ).toBe("économique-3");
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
    // « végétarienne » n'est plus produit par le dériveur : c'est un label
    // hérité, éditable, et il ne collisionne que sur son propre titre.
    expect(
      deriveVersionLabel({
        title: TITLE,
        reason: "adapter",
        subReasons: ["economique"],
        existing: [{ title: "Tarte aux pommes", versionLabel: "économique" }],
      }),
    ).toBe("économique");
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

  it("ignore les motifs de correction", () => {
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
