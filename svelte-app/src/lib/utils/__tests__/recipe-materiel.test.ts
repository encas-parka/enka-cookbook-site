import { describe, it, expect } from "vitest";
import {
  mergeRecipeMaterielSelection,
  parseRecipeMateriel,
  recipeMaterielCoversTarget,
  recipeMaterielDisplayItems,
  recipeMaterielDisplayName,
  recipeMaterielFromInput,
} from "../recipe-materiel";

describe("parseRecipeMateriel — forme {ref,name}[] sans compatibilité string[]", () => {
  it("conserve les objets valides et normalise ref/name", () => {
    expect(
      parseRecipeMateriel([
        { ref: " gamelle ", name: " Marmite " },
        { ref: "", name: "Machine à raclette" },
      ]),
    ).toEqual([
      { ref: "gamelle", name: "Marmite" },
      { ref: "", name: "Machine à raclette" },
    ]);
  });

  it("écarte les chaînes legacy et les entrées sans ref ni nom", () => {
    expect(
      parseRecipeMateriel([
        "Four",
        null,
        42,
        { ref: "", name: " " },
        { ref: "gamelle", name: "" },
      ]),
    ).toEqual([{ ref: "gamelle", name: "" }]);
  });

  it("retourne [] pour une valeur absente ou non-tableau", () => {
    expect(parseRecipeMateriel(null)).toEqual([]);
    expect(parseRecipeMateriel(undefined)).toEqual([]);
    expect(parseRecipeMateriel("[]")).toEqual([]);
  });
});

describe("recipeMaterielDisplayName — nom courant de la source", () => {
  it("résout un slug catalogue vers son nom courant, pas l'instantané", () => {
    expect(recipeMaterielDisplayName({ ref: "gamelle", name: "Marmite" })).toBe(
      "Gamelle",
    );
  });

  it("résout un besoin générique vers son nom courant", () => {
    expect(recipeMaterielDisplayName({ ref: "four", name: "Ancien nom" })).toBe(
      "Four",
    );
  });

  it("retombe sur l'instantané pour une saisie libre ou un ref inconnu", () => {
    expect(
      recipeMaterielDisplayName({ ref: "", name: "Machine à raclette" }),
    ).toBe("Machine à raclette");
    expect(
      recipeMaterielDisplayName({ ref: "slug-disparu", name: "Ancien nom" }),
    ).toBe("Ancien nom");
  });
});

describe("recipeMaterielDisplayItems — clés stables et nom résolu", () => {
  it("suffixe les doublons pour des clés de liste uniques", () => {
    const items = recipeMaterielDisplayItems([
      { ref: "gamelle", name: "Marmite" },
      { ref: "gamelle", name: "Marmite" },
      { ref: "", name: "Machine à raclette" },
    ]);

    expect(items.map((item) => item.name)).toEqual([
      "Gamelle",
      "Gamelle",
      "Machine à raclette",
    ]);
    expect(items.map((item) => item.key)).toEqual([
      "ref:gamelle",
      "ref:gamelle#1",
      "name:machine a raclette",
    ]);
  });
});

describe("recipeMaterielFromInput — rattachement exact", () => {
  it("rattache un nom normalisé de catalogue (casse, accents, espaces)", () => {
    expect(recipeMaterielFromInput("  POELE ")).toEqual({
      ref: "poele",
      name: "Poêle",
    });
  });

  it("rattache un alias exact de catalogue", () => {
    expect(recipeMaterielFromInput("Marmitte")).toEqual({
      ref: "gamelle",
      name: "Gamelle",
    });
  });

  it("rattache un besoin générique par son nom exact", () => {
    expect(recipeMaterielFromInput("Four")).toEqual({
      ref: "four",
      name: "Four",
    });
    expect(recipeMaterielFromInput("friteuse")).toEqual({
      ref: "friteuse",
      name: "Friteuse",
    });
  });

  it("ne fait aucune inférence floue : saisie libre hors catalogue", () => {
    expect(recipeMaterielFromInput("Marm")).toEqual({ ref: "", name: "Marm" });
    expect(recipeMaterielFromInput("Machine à raclette")).toEqual({
      ref: "",
      name: "Machine à raclette",
    });
  });

  it("retourne null pour une saisie vide", () => {
    expect(recipeMaterielFromInput("   ")).toBeNull();
  });
});

describe("recipeMaterielCoversTarget — couverture par le graphe", () => {
  it("un slug égal couvre la cible", () => {
    expect(
      recipeMaterielCoversTarget([{ ref: "four", name: "Four" }], "four"),
    ).toBe(true);
  });

  it("main et variante se couvrent dans les deux sens", () => {
    expect(
      recipeMaterielCoversTarget(
        [{ ref: "batteur", name: "Batteur" }],
        "fouet",
      ),
    ).toBe(true);
    expect(
      recipeMaterielCoversTarget([{ ref: "fouet", name: "Fouet" }], "batteur"),
    ).toBe(true);
  });

  it("générique et famille couverte se couvrent dans les deux sens", () => {
    expect(
      recipeMaterielCoversTarget(
        [{ ref: "four", name: "Four" }],
        "four-domestique",
      ),
    ).toBe(true);
    expect(
      recipeMaterielCoversTarget(
        [{ ref: "four-domestique", name: "Four Domestique" }],
        "four",
      ),
    ).toBe(true);
  });

  it("résout une saisie libre par nom exact ou alias avant couverture", () => {
    expect(
      recipeMaterielCoversTarget([{ ref: "", name: "Moule à cake" }], "moule"),
    ).toBe(true);
    expect(
      recipeMaterielCoversTarget([{ ref: "", name: "réfrigérateur" }], "frigo"),
    ).toBe(true);
    expect(
      recipeMaterielCoversTarget(
        [{ ref: "", name: "Machine à raclette" }],
        "frigo",
      ),
    ).toBe(false);
  });

  it("deux mains sœurs non compatibles ne se couvrent pas", () => {
    expect(
      recipeMaterielCoversTarget(
        [{ ref: "gastro-1-6", name: "Gastro 1/6" }],
        "gastro-1-1",
      ),
    ).toBe(false);
  });
});

describe("mergeRecipeMaterielSelection — fusion sans doublon", () => {
  it("ajoute les nouveaux items sans écraser l'existant", () => {
    expect(
      mergeRecipeMaterielSelection(
        [{ ref: "gamelle", name: "Marmite" }],
        [{ ref: "four", name: "Four" }],
      ),
    ).toEqual([
      { ref: "gamelle", name: "Marmite" },
      { ref: "four", name: "Four" },
    ]);
  });

  it("dédoublonne par identité ref ou nom normalisé", () => {
    const current = [
      { ref: "four", name: "Four" },
      { ref: "", name: "Machine à raclette" },
    ];
    expect(
      mergeRecipeMaterielSelection(current, [
        { ref: "four", name: "Four" },
        { ref: "", name: "Machine à raclette" },
      ]),
    ).toEqual(current);
  });

  it("normalise les valeurs et ignore les ajouts vides", () => {
    expect(
      mergeRecipeMaterielSelection(null, [
        { ref: " four ", name: " Four " },
        { ref: "", name: "  " },
      ]),
    ).toEqual([{ ref: "four", name: "Four" }]);
  });
});
