import { describe, it, expect } from "vitest";
import {
  countLoansByPhase,
  DEFAULT_LOAN_FILTERS,
  filterLoans,
  hasLoanIssues,
  resetLoanFilters,
  sortLoansByUrgency,
  toggleLoanPhase,
  type LoanFilters,
} from "../loan-list.utils";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";

const NOW = new Date("2026-11-12T12:00:00");
const USER_ID = "user-1";

function makeLoan(
  overrides: Partial<EnrichedMaterielLoan> = {},
): EnrichedMaterielLoan {
  return {
    id: "loan-a",
    created: "2026-11-01 10:00:00.000Z",
    updated: "2026-11-01 10:00:00.000Z",
    borrowerUser: null,
    eventId: null,
    eventName: null,
    startDate: "2026-11-10",
    endDate: "2026-11-15",
    expectedReturnDate: null,
    status: "accepted",
    createdBy: null,
    responsibleId: USER_ID,
    responsibleName: "Alice",
    ownerId: "team-1",
    ownerName: "Team",
    materiels: [],
    materielItems: [{ materielId: "m1", materielName: "Verres", quantity: 2 }],
    notes: null,
    completedAt: null,
    returnedAt: null,
    returnNotes: null,
    ...overrides,
  };
}

describe("filtres de la liste des réservations", () => {
  it("le défaut ne contraint aucune phase", () => {
    expect(DEFAULT_LOAN_FILTERS.phases).toEqual([]);
  });

  it("le toggle conserve l'ordre canonique des phases", () => {
    const withReturned = toggleLoanPhase(resetLoanFilters(), "returned");
    expect(withReturned.phases).toEqual(["returned"]);

    const together = toggleLoanPhase(withReturned, "late");
    expect(together.phases).toEqual(["late", "returned"]);

    expect(toggleLoanPhase(together, "late").phases).toEqual(["returned"]);
  });

  it("une sélection de phases vide laisse passer toutes les phases", () => {
    const loans = [
      makeLoan({ id: "late", endDate: "2026-11-05" }),
      makeLoan({ id: "current", startDate: "2026-11-10" }),
      makeLoan({
        id: "returned",
        status: "completed",
        returnedAt: "2026-11-10T09:00:00.000Z",
      }),
      makeLoan({ id: "canceled", status: "canceled" }),
    ];
    expect(
      filterLoans(loans, resetLoanFilters(), USER_ID, NOW).map((l) => l.id),
    ).toEqual(["late", "current", "returned", "canceled"]);
  });

  it("filtre par phase et par responsable", () => {
    const loans = [
      makeLoan({ id: "late", endDate: "2026-11-05" }),
      makeLoan({
        id: "future",
        startDate: "2026-12-01",
        endDate: "2026-12-02",
      }),
      makeLoan({
        id: "mine-future",
        startDate: "2026-11-20",
        endDate: "2026-11-21",
      }),
      makeLoan({
        id: "other",
        startDate: "2026-11-20",
        endDate: "2026-11-21",
        responsibleId: "user-2",
      }),
    ];
    const filters: LoanFilters = {
      ...resetLoanFilters(),
      mineOnly: true,
    };
    const visible = filterLoans(loans, filters, USER_ID, NOW);
    expect(visible.map((l) => l.id)).toEqual(["late", "future", "mine-future"]);
  });

  it("filtre les retours avec pertes ou casses", () => {
    const loans = [
      makeLoan({
        id: "clean",
        status: "completed",
        returnedAt: "2026-11-10T09:00:00.000Z",
        materielItems: [
          { materielId: "m1", materielName: "Verres", quantity: 2 },
        ],
      }),
      makeLoan({
        id: "broken",
        status: "completed",
        returnedAt: "2026-11-10T09:00:00.000Z",
        materielItems: [
          {
            materielId: "m1",
            materielName: "Verres",
            quantity: 2,
            brokenQuantity: 1,
          },
        ],
      }),
    ];
    const filters: LoanFilters = {
      ...resetLoanFilters(),
      phases: ["returned"],
      withIssuesOnly: true,
    };
    expect(hasLoanIssues(loans[0])).toBe(false);
    expect(hasLoanIssues(loans[1])).toBe(true);
    expect(filterLoans(loans, filters, USER_ID, NOW).map((l) => l.id)).toEqual([
      "broken",
    ]);
  });

  it("compte les phases sur le périmètre responsable/pertes, pas sur la sélection", () => {
    const loans = [
      makeLoan({ id: "late", endDate: "2026-11-05" }),
      makeLoan({
        id: "future",
        startDate: "2026-12-01",
        endDate: "2026-12-02",
      }),
      makeLoan({
        id: "returned",
        status: "completed",
        returnedAt: "2026-11-10T09:00:00.000Z",
      }),
    ];
    const counts = countLoansByPhase(loans, NOW);
    expect(counts).toEqual({
      asked: 0,
      upcoming: 1,
      in_progress: 0,
      late: 1,
      returned: 1,
      canceled: 0,
    });
  });
});

