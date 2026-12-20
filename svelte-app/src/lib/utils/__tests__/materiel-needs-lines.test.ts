import { describe, it, expect } from "vitest";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
import {
  buildMaterielNeedLines,
  deriveHeaderTeamAvailabilities,
  filterAndGroupNeedsLines,
  filterNeedsLines,
  foreignReservingTeamNames,
  foreignTeamFilterKey,
  groupNeedsLines,
  groupNeedsLinesByType,
  loanTeamFilterKey,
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

    const sections = filterAndGroupNeedsLines([kept, draft, otherTeam], {
      segment: "declared",
      teamId: "team-a",
    });
    expect(sections.byType.map((group) => group.type)).toEqual(["cooking"]);
    expect(sections.byType[0].lines.map((line) => line.id)).toEqual(["kept"]);
    expect(sections.generic).toEqual([]);
  });

  it("un besoin générique filtré arrive dans la section générique, jamais dans Autre", () => {
    const generic = needLine({
      id: "generic-four",
      name: "Four",
      type: "other",
      entryKind: "generic",
      besoinInitial: 2,
    });
    const regular = needLine({
      id: "regular",
      type: "other",
      besoinInitial: 1,
    });
    const draftGeneric = needLine({
      id: "generic-draft",
      name: "Friteuse",
      type: "other",
      entryKind: "generic",
      besoinInitial: 0,
    });

    const sections = filterAndGroupNeedsLines(
      [generic, regular, draftGeneric],
      { segment: "declared", teamId: "" },
    );
    expect(sections.generic.map((line) => line.id)).toEqual(["generic-four"]);
    expect(
      sections.byType
        .find((group) => group.type === "other")
        ?.lines.map((line) => line.id),
    ).toEqual(["regular"]);
  });

  it("le filtre team + segment déclaré retient un besoin servi par une source compatible réservée", () => {
    // Besoin générique déclaré : la source réservée de l'équipe est la
    // variante, portée par compatibleSources de la ligne générique — pas
    // par ses sources exactes.
    const genericDeclared = needLine({
      id: "generic-declared",
      besoinInitial: 2,
      compatibleSources: [
        source({
          teamId: "team-a",
          materielId: "mat-variant",
          materielName: "Gamelle Inox 50L",
          availableForPeriod: 0,
          reservedBaseline: 2,
          dispoRelative: 2,
        }),
      ],
    });
    const genericOtherTeam = needLine({
      id: "generic-other-team",
      besoinInitial: 2,
      compatibleSources: [
        source({
          teamId: "team-b",
          teamName: "Team B",
          materielId: "mat-variant-b",
          materielName: "Gamelle Inox 50L",
        }),
      ],
    });
    const lines = [genericDeclared, genericOtherTeam];

    expect(
      filterNeedsLines(lines, { segment: "declared", teamId: "team-a" }).map(
        (line) => line.id,
      ),
    ).toEqual(["generic-declared"]);
    expect(materielNeedTeams(lines)).toEqual([
      { teamId: "team-a", teamName: "Team A" },
      { teamId: "team-b", teamName: "Team B" },
    ]);
  });

  it("materielNeedTeams inclut une équipe réservante étrangère absente des sources, après les miennes", () => {
    const mine = needLine({
      id: "mine",
      sources: [source({ teamId: "team-a" })],
    });
    const foreign = needLine({
      id: "foreign",
      sources: [source({ teamId: "team-a", materielId: "mat-2" })],
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 3 },
      ],
    });
    const dormant = needLine({
      id: "dormant",
      foreignReservations: [
        { teamId: null, teamName: "Team Dormante", quantity: 0 },
      ],
    });

    expect(materielNeedTeams([mine, foreign, dormant])).toEqual([
      { teamId: "team-a", teamName: "Team A" },
      { teamId: "foreign:Team Étrangère", teamName: "Team Étrangère" },
    ]);
  });

  it("materielNeedTeams déduplique une équipe à la fois source et réservante étrangère", () => {
    const sourceLine = needLine({
      id: "source-line",
      sources: [source({ teamId: "team-a" })],
    });
    const byName = needLine({
      id: "by-name",
      foreignReservations: [{ teamId: null, teamName: "Team A", quantity: 2 }],
    });
    const byId = needLine({
      id: "by-id",
      foreignReservations: [
        { teamId: "team-a", teamName: "Team A", quantity: 1 },
      ],
    });

    expect(materielNeedTeams([sourceLine, byName, byId])).toEqual([
      { teamId: "team-a", teamName: "Team A" },
    ]);
  });

  it("materielNeedTeams préfère l'id réel étranger connu sur un bucket à la clé par nom", () => {
    const encoded = needLine({
      id: "encoded",
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 2 },
      ],
    });
    const withId = needLine({
      id: "with-id",
      foreignReservations: [
        { teamId: "team-foreign", teamName: "Team Étrangère", quantity: 1 },
      ],
    });

    expect(materielNeedTeams([encoded, withId])).toEqual([
      { teamId: "team-foreign", teamName: "Team Étrangère" },
    ]);
  });

  it("foreignReservingTeamNames déduplique les réservations actives de toutes les lignes, quantité 0 exclue", () => {
    const first = needLine({
      id: "first",
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 3 },
        { teamId: null, teamName: "Team Dormante", quantity: 0 },
      ],
    });
    const second = needLine({
      id: "second",
      foreignReservations: [
        { teamId: "team-beta", teamName: "Team Bêta", quantity: 2 },
        { teamId: null, teamName: "Team Étrangère", quantity: 1 },
      ],
    });
    const dormantOnly = needLine({
      id: "dormant-only",
      foreignReservations: [
        { teamId: null, teamName: "Team Dormante", quantity: 0 },
      ],
    });

    expect(foreignReservingTeamNames([first, second])).toEqual([
      "Team Étrangère",
      "Team Bêta",
    ]);
    expect(foreignReservingTeamNames([dormantOnly])).toEqual([]);
    expect(foreignReservingTeamNames([needLine()])).toEqual([]);
    expect(foreignReservingTeamNames([])).toEqual([]);
  });

  it("le filtre par équipe étrangère retient ses réservations actives, sources ou pas", () => {
    const foreignKey = foreignTeamFilterKey("Team Étrangère");
    const withForeign = needLine({
      id: "with-foreign",
      besoinInitial: 3,
      sources: [source({ teamId: "team-a" })],
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 3 },
      ],
    });
    const foreignOnly = needLine({
      id: "foreign-only",
      besoinInitial: 2,
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 1 },
      ],
    });
    const otherForeign = needLine({
      id: "other-foreign",
      besoinInitial: 2,
      foreignReservations: [
        { teamId: null, teamName: "Autre Équipe", quantity: 1 },
      ],
    });
    const noForeign = needLine({
      id: "no-foreign",
      besoinInitial: 2,
      sources: [source({ teamId: "team-a", materielId: "mat-3" })],
    });
    const zeroForeign = needLine({
      id: "zero-foreign",
      besoinInitial: 2,
      foreignReservations: [
        { teamId: null, teamName: "Team Étrangère", quantity: 0 },
      ],
    });
    const lines = [
      withForeign,
      foreignOnly,
      otherForeign,
      noForeign,
      zeroForeign,
    ];

    expect(
      filterNeedsLines(lines, { segment: "", teamId: foreignKey }).map(
        (line) => line.id,
      ),
    ).toEqual(["with-foreign", "foreign-only"]);
    // ET avec le segment déclaré : la ligne à besoin 0 sort malgré sa réservation.
    expect(
      filterNeedsLines(
        [
          { ...foreignOnly, id: "foreign-draft", besoinInitial: 0 },
          foreignOnly,
        ],
        { segment: "declared", teamId: foreignKey },
      ).map((line) => line.id),
    ).toEqual(["foreign-only"]);
  });

  it("le filtre par l'id réel d'une équipe source retient aussi sa réservation étrangère sans id joint", () => {
    const sourceLine = needLine({
      id: "source-line",
      sources: [source({ teamId: "team-a" })],
    });
    const foreignLine = needLine({
      id: "foreign-line",
      foreignReservations: [{ teamId: null, teamName: "Team A", quantity: 2 }],
    });

    expect(
      filterNeedsLines([sourceLine, foreignLine], {
        segment: "",
        teamId: "team-a",
      }).map((line) => line.id),
    ).toEqual(["source-line", "foreign-line"]);
  });
});

