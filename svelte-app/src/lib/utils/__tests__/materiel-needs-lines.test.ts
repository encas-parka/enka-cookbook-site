import { describe, it, expect } from "vitest";
import {
  buildMaterielNeedLines,
  filterAndGroupNeedsLines,
  filterNeedsLines,
  groupNeedsLinesByType,
  materielNeedSourceKey,
  materielNeedTeams,
  type MaterielNeedLine,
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
    responsibleName: null,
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

function needLine(overrides: Partial<MaterielNeedLine> = {}): MaterielNeedLine {
  return {
    id: "line-a",
    name: "Ligne A",
    type: "other",
    besoinInitial: 0,
    headerId: null,
    catalogName: null,
    sources: [],
    confirmedTotalQty: 0,
    toCheckTotalQty: 0,
    foreignReservations: [],
    ...overrides,
  };
}

describe("lignes de besoins — regroupement et filtres purs", () => {
  it("regroupe par type dans l'ordre canonique, en conservant l'ordre des lignes", () => {
    const groups = groupNeedsLinesByType([
      needLine({ id: "other", type: "other" }),
      needLine({ id: "cooking-1", type: "cooking" }),
      needLine({ id: "dish", type: "dish" }),
      needLine({ id: "cooking-2", type: "cooking" }),
      needLine({ id: "unknown", type: "inconnu" }),
    ]);

    expect(groups.map((group) => group.type)).toEqual([
      "cooking",
      "dish",
      "other",
    ]);
    expect(groups[0].lines.map((line) => line.id)).toEqual([
      "cooking-1",
      "cooking-2",
    ]);
    // Un type hors domaine rejoint « other », comme dans l'inventaire.
    expect(groups[2].lines.map((line) => line.id)).toEqual([
      "other",
      "unknown",
    ]);
  });

  it("le segment Déclaré lit besoinInitial, pas la quantité en cours d'édition", () => {
    const declared = needLine({ id: "declared", besoinInitial: 4 });
    const draft = needLine({ id: "draft", besoinInitial: 0 });

    expect(
      filterNeedsLines([declared, draft], {
        segment: "declared",
        teamId: "",
      }).map((line) => line.id),
    ).toEqual(["declared"]);
  });

  it("le filtre team retient les lignes à source disponible ou réservée", () => {
    const available = needLine({
      id: "available",
      sources: [source({ teamId: "team-a" })],
    });
    const reserved = needLine({
      id: "reserved",
      sources: [
        source({
          teamId: "team-a",
          materielId: "mat-reserved",
          availableForPeriod: 0,
          reservedBaseline: 2,
          dispoRelative: 2,
        }),
      ],
    });
    const otherTeam = needLine({
      id: "other-team",
      sources: [
        source({
          teamId: "team-b",
          teamName: "Team B",
          materielId: "mat-b",
        }),
      ],
    });

    expect(
      filterNeedsLines([available, reserved, otherTeam], {
        segment: "",
        teamId: "team-a",
      }).map((line) => line.id),
    ).toEqual(["available", "reserved"]);
    expect(materielNeedTeams([available, reserved, otherTeam])).toEqual([
      { teamId: "team-a", teamName: "Team A" },
      { teamId: "team-b", teamName: "Team B" },
    ]);
  });

  it("segment et team se combinent en ET puis se regroupent", () => {
    const kept = needLine({
      id: "kept",
      type: "cooking",
      besoinInitial: 2,
      sources: [source({ teamId: "team-a" })],
    });
    const draft = needLine({
      id: "draft",
      type: "cooking",
      sources: [source({ teamId: "team-a", materielId: "mat-2" })],
    });
    const otherTeam = needLine({
      id: "other-team",
      type: "dish",
      besoinInitial: 3,
      sources: [
        source({
          teamId: "team-b",
          teamName: "Team B",
          materielId: "mat-3",
        }),
      ],
    });

    const groups = filterAndGroupNeedsLines([kept, draft, otherTeam], {
      segment: "declared",
      teamId: "team-a",
    });
    expect(groups.map((group) => group.type)).toEqual(["cooking"]);
    expect(groups[0].lines.map((line) => line.id)).toEqual(["kept"]);
  });
});

describe("buildMaterielNeedLines — buckets d'apports", () => {
  it("totaux par statut sur tous les apports, détail étranger en plus", () => {
    const lines = buildMaterielNeedLines({
      catalog: [{ name: "Gastro 1/1", type: "cooking" }],
      headers: [
        {
          id: "h-1",
          name: "Gastro 1/1",
          type: "cooking",
          quantity: 20,
          allocations: [
            {
              quantity: 2,
              status: "confirmed",
              loanId: null,
              fromTeamName: null,
              isMyTeamLoan: false,
            },
            {
              quantity: 1,
              status: "to_check",
              loanId: null,
              fromTeamName: null,
              isMyTeamLoan: false,
            },
            {
              quantity: 4,
              status: "confirmed",
              loanId: "my-loan",
              fromTeamName: "Team A",
              isMyTeamLoan: true,
            },
            {
              quantity: 3,
              status: "confirmed",
              loanId: "foreign-1",
              fromTeamName: "Team Étrangère",
              isMyTeamLoan: false,
            },
            {
              quantity: 2,
              status: "confirmed",
              loanId: "foreign-2",
              fromTeamName: "Team Étrangère",
              isMyTeamLoan: false,
            },
            {
              quantity: 5,
              status: "confirmed",
              loanId: "foreign-3",
              fromTeamName: null,
              isMyTeamLoan: false,
            },
            {
              quantity: 7,
              status: "to_find",
              loanId: null,
              fromTeamName: null,
              isMyTeamLoan: false,
            },
          ],
        },
      ],
      teams: [],
    });

    expect(lines).toHaveLength(1);
    // Même invariant que la card : totaux par statut, prêts inclus
    // (manuel 2 + prêt mien 4 + étrangers 3 + 2 + 5 = 16 confirmés).
    expect(lines[0].confirmedTotalQty).toBe(16);
    expect(lines[0].toCheckTotalQty).toBe(1);
    // Détail étranger conservé à l'intérieur du total ; mes prêts hors détail.
    expect(lines[0].foreignReservations).toEqual([
      { teamName: "Team Étrangère", quantity: 5 },
      { teamName: "Réservation externe", quantity: 5 },
    ]);
  });

  it("sans apports fournis, les compteurs restent à zéro", () => {
    const lines = buildMaterielNeedLines({
      catalog: [{ name: "Gastro 1/1", type: "cooking" }],
      headers: [
        { id: "h-1", name: "Gastro 1/1", type: "cooking", quantity: 3 },
      ],
      teams: [],
    });
    expect(lines[0].confirmedTotalQty).toBe(0);
    expect(lines[0].toCheckTotalQty).toBe(0);
    expect(lines[0].foreignReservations).toEqual([]);
  });
});