describe("tri par urgence", () => {
  it("retard, demandes, en cours, à venir, retournées, annulées", () => {
    const loans = [
      makeLoan({
        id: "canceled",
        status: "canceled",
        updated: "2026-11-05 10:00:00.000Z",
      }),
      makeLoan({
        id: "returned",
        status: "completed",
        returnedAt: "2026-11-11T09:00:00.000Z",
      }),
      makeLoan({
        id: "future",
        startDate: "2026-12-01",
        endDate: "2026-12-02",
      }),
      makeLoan({
        id: "asked",
        status: "asked",
        startDate: "2026-11-20",
        endDate: "2026-11-21",
      }),
      makeLoan({ id: "current", startDate: "2026-11-10" }),
      makeLoan({
        id: "late",
        startDate: "2026-10-01",
        endDate: "2026-11-05",
      }),
    ];

    expect(sortLoansByUrgency(loans, NOW).map((loan) => loan.id)).toEqual([
      "late",
      "asked",
      "current",
      "future",
      "returned",
      "canceled",
    ]);
  });

  it("dans un même statut, la date de début la plus ancienne passe devant", () => {
    const loans = [
      makeLoan({
        id: "late-recent",
        startDate: "2026-10-20",
        endDate: "2026-11-10",
      }),
      makeLoan({
        id: "late-old",
        startDate: "2026-10-01",
        endDate: "2026-11-01",
      }),
      makeLoan({
        id: "current-early",
        startDate: "2026-11-01",
        endDate: "2026-11-20",
      }),
      makeLoan({
        id: "current-late",
        startDate: "2026-11-05",
        endDate: "2026-11-13",
      }),
    ];
    expect(sortLoansByUrgency(loans, NOW).map((loan) => loan.id)).toEqual([
      "late-old",
      "late-recent",
      "current-early",
      "current-late",
    ]);
  });

  it("les archives les plus récentes passent devant", () => {
    const loans = [
      makeLoan({
        id: "old-return",
        status: "completed",
        startDate: "2026-10-01",
        returnedAt: "2026-11-01T09:00:00.000Z",
      }),
      makeLoan({
        id: "new-return",
        status: "completed",
        startDate: "2026-11-09",
        returnedAt: "2026-11-11T09:00:00.000Z",
      }),
      makeLoan({
        id: "old-cancel",
        status: "canceled",
        startDate: "2026-10-15",
        updated: "2026-11-01 10:00:00.000Z",
      }),
      makeLoan({
        id: "new-cancel",
        status: "canceled",
        startDate: "2026-11-08",
        updated: "2026-11-10 10:00:00.000Z",
      }),
    ];
    expect(sortLoansByUrgency(loans, NOW).map((loan) => loan.id)).toEqual([
      "new-return",
      "old-return",
      "new-cancel",
      "old-cancel",
    ]);
  });
});