describe("loanTeamFilterKey — identité de filtre d'un prêt pour la modale unifiée", () => {
  it("l'id réel du propriétaire prime sur les noms", () => {
    expect(
      loanTeamFilterKey({
        ownerId: "team-owner",
        ownerName: "Team Owner",
        fromTeamName: "Team Étrangère",
      }),
    ).toBe("team-owner");
  });

  it("sans id : le snapshot d'allocation, puis le nom du prêt chargé", () => {
    expect(
      loanTeamFilterKey({ fromTeamName: " Team Étrangère ", ownerName: "X" }),
    ).toBe("foreign:Team Étrangère");
    expect(loanTeamFilterKey({ ownerName: "Team Owner" })).toBe(
      "foreign:Team Owner",
    );
  });

  it("aucune source : chaîne vide, jamais un id inventé", () => {
    expect(loanTeamFilterKey({})).toBe("");
    expect(
      loanTeamFilterKey({ ownerId: null, ownerName: " ", fromTeamName: null }),
    ).toBe("");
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
    // teamId null : aucun apport ne joint l'id réel du prêt étranger.
    expect(lines[0].foreignReservations).toEqual([
      { teamId: null, teamName: "Team Étrangère", quantity: 5 },
      { teamId: null, teamName: "Réservation externe", quantity: 5 },
    ]);
  });

  it("un apport dont le prêt est lisible joint son id propriétaire au bucket", () => {
    const lines = buildMaterielNeedLines({
      catalog: [{ name: "Gastro 1/1", type: "cooking" }],
      headers: [
        {
          id: "h-1",
          name: "Gastro 1/1",
          type: "cooking",
          quantity: 10,
          allocations: [
            {
              quantity: 3,
              status: "confirmed",
              loanId: "foreign-1",
              fromTeamName: "Team Étrangère",
              fromTeamId: "team-foreign",
              isMyTeamLoan: false,
            },
            {
              quantity: 2,
              status: "confirmed",
              loanId: "foreign-2",
              fromTeamName: "Team Étrangère",
              fromTeamId: null,
              isMyTeamLoan: false,
            },
          ],
        },
      ],
      teams: [],
    });

    expect(lines[0].foreignReservations).toEqual([
      { teamId: "team-foreign", teamName: "Team Étrangère", quantity: 5 },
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

describe("deriveHeaderTeamAvailabilities — sources d'un header pour l'allocation manuelle", () => {
  it("identité par nom normalisé exact : casse/accents/espaces matchent, le voisin fuzzy non", () => {
    const result = deriveHeaderTeamAvailabilities({
      headerName: "  GASTRO  1/1 (10cm) ",
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          availableMateriels: [
            {
              materielId: "mat-a",
              materielName: "Gastro 1/1 (10cm)",
              totalQty: 8,
              availableForPeriod: 3,
            },
            {
              materielId: "mat-near",
              materielName: "Gastro 1/1 (15cm)",
              totalQty: 5,
              availableForPeriod: 5,
            },
          ],
        },
        {
          teamId: "team-b",
          teamName: "Team B",
          availableMateriels: [
            {
              materielId: "mat-b-near",
              materielName: "Gastro 1/1 (15cm)",
              totalQty: 5,
              availableForPeriod: 5,
            },
          ],
        },
      ],
      loanAllocations: [],
    });

    expect(result).toEqual([
      {
        teamId: "team-a",
        teamName: "Team A",
        availableForPeriod: 3,
        totalQty: 8,
        dispoRelative: 3,
        reservedBaseline: 0,
      },
    ]);
  });

  it("dispoRelative = dispo + baseline, baseline sommé des apports de prêt de l'équipe sur ce header", () => {
    const result = deriveHeaderTeamAvailabilities({
      headerName: "Chaises",
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          availableMateriels: [
            {
              materielId: "mat-a",
              materielName: "Chaises",
              totalQty: 10,
              availableForPeriod: 3,
            },
          ],
          loanItems: [
            {
              materielId: "mat-a",
              materielName: "Chaises",
              quantity: 6,
              totalQty: 10,
            },
          ],
        },
      ],
      loanAllocations: [
        { teamId: "team-a", materielId: "mat-a", quantity: 2 },
        { teamId: "team-a", materielId: "mat-a", quantity: 1 },
        // Un apport d'une autre équipe ou sans propriétaire résolu ne compte pas dans la baseline de Team A.
        { teamId: "team-b", materielId: "mat-a", quantity: 4 },
        { teamId: null, materielId: "mat-a", quantity: 4 },
        // Un apport d'un autre matériel source ne compte pas pour ce matériel.
        { teamId: "team-a", materielId: "mat-other", quantity: 5 },
      ],
    });

    expect(result).toEqual([
      {
        teamId: "team-a",
        teamName: "Team A",
        availableForPeriod: 3,
        totalQty: 10,
        dispoRelative: 6,
        reservedBaseline: 3,
      },
    ]);
  });

  it("item de prêt non disponible sur la période : visible seulement via sa baseline sur le header", () => {
    const teams = [
      {
        teamId: "team-a",
        teamName: "Team A",
        availableMateriels: [],
        loanItems: [
          {
            materielId: "mat-a",
            materielName: "Tables",
            quantity: 4,
            totalQty: 9,
          },
        ],
      },
    ];

    expect(
      deriveHeaderTeamAvailabilities({
        headerName: "Tables",
        teams,
        loanAllocations: [
          { teamId: "team-a", materielId: "mat-a", quantity: 4 },
        ],
      }),
    ).toEqual([
      {
        teamId: "team-a",
        teamName: "Team A",
        availableForPeriod: 0,
        totalQty: 9,
        dispoRelative: 4,
        reservedBaseline: 4,
      },
    ]);
    // Sans apport sur ce header, la source n'a ni dispo ni baseline : exclue.
    expect(
      deriveHeaderTeamAvailabilities({
        headerName: "Tables",
        teams,
        loanAllocations: [],
      }),
    ).toEqual([]);
  });

  it("source sans disponibilité ni baseline exclue ; deux matériels homonymes d'une équipe s'agrègent", () => {
    const result = deriveHeaderTeamAvailabilities({
      headerName: "Verres",
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          availableMateriels: [
            {
              materielId: "mat-a1",
              materielName: "Verres",
              totalQty: 6,
              availableForPeriod: 0,
            },
            {
              materielId: "mat-a2",
              materielName: "verres",
              totalQty: 4,
              availableForPeriod: 2,
            },
          ],
        },
        {
          teamId: "team-zero",
          teamName: "Team Zéro",
          availableMateriels: [
            {
              materielId: "mat-z",
              materielName: "Verres",
              totalQty: 7,
              availableForPeriod: 0,
            },
          ],
        },
      ],
      loanAllocations: [],
    });

    expect(result).toEqual([
      {
        teamId: "team-a",
        teamName: "Team A",
        availableForPeriod: 2,
        totalQty: 10,
        dispoRelative: 2,
        reservedBaseline: 0,
      },
    ]);
  });

  it("header sans correspondance ou sans nom : aucune source", () => {
    const teams = [
      {
        teamId: "team-a",
        teamName: "Team A",
        availableMateriels: [
          {
            materielId: "mat-a",
            materielName: "Chaises",
            totalQty: 6,
            availableForPeriod: 6,
          },
        ],
      },
    ];

    expect(
      deriveHeaderTeamAvailabilities({
        headerName: "Percolateur",
        teams,
        loanAllocations: [],
      }),
    ).toEqual([]);
    expect(
      deriveHeaderTeamAvailabilities({
        headerName: null,
        teams,
        loanAllocations: [],
      }),
    ).toEqual([]);
    expect(
      deriveHeaderTeamAvailabilities({
        headerName: "   ",
        teams: [
          {
            teamId: "team-a",
            teamName: "Team A",
            availableMateriels: [
              {
                materielId: "mat-empty",
                materielName: "",
                totalQty: 3,
                availableForPeriod: 3,
              },
            ],
          },
        ],
        loanAllocations: [],
      }),
    ).toEqual([]);
  });
});

