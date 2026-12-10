import { describe, it, expect } from "vitest";
import {
  buildMaterielNeedLines,
  materielNeedSourceKey,
  type MaterielNeedSourceInput,
} from "../materiel-needs-lines";

function source(
  overrides: Partial<MaterielNeedSourceInput> = {},
): MaterielNeedSourceInput {
  return {
    teamId: "team-a",
    teamName: "Team A",
    materielId: "mat-a",
    materielName: "Gastro 1/1",
    type: "cooking",
    location: "Cuisine",
    totalQty: 6,
    availableForPeriod: 4,
    reservedBaseline: 0,
    dispoRelative: 4,
    existingLoanId: null,
    loanEditable: true,
    ...overrides,
  };
}

describe("buildMaterielNeedLines — fusion par nom normalisé exact", () => {
  it("réconcilie accents, casse et espaces sans fusionner un nom proche", () => {
    const lines = buildMaterielNeedLines({
      catalog: [{ name: "Gastro 1/1 (10cm)", type: "cooking" }],
      headers: [
        {
          id: "header-1",
          name: "  gasTro  1/1 (10cm) ",
          type: "cooking",
          quantity: 3,
        },
      ],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [source({ materielName: "GASTRO 1/1 (10CM)" })],
        },
      ],
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].id).toBe("header:header-1");
    expect(lines[0].headerId).toBe("header-1");
    expect(lines[0].catalogName).toBe("Gastro 1/1 (10cm)");
    expect(lines[0].besoinInitial).toBe(3);
    expect(lines[0].sources).toHaveLength(1);

    const distinct = buildMaterielNeedLines({
      catalog: [{ name: "Gastro 1/1 (10cm)", type: "cooking" }],
      headers: [],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [source({ materielName: "Gastro 1/1 (15cm)" })],
        },
      ],
    });
    expect(distinct).toHaveLength(2);
  });

  it("un header existant fournit l'id et la quantité ; le doublon reste sa ligne", () => {
    const lines = buildMaterielNeedLines({
      catalog: [{ name: "Tables pliantes", type: "other" }],
      headers: [
        { id: "h-1", name: "Tables pliantes", type: "other", quantity: 5 },
        { id: "h-2", name: "tables pliantes", type: "other", quantity: 2 },
      ],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [source({ materielName: "TABLES PLIANTES" })],
        },
      ],
    });

    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.id)).toEqual(["header:h-1", "header:h-2"]);
    expect(lines.map((line) => line.besoinInitial)).toEqual([5, 2]);
    expect(lines[0].sources).toHaveLength(1);
    expect(lines[1].sources).toHaveLength(0);
  });

  it("un matériel d'équipe sans équivalent ouvre sa ligne avec type et lieu", () => {
    const lines = buildMaterielNeedLines({
      catalog: [],
      headers: [],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({
              materielId: "mat-orphan",
              materielName: "Tréteaux spéciaux",
              type: "tools",
              location: "Garage",
            }),
          ],
        },
      ],
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].id).toBe("team:treteaux speciaux");
    expect(lines[0].name).toBe("Tréteaux spéciaux");
    expect(lines[0].type).toBe("tools");
    expect(lines[0].besoinInitial).toBe(0);
    expect(lines[0].sources[0].location).toBe("Garage");
    expect(lines[0].sources[0].dispoRelative).toBe(4);
  });

  it("plusieurs équipes sur le même nom partagent une ligne et plusieurs sources", () => {
    const lines = buildMaterielNeedLines({
      catalog: [],
      headers: [],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [source({ materielId: "mat-a" })],
        },
        {
          teamId: "team-b",
          teamName: "Équipe B",
          sources: [
            source({
              teamId: "team-b",
              teamName: "Équipe B",
              materielId: "mat-b",
              materielName: "Gastro 1/1",
            }),
          ],
        },
      ],
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].sources).toHaveLength(2);
    expect(lines[0].sources.map((s) => s.teamName)).toEqual([
      "Team A",
      "Équipe B",
    ]);
    expect(
      lines[0].sources.map((s) =>
        materielNeedSourceKey(s.teamId, s.materielId),
      ),
    ).toEqual(["team-a::mat-a", "team-b::mat-b"]);
  });
});
