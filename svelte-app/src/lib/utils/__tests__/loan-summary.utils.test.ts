import { describe, it, expect } from "vitest";
import {
  getTeamLoanHighlights,
  getUserLoanHighlights,
  summarizeLoanItems,
} from "../loan-summary.utils";
import { enrichLoanFromDb } from "../materiel.utils";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import type { MaterielLoan } from "$lib/types/pb";

const TEAM = "teamA";
const OTHER_TEAM = "teamB";
const TODAY = "2026-11-11";

function loan(overrides: Partial<MaterielLoan> = {}): EnrichedMaterielLoan {
  return enrichLoanFromDb({
    id: "loan",
    created: "2026-11-01T00:00:00.000Z",
    updated: "2026-11-01T00:00:00.000Z",
    borrowerUser: null,
    eventId: null,
    startDate: "2026-11-11",
    endDate: "2026-11-12",
    status: "accepted",
    createdBy: null,
    responsibleId: null,
    responsibleName: "Marion",
    ownerId: TEAM,
    ownerName: "Team A",
    materiels: [{ materielId: "m1", materielName: "Assiettes", quantity: 4 }],
    notes: null,
    completedAt: null,
    returnedAt: null,
    returnNotes: null,
    eventName: null,
    ...overrides,
  });
}

describe("getTeamLoanHighlights", () => {
  it("ignore les autres équipes et les statuts non actifs", () => {
    const result = getTeamLoanHighlights(
      [
        loan({ id: "other-team", ownerId: OTHER_TEAM }),
        loan({ id: "completed", status: "completed" }),
        loan({ id: "refused", status: "refused" }),
        loan({ id: "canceled", status: "canceled" }),
        loan({ id: "archived", status: "archived" }),
        loan({ id: "returned", status: "returned" }),
        loan({ id: "accepted" }),
      ],
      TEAM,
      { today: TODAY },
    );

    expect(result.active.map((item) => item.loan.id)).toEqual(["accepted"]);
    expect(result.overdue).toEqual([]);
    expect(result.activeCount).toBe(1);
    expect(result.overdueCount).toBe(0);
  });

  it("place les prêts en cours avant les prêts à venir et trie chaque fenêtre", () => {
    const result = getTeamLoanHighlights(
      [
        loan({
          id: "upcoming-far",
          startDate: "2026-11-20",
          endDate: "2026-11-21",
        }),
        loan({
          id: "current-late",
          startDate: "2026-11-09",
          endDate: "2026-11-15",
        }),
        loan({
          id: "current-soon",
          startDate: "2026-11-10",
          endDate: "2026-11-12",
        }),
        loan({
          id: "upcoming-near",
          startDate: "2026-11-13",
          endDate: "2026-11-14",
        }),
      ],
      TEAM,
      { today: TODAY, activeLimit: 10 },
    );

    expect(result.active.map((item) => item.loan.id)).toEqual([
      "current-soon",
      "current-late",
      "upcoming-near",
      "upcoming-far",
    ]);
    expect(result.active.map((item) => item.state)).toEqual([
      "current",
      "current",
      "upcoming",
      "upcoming",
    ]);
  });

  it("garde un prêt qui se termine aujourd'hui en cours, pas en retard", () => {
    const result = getTeamLoanHighlights(
      [loan({ id: "ends-today", startDate: "2026-11-10", endDate: TODAY })],
      TEAM,
      { today: TODAY },
    );

    expect(result.overdue).toEqual([]);
    expect(result.active[0]?.state).toBe("current");
  });

  it("met en retard un prêt accepté échu, mais pas une demande jamais confirmée", () => {
    const result = getTeamLoanHighlights(
      [
        loan({
          id: "overdue",
          startDate: "2026-11-01",
          endDate: "2026-11-05",
        }),
        loan({
          id: "asked-overdue",
          status: "asked",
          startDate: "2026-11-01",
          endDate: "2026-11-05",
        }),
      ],
      TEAM,
      { today: TODAY },
    );

    expect(result.overdue.map((item) => item.loan.id)).toEqual(["overdue"]);
    expect(result.overdue[0]?.state).toBe("overdue");
    expect(result.active).toEqual([]);
  });

  it("plafonne les listes et expose les totaux avant coupe", () => {
    const result = getTeamLoanHighlights(
      [
        loan({ id: "a1", startDate: "2026-11-12", endDate: "2026-11-13" }),
        loan({ id: "a2", startDate: "2026-11-13", endDate: "2026-11-14" }),
        loan({ id: "a3", startDate: "2026-11-14", endDate: "2026-11-15" }),
        loan({ id: "a4", startDate: "2026-11-15", endDate: "2026-11-16" }),
        loan({ id: "o1", startDate: "2026-10-01", endDate: "2026-10-02" }),
        loan({ id: "o2", startDate: "2026-10-02", endDate: "2026-10-03" }),
        loan({ id: "o3", startDate: "2026-10-03", endDate: "2026-10-04" }),
      ],
      TEAM,
      { today: TODAY, activeLimit: 3, overdueLimit: 2 },
    );

    expect(result.active.map((item) => item.loan.id)).toEqual([
      "a1",
      "a2",
      "a3",
    ]);
    expect(result.overdue.map((item) => item.loan.id)).toEqual(["o1", "o2"]);
    expect(result.activeCount).toBe(4);
    expect(result.overdueCount).toBe(3);
  });

  it("ignore les prêts sans date complète", () => {
    const result = getTeamLoanHighlights(
      [
        loan({ id: "no-start", startDate: null }),
        loan({ id: "no-end", endDate: null }),
      ],
      TEAM,
      { today: TODAY },
    );

    expect(result.activeCount).toBe(0);
    expect(result.overdueCount).toBe(0);
  });
});