describe("graphe de compatibilité profondeur 1 (ADR 0022) — besoin↔stock", () => {
  const catalog = [
    { slug: "gamelle", name: "Gamelle", type: "cooking", ref: null },
    {
      slug: "gamelle-inox-50l",
      name: "Gamelle Inox 50L",
      type: "cooking",
      ref: "gamelle",
    },
    {
      slug: "gamelle-alu-50l",
      name: "Gamelle Alu 50L",
      type: "cooking",
      ref: "gamelle",
    },
    { slug: "bassine", name: "Bassine", type: "other", ref: null },
  ];

  it("besoin générique : les variantes sont compatibles, sans doubler les sources exactes", () => {
    const lines = buildMaterielNeedLines({
      catalog,
      headers: [{ id: "h-1", name: "Gamelle", type: "cooking", quantity: 2 }],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({ materielName: "Gamelle Inox 50L" }),
            source({ materielId: "mat-g", materielName: "Gamelle" }),
          ],
        },
      ],
    });

    const generic = lines.find((line) => line.name === "Gamelle")!;
    expect(generic.isGeneric).toBe(true);
    expect(generic.familySlug).toBe("gamelle");
    expect(generic.sources.map((s) => s.materielName)).toEqual(["Gamelle"]);
    expect(generic.compatibleSources?.map((s) => s.materielName)).toEqual([
      "Gamelle Inox 50L",
    ]);
  });

  it("besoin précis : le stock générique est compatible ; la variante sœur ne l'est pas", () => {
    const lines = buildMaterielNeedLines({
      catalog,
      headers: [
        { id: "h-1", name: "Gamelle Inox 50L", type: "cooking", quantity: 1 },
      ],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({ materielName: "Gamelle" }),
            source({ materielId: "mat-alu", materielName: "Gamelle Alu 50L" }),
          ],
        },
      ],
    });

    const precise = lines.find((line) => line.name === "Gamelle Inox 50L")!;
    expect(precise.isGeneric).toBe(false);
    expect(precise.familySlug).toBe("gamelle");
    expect(precise.sources).toEqual([]);
    expect(precise.compatibleSources?.map((s) => s.materielName)).toEqual([
      "Gamelle",
    ]);
  });

  it("un alias ne crée jamais de rapprochement (« Marmite » ne sert pas « Gamelle »)", () => {
    const withAliases = [
      ...catalog,
      {
        slug: "gamelle",
        name: "Gamelle",
        type: "cooking",
        ref: null,
        aliases: ["marmite"],
      },
    ];
    const lines = buildMaterielNeedLines({
      catalog: withAliases,
      headers: [{ id: "h-1", name: "Marmite", type: "other", quantity: 1 }],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [source({ materielName: "Gamelle Inox 50L" })],
        },
      ],
    });
    const need = lines.find((line) => line.name === "Marmite")!;
    expect(need.compatibleSources ?? []).toEqual([]);
  });

  it("hors catalogue : appariement par nom normalisé exact seulement", () => {
    const lines = buildMaterielNeedLines({
      catalog,
      headers: [
        { id: "h-1", name: "Percolateur maison", type: "other", quantity: 1 },
      ],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({ materielName: "percolateur  MAISON" }),
            source({ materielId: "mat-g2", materielName: "Gamelle Inox 50L" }),
          ],
        },
      ],
    });
    const need = lines.find((line) => line.headerId === "h-1")!;
    expect(need.sources.map((s) => s.materielId)).toEqual(["mat-a"]);
    expect(need.compatibleSources ?? []).toEqual([]);
    expect(need.catalogSlug ?? null).toBeNull();
  });

  it("deriveHeaderTeamAvailabilities : graphe actif seulement quand le catalogue est fourni", () => {
    const teams = [
      {
        teamId: "team-a",
        teamName: "Team A",
        availableMateriels: [
          {
            materielId: "mat-var",
            materielName: "Gamelle Inox 50L",
            totalQty: 4,
            availableForPeriod: 3,
          },
          {
            materielId: "mat-sis",
            materielName: "Gamelle Alu 50L",
            totalQty: 4,
            availableForPeriod: 2,
          },
        ],
      },
    ];

    expect(
      deriveHeaderTeamAvailabilities({
        headerName: "Gamelle",
        teams,
        loanAllocations: [],
      }),
    ).toEqual([]);

    const generic = deriveHeaderTeamAvailabilities({
      headerName: "Gamelle",
      catalog,
      teams,
      loanAllocations: [],
    });
    expect(generic[0].availableForPeriod).toBe(5);

    const precise = deriveHeaderTeamAvailabilities({
      headerName: "Gamelle Inox 50L",
      catalog,
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          availableMateriels: [
            {
              materielId: "mat-gen",
              materielName: "Gamelle",
              totalQty: 2,
              availableForPeriod: 2,
            },
          ],
        },
      ],
      loanAllocations: [],
    });
    expect(precise[0].availableForPeriod).toBe(2);
  });
});

describe("besoins génériques — couverture bidirectionnelle et section dédiée", () => {
  const catalog = [
    { slug: "four-a", name: "Four A", type: "electronic", ref: null },
    {
      slug: "four-a-xl",
      name: "Four A XL",
      type: "electronic",
      ref: "four-a",
    },
    { slug: "friteuse-gaz", name: "Friteuse Gaz", type: "gaz", ref: null },
    {
      slug: "friteuse-double",
      name: "Friteuse Double",
      type: "gaz",
      ref: "friteuse-gaz",
    },
  ];
  const genericNeeds = [
    { slug: "four", name: "Four", type: "other", couvre: ["four-a"] },
    {
      slug: "friteuse",
      name: "Friteuse",
      type: "other",
      couvre: ["friteuse-gaz"],
    },
  ];
  const combined = [...catalog, ...genericNeeds];

  it("générique ↔ famille couverte (main ou variante) dans les deux sens", () => {
    const lines = buildMaterielNeedLines({
      catalog: combined,
      headers: [
        { id: "h-four", name: "Four", type: "other", quantity: 1 },
        { id: "h-xl", name: "Four A XL", type: "electronic", quantity: 1 },
      ],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({ materielId: "mat-a", materielName: "Four A" }),
            source({ materielId: "mat-a-xl", materielName: "Four A XL" }),
            source({ materielId: "mat-gen", materielName: "Four" }),
          ],
        },
      ],
    });

    const generic = lines.find((line) => line.catalogSlug === "four")!;
    expect(generic.entryKind).toBe("generic");
    expect(generic.type).toBe("other");
    expect(generic.sources.map((s) => s.materielId)).toEqual(["mat-gen"]);
    expect(generic.compatibleSources?.map((s) => s.materielId)).toEqual([
      "mat-a",
      "mat-a-xl",
    ]);

    // Réciproque : la famille couverte reçoit le stock générique, et reste
    // compatible avec le main de sa famille.
    const precise = lines.find((line) => line.catalogSlug === "four-a-xl")!;
    expect(precise.sources.map((s) => s.materielId)).toEqual(["mat-a-xl"]);
    expect(precise.compatibleSources?.map((s) => s.materielId)).toEqual([
      "mat-a",
      "mat-gen",
    ]);
  });

  it("friteuse couvre sa variante de famille", () => {
    const lines = buildMaterielNeedLines({
      catalog: combined,
      headers: [{ id: "h-f", name: "Friteuse", type: "other", quantity: 2 }],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({
              materielId: "mat-variant",
              materielName: "Friteuse Double",
            }),
          ],
        },
      ],
    });
    const generic = lines.find((line) => line.catalogSlug === "friteuse")!;
    expect(generic.entryKind).toBe("generic");
    expect(generic.compatibleSources?.map((s) => s.materielId)).toEqual([
      "mat-variant",
    ]);
  });

  it("catalogue réel : Four et Friteuse couvrent leurs familles", () => {
    const lines = buildMaterielNeedLines({
      catalog: [...MATERIEL_CATALOG, ...MATERIEL_GENERIC_NEEDS],
      headers: [{ id: "h-four", name: "Four", type: "other", quantity: 1 }],
      teams: [
        {
          teamId: "team-a",
          teamName: "Team A",
          sources: [
            source({
              materielId: "mat-four",
              materielName: "Four Gastro 220V",
            }),
            source({
              materielId: "mat-friteuse",
              materielName: "Friteuse Double Bac à Gaz",
            }),
          ],
        },
      ],
    });
    const four = lines.find((line) => line.catalogSlug === "four")!;
    expect(four.entryKind).toBe("generic");
    expect(four.compatibleSources?.map((s) => s.materielId)).toEqual([
      "mat-four",
    ]);
    const friteuse = lines.find((line) => line.catalogSlug === "friteuse")!;
    expect(friteuse.compatibleSources?.map((s) => s.materielId)).toEqual([
      "mat-friteuse",
    ]);
  });

  it("groupNeedsLines sépare les besoins génériques des groupes par type", () => {
    const lines = buildMaterielNeedLines({
      catalog: combined,
      headers: [],
      teams: [],
    });
    const sections = groupNeedsLines(lines);

    expect(sections.generic.map((line) => line.catalogSlug)).toEqual([
      "four",
      "friteuse",
    ]);
    expect(sections.byType.map((group) => group.type)).toEqual([
      "gaz",
      "electronic",
    ]);
    expect(
      sections.byType
        .flatMap((group) => group.lines)
        .some((line) => line.entryKind === "generic"),
    ).toBe(false);
  });
});