describe("getUserLoanHighlights", () => {
  it("priorise retard, en cours puis à venir à travers les équipes", () => {
    const result = getUserLoanHighlights(
      [
        loan({
          id: "upcoming-b",
          ownerId: OTHER_TEAM,
          startDate: "2026-11-20",
          endDate: "2026-11-21",
        }),
        loan({
          id: "current-a",
          startDate: "2026-11-10",
          endDate: "2026-11-12",
        }),
        loan({
          id: "overdue-b",
          ownerId: OTHER_TEAM,
          startDate: "2026-11-01",
          endDate: "2026-11-05",
        }),
      ],
      [TEAM, OTHER_TEAM],
      { today: TODAY },
    );

    expect(result.highlights.map((item) => item.loan.id)).toEqual([
      "overdue-b",
      "current-a",
      "upcoming-b",
    ]);
    expect(result.highlights.map((item) => item.state)).toEqual([
      "overdue",
      "current",
      "upcoming",
    ]);
    expect(result.totalCount).toBe(3);
  });

  it("ignore les équipes hors périmètre et les prêts clos ou échus non confirmés", () => {
    const result = getUserLoanHighlights(
      [
        loan({ id: "other-team", ownerId: "teamC" }),
        loan({ id: "completed", status: "completed" }),
        loan({
          id: "asked-overdue",
          status: "asked",
          startDate: "2026-11-01",
          endDate: "2026-11-05",
        }),
        loan({
          id: "asked-upcoming",
          status: "asked",
          startDate: "2026-11-15",
          endDate: "2026-11-16",
        }),
      ],
      [TEAM, OTHER_TEAM],
      { today: TODAY },
    );

    expect(result.highlights.map((item) => item.loan.id)).toEqual([
      "asked-upcoming",
    ]);
    expect(result.highlights[0]?.state).toBe("upcoming");
    expect(result.totalCount).toBe(1);
  });

  it("plafonne la liste commune et expose le total avant coupe", () => {
    const result = getUserLoanHighlights(
      [
        loan({ id: "a1", startDate: "2026-11-12", endDate: "2026-11-13" }),
        loan({
          id: "b1",
          ownerId: OTHER_TEAM,
          startDate: "2026-11-13",
          endDate: "2026-11-14",
        }),
        loan({ id: "a2", startDate: "2026-11-14", endDate: "2026-11-15" }),
        loan({
          id: "o1",
          ownerId: OTHER_TEAM,
          startDate: "2026-10-01",
          endDate: "2026-10-02",
        }),
      ],
      [TEAM, OTHER_TEAM],
      { today: TODAY, limit: 2 },
    );

    expect(result.highlights.map((item) => item.loan.id)).toEqual(["o1", "a1"]);
    expect(result.totalCount).toBe(4);
  });
});

describe("demandes d'emprunt déposées par un emprunteur d'équipe", () => {
  const borrowerRequest = loan({
    id: "borrower-asked",
    status: "asked",
    borrowerUser: "outsider-borrower",
    createdBy: "outsider-borrower",
    responsibleId: "outsider-borrower",
    responsibleName: "Camille Emprunteuse",
    startDate: "2026-11-12",
    endDate: "2026-11-14",
  });

  it("apparaît dans les highlights d'équipe sans distinction de rôle", () => {
    const result = getTeamLoanHighlights([borrowerRequest], TEAM, {
      today: TODAY,
    });
    expect(result.active.map((item) => item.loan.id)).toEqual([
      "borrower-asked",
    ]);
    expect(result.active[0]?.state).toBe("upcoming");
    expect(result.activeCount).toBe(1);
    expect(result.overdue).toEqual([]);
  });

  it("apparaît dans les highlights utilisateur des équipes du responsable", () => {
    const result = getUserLoanHighlights([borrowerRequest], [TEAM], {
      today: TODAY,
    });
    expect(result.highlights.map((item) => item.loan.id)).toEqual([
      "borrower-asked",
    ]);
    expect(result.highlights[0]?.loan.status).toBe("asked");
    expect(result.totalCount).toBe(1);
  });
});

describe("summarizeLoanItems", () => {
  it("affiche les deux premiers items puis le reste", () => {
    expect(
      summarizeLoanItems([
        { materielId: "m1", materielName: "Assiettes", quantity: 4 },
        { materielId: "m2", materielName: "Tables", quantity: 2 },
        { materielId: "m3", materielName: "Verres", quantity: 12 },
      ]),
    ).toBe("4 × Assiettes · 2 × Tables · +1");
  });

  it("nomme un item unique sans quantité", () => {
    expect(
      summarizeLoanItems([
        { materielId: "m1", materielName: "Table", quantity: 1 },
      ]),
    ).toBe("Table");
  });

  it("replie sur un libellé explicite quand le JSON ne porte aucun item", () => {
    expect(summarizeLoanItems([])).toBe("Matériel non renseigné");
  });
});
