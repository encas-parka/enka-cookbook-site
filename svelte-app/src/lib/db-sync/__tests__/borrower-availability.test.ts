/**
 * Disponibilité sur période du catalogue emprunteur
 * (`pocketbase/pb_hooks/lib/borrower-availability.js`) — logique pure
 * partagée avec le JSVM (`pocketbase/pb_hooks/borrower-space.pb.js`).
 *
 * Le test importe le module réel chargé par `require()` dans le handler et
 * vérifie la parité avec les utilitaires clients (`loan-lifecycle.ts`,
 * `materiel.utils.ts`, formule de `MaterielStore.getAvailableMaterielsForPeriod`)
 * sur les mêmes fixtures.
 */

import { describe, it, expect } from "vitest";

import * as availabilityModule from "../../../../../pocketbase/pb_hooks/lib/borrower-availability.js";
import {
  getLoanBlockingWindow,
  getLoanEffectiveEndDay,
  loanBlocksPeriod,
  type LoanLifecycleInput,
} from "$lib/utils/loan-lifecycle";
import { calculateLoanedQuantityForPeriod } from "$lib/utils/materiel.utils";
import type { MaterielLoan } from "$lib/types/pb";

interface BlockingWindow {
  kind: "none" | "until" | "unbounded";
  lastDay?: string;
}

interface AvailabilityModule {
  getLoanEffectiveEndDay: (loan: Record<string, unknown>) => string | null;
  getLoanBlockingWindow: (
    loan: Record<string, unknown>,
    today: string,
  ) => BlockingWindow;
  loanBlocksPeriod: (
    loan: Record<string, unknown>,
    periodStart: string,
    periodEnd: string,
    today: string,
  ) => boolean;
  calculateLoanedQuantityForPeriod: (
    materielId: string,
    loans: Array<Record<string, unknown>>,
    periodStart: string,
    periodEnd: string,
    today: string,
    excludeLoanId?: string,
  ) => number;
  computeCatalogueAvailability: (
    materiels: Array<Record<string, unknown>>,
    loans: Array<Record<string, unknown>>,
    periodStart: string,
    periodEnd: string,
    today: string,
    excludeLoanId?: string,
  ) => Array<{ id: string; name: string; available: number }>;
}

const availability = availabilityModule as unknown as AvailabilityModule;

const TODAY = "2026-12-25";
/** Midi local : `todayInputDate(NOW)` vaut `TODAY` dans le fuseau du test. */
const NOW = new Date(2026, 11, 25, 12, 0, 0);

function makeLoan(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "loan",
    status: "accepted",
    startDate: "2026-12-20 00:00:00.000Z",
    endDate: "2026-12-22 00:00:00.000Z",
    expectedReturnDate: "",
    returnedAt: "",
    materiels: [],
    ...overrides,
  };
}

function clientLoan(raw: Record<string, unknown>): LoanLifecycleInput {
  return raw as unknown as LoanLifecycleInput;
}

function clientLoaned(
  materielId: string,
  loans: Array<Record<string, unknown>>,
  periodStart: string,
  periodEnd: string,
  excludeLoanId?: string,
): number {
  return calculateLoanedQuantityForPeriod(
    materielId,
    loans as unknown as MaterielLoan[],
    periodStart,
    periodEnd,
    excludeLoanId,
    NOW,
  );
}

describe("borrower-availability — fenêtre bloquante (miroir client)", () => {
  it("canceled et refused ne bloquent rien", () => {
    for (const status of ["canceled", "refused"]) {
      const loan = makeLoan({ status });
      expect(availability.getLoanBlockingWindow(loan, TODAY)).toEqual({
        kind: "none",
      });
      expect(getLoanBlockingWindow(clientLoan(loan), NOW)).toEqual({
        kind: "none",
      });
    }
  });

  it("un prêt sans startDate ne bloque rien", () => {
    const loan = makeLoan({ startDate: "" });
    expect(availability.getLoanBlockingWindow(loan, TODAY)).toEqual({
      kind: "none",
    });
    expect(getLoanBlockingWindow(clientLoan(loan), NOW)).toEqual({
      kind: "none",
    });
  });

  it("returnedAt libère le jour du retour : dernier jour bloqué la veille", () => {
    const returnedToday = makeLoan({
      returnedAt: "2026-12-25T12:00:00.000Z",
    });
    expect(availability.getLoanBlockingWindow(returnedToday, TODAY)).toEqual({
      kind: "until",
      lastDay: "2026-12-24",
    });
    expect(getLoanBlockingWindow(clientLoan(returnedToday), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-12-24",
    });

    // Retour le jour même du début : la veille précède le début → aucun blocage.
    const sameDay = makeLoan({
      startDate: "2026-12-25",
      returnedAt: "2026-12-25T12:00:00.000Z",
    });
    expect(availability.getLoanBlockingWindow(sameDay, TODAY)).toEqual({
      kind: "none",
    });
    expect(getLoanBlockingWindow(clientLoan(sameDay), NOW)).toEqual({
      kind: "none",
    });
  });

  it("completed/returned/archived sans returnedAt ne bloquent rien", () => {
    for (const status of ["completed", "returned", "archived"]) {
      const loan = makeLoan({ status });
      expect(availability.getLoanBlockingWindow(loan, TODAY)).toEqual({
        kind: "none",
      });
      expect(getLoanBlockingWindow(clientLoan(loan), NOW)).toEqual({
        kind: "none",
      });
    }
  });

  it("asked bloque jusqu'à sa fin effective, ou rien sans fin", () => {
    const withEnd = makeLoan({
      status: "asked",
      endDate: "2026-12-22 00:00:00.000Z",
    });
    expect(availability.getLoanBlockingWindow(withEnd, TODAY)).toEqual({
      kind: "until",
      lastDay: "2026-12-22",
    });
    expect(getLoanBlockingWindow(clientLoan(withEnd), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-12-22",
    });

    const noEnd = makeLoan({
      status: "asked",
      endDate: "",
      expectedReturnDate: "",
    });
    expect(availability.getLoanBlockingWindow(noEnd, TODAY)).toEqual({
      kind: "none",
    });
    expect(getLoanBlockingWindow(clientLoan(noEnd), NOW)).toEqual({
      kind: "none",
    });

    // Un prêt asked échu n'est pas « unbounded » : il bloque jusqu'à sa fin.
    const pastEnd = makeLoan({
      status: "asked",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });
    expect(availability.getLoanBlockingWindow(pastEnd, TODAY)).toEqual({
      kind: "until",
      lastDay: "2026-12-12",
    });
    expect(getLoanBlockingWindow(clientLoan(pastEnd), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-12-12",
    });
  });

  it("la fin effective est la plus tardive de endDate et expectedReturnDate", () => {
    const extended = makeLoan({
      endDate: "2026-12-22 00:00:00.000Z",
      expectedReturnDate: "2026-12-28 00:00:00.000Z",
    });
    expect(availability.getLoanEffectiveEndDay(extended)).toBe("2026-12-28");
    expect(getLoanEffectiveEndDay(clientLoan(extended))).toBe("2026-12-28");
    expect(availability.getLoanBlockingWindow(extended, TODAY)).toEqual({
      kind: "until",
      lastDay: "2026-12-28",
    });
    expect(getLoanBlockingWindow(clientLoan(extended), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-12-28",
    });

    // Une date annoncée antérieure ne raccourcit jamais la promesse.
    const announcedEarlier = makeLoan({
      endDate: "2026-12-27",
      expectedReturnDate: "2026-12-23",
    });
    expect(availability.getLoanEffectiveEndDay(announcedEarlier)).toBe(
      "2026-12-27",
    );
    expect(getLoanEffectiveEndDay(clientLoan(announcedEarlier))).toBe(
      "2026-12-27",
    );
  });

  it("accepted échu non rendu ou sans fin bloque toute période après son début", () => {
    const overdue = makeLoan({
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });
    expect(availability.getLoanBlockingWindow(overdue, TODAY)).toEqual({
      kind: "unbounded",
    });
    expect(getLoanBlockingWindow(clientLoan(overdue), NOW)).toEqual({
      kind: "unbounded",
    });

    const noEnd = makeLoan({
      endDate: "",
      expectedReturnDate: "",
    });
    expect(availability.getLoanBlockingWindow(noEnd, TODAY)).toEqual({
      kind: "unbounded",
    });
    expect(getLoanBlockingWindow(clientLoan(noEnd), NOW)).toEqual({
      kind: "unbounded",
    });

    // Une date annoncée future sort le prêt de l'état « échu ».
    const announcedFuture = makeLoan({
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      expectedReturnDate: "2026-12-27",
    });
    expect(availability.getLoanBlockingWindow(announcedFuture, TODAY)).toEqual({
      kind: "until",
      lastDay: "2026-12-27",
    });
    expect(getLoanBlockingWindow(clientLoan(announcedFuture), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-12-27",
    });
  });

  it("un statut inconnu ne bloque rien", () => {
    const loan = makeLoan({ status: "weird" });
    expect(availability.getLoanBlockingWindow(loan, TODAY)).toEqual({
      kind: "none",
    });
    expect(getLoanBlockingWindow(clientLoan(loan), NOW)).toEqual({
      kind: "none",
    });
  });
});

describe("borrower-availability — chevauchement de période (miroir client)", () => {
  it("chevauche jusqu'au dernier jour bloqué inclus et ignore les périodes antérieures", () => {
    const loan = makeLoan({
      status: "asked",
      startDate: "2026-12-20",
      endDate: "2026-12-22",
    });
    expect(
      availability.loanBlocksPeriod(loan, "2026-12-22", "2026-12-24", TODAY),
    ).toBe(true);
    expect(
      availability.loanBlocksPeriod(loan, "2026-12-23", "2026-12-25", TODAY),
    ).toBe(false);
    expect(
      availability.loanBlocksPeriod(loan, "2026-12-01", "2026-12-19", TODAY),
    ).toBe(false);
    for (const [start, end] of [
      ["2026-12-22", "2026-12-24"],
      ["2026-12-23", "2026-12-25"],
      ["2026-12-01", "2026-12-19"],
    ]) {
      expect(loanBlocksPeriod(clientLoan(loan), start, end, NOW)).toBe(
        availability.loanBlocksPeriod(loan, start, end, TODAY),
      );
    }
  });

  it("un prêt unbounded bloque toute période après son début, même lointaine", () => {
    const loan = makeLoan({
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });
    expect(
      availability.loanBlocksPeriod(loan, "2027-06-01", "2027-06-03", TODAY),
    ).toBe(true);
    expect(
      availability.loanBlocksPeriod(loan, "2026-12-01", "2026-12-09", TODAY),
    ).toBe(false);
    expect(
      loanBlocksPeriod(clientLoan(loan), "2027-06-01", "2027-06-03", NOW),
    ).toBe(true);
    expect(
      loanBlocksPeriod(clientLoan(loan), "2026-12-01", "2026-12-09", NOW),
    ).toBe(false);
  });
});

describe("borrower-availability — quantités et catalogue", () => {
  it("somme les quantités chevauchantes du matériel, avec exclusion possible", () => {
    const loans = [
      makeLoan({
        id: "l1",
        status: "asked",
        startDate: "2026-12-20",
        endDate: "2026-12-23",
        materiels: JSON.stringify([
          { materielId: "m1", materielName: "Ballon", quantity: 2 },
          { materielId: "m2", materielName: "Tente", quantity: 1 },
        ]),
      }),
      makeLoan({
        id: "l2",
        startDate: "2026-12-21",
        endDate: "2026-12-26",
        materiels: [{ materielId: "m1", materielName: "Ballon", quantity: 3 }],
      }),
      makeLoan({
        id: "l3",
        status: "canceled",
        startDate: "2026-12-21",
        endDate: "2026-12-26",
        materiels: [{ materielId: "m1", materielName: "Ballon", quantity: 4 }],
      }),
    ];
    expect(
      availability.calculateLoanedQuantityForPeriod(
        "m1",
        loans,
        "2026-12-22",
        "2026-12-24",
        TODAY,
      ),
    ).toBe(5);
    expect(
      availability.calculateLoanedQuantityForPeriod(
        "m1",
        loans,
        "2026-12-22",
        "2026-12-24",
        TODAY,
        "l2",
      ),
    ).toBe(2);
    expect(
      availability.calculateLoanedQuantityForPeriod(
        "m1",
        loans,
        "2026-12-22",
        "2026-12-24",
        TODAY,
      ),
    ).toBe(clientLoaned("m1", loans, "2026-12-22", "2026-12-24"));
  });

  it("catalogue : max(0, quantity − chevauchements − repairQuantity), filtres > 0, clés minimales", () => {
    const materiels = [
      {
        id: "m1",
        name: "Ballon",
        quantity: 10,
        repairQuantity: 0,
        type: "other",
      },
      {
        id: "m2",
        name: "Tente",
        quantity: 4,
        repairQuantity: 1,
        type: "other",
      },
      {
        id: "m3",
        name: "Casse",
        quantity: 1,
        repairQuantity: 1,
        type: "other",
      },
      {
        id: "m4",
        name: "Gonfle",
        quantity: 2,
        repairQuantity: 0,
        type: "other",
      },
    ];
    const loans = [
      makeLoan({
        status: "asked",
        startDate: "2026-12-20",
        endDate: "2026-12-23",
        materiels: [{ materielId: "m1", quantity: 2 }],
      }),
      makeLoan({
        startDate: "2026-12-21",
        endDate: "2026-12-22",
        expectedReturnDate: "2026-12-28",
        materiels: [{ materielId: "m2", quantity: 2 }],
      }),
      makeLoan({
        startDate: "2026-12-21",
        endDate: "2026-12-22",
        materiels: [{ materielId: "m4", quantity: 5 }],
      }),
    ];

    const catalogue = availability.computeCatalogueAvailability(
      materiels,
      loans,
      "2026-12-22",
      "2026-12-24",
      TODAY,
    );
    expect(catalogue).toEqual([
      { id: "m1", name: "Ballon", available: 8 },
      { id: "m2", name: "Tente", available: 1 },
    ]);
    for (const item of catalogue) {
      expect(Object.keys(item).sort()).toEqual(["available", "id", "name"]);
      expect(item).not.toHaveProperty("quantity");
      expect(item).not.toHaveProperty("repairQuantity");
      expect(item).not.toHaveProperty("type");
    }
  });

  it("excludeLoanId libère la réservation du prêt exclu (édition), sans exclusion inchangé", () => {
    const materiels = [
      { id: "m1", name: "Ballon", quantity: 10, repairQuantity: 0 },
    ];
    const loans = [
      makeLoan({
        id: "own",
        status: "asked",
        startDate: "2026-12-20",
        endDate: "2026-12-24",
        materiels: [{ materielId: "m1", quantity: 4 }],
      }),
      makeLoan({
        id: "other",
        startDate: "2026-12-21",
        endDate: "2026-12-23",
        materiels: [{ materielId: "m1", quantity: 2 }],
      }),
    ];
    const withoutExclusion = availability.computeCatalogueAvailability(
      materiels,
      loans,
      "2026-12-22",
      "2026-12-24",
      TODAY,
    );
    expect(withoutExclusion).toEqual([
      { id: "m1", name: "Ballon", available: 4 },
    ]);
    expect(
      availability.computeCatalogueAvailability(
        materiels,
        loans,
        "2026-12-22",
        "2026-12-24",
        TODAY,
        "own",
      ),
    ).toEqual([{ id: "m1", name: "Ballon", available: 8 }]);
    // Un id inconnu n'exclut rien : résultat identique à l'absence d'exclusion.
    expect(
      availability.computeCatalogueAvailability(
        materiels,
        loans,
        "2026-12-22",
        "2026-12-24",
        TODAY,
        "unknown",
      ),
    ).toEqual(withoutExclusion);
  });

  it("parité client/serveur sur fixtures (fenêtres, chevauchements, quantités, disponibilité)", () => {
    const materiels = [
      { id: "m1", name: "Ballon", quantity: 10, repairQuantity: 0 },
      { id: "m2", name: "Tente", quantity: 4, repairQuantity: 1 },
      { id: "m3", name: "Toboggan", quantity: 1, repairQuantity: 1 },
      { id: "m4", name: "Glacière", quantity: 5, repairQuantity: 2 },
    ];
    const loans = [
      makeLoan({
        id: "asked-end",
        status: "asked",
        startDate: "2026-12-21",
        endDate: "2026-12-23",
        materiels: [
          { materielId: "m1", quantity: 2 },
          { materielId: "m4", quantity: 1 },
        ],
      }),
      makeLoan({
        id: "asked-no-end",
        status: "asked",
        startDate: "2026-12-21",
        endDate: "",
        expectedReturnDate: "",
        materiels: [{ materielId: "m2", quantity: 3 }],
      }),
      makeLoan({
        id: "accepted-announced",
        status: "accepted",
        startDate: "2026-12-22",
        endDate: "2026-12-23",
        expectedReturnDate: "2026-12-27",
        materiels: [{ materielId: "m2", quantity: 1 }],
      }),
      makeLoan({
        id: "accepted-overdue",
        status: "accepted",
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        materiels: [{ materielId: "m4", quantity: 1 }],
      }),
      makeLoan({
        id: "returned-today",
        status: "completed",
        startDate: "2026-12-18",
        endDate: "2026-12-30",
        returnedAt: "2026-12-25T12:00:00.000Z",
        materiels: JSON.stringify([{ materielId: "m1", quantity: 4 }]),
      }),
      makeLoan({
        id: "canceled",
        status: "canceled",
        startDate: "2026-12-21",
        endDate: "2026-12-23",
        materiels: [{ materielId: "m1", quantity: 3 }],
      }),
      makeLoan({
        id: "refused",
        status: "refused",
        startDate: "2026-12-21",
        endDate: "2026-12-23",
        materiels: [{ materielId: "m3", quantity: 1 }],
      }),
    ];
    const periods: Array<[string, string]> = [
      ["2026-12-21", "2026-12-23"],
      ["2026-12-24", "2026-12-26"],
      ["2026-12-27", "2026-12-28"],
      ["2026-12-01", "2026-12-09"],
      ["2027-01-15", "2027-01-17"],
      ["2026-12-25", "2026-12-25"],
    ];

    for (const raw of loans) {
      expect(availability.getLoanBlockingWindow(raw, TODAY)).toEqual(
        getLoanBlockingWindow(clientLoan(raw), NOW),
      );
      expect(availability.getLoanEffectiveEndDay(raw)).toBe(
        getLoanEffectiveEndDay(clientLoan(raw)),
      );
    }

    for (const [periodStart, periodEnd] of periods) {
      for (const raw of loans) {
        expect(
          availability.loanBlocksPeriod(raw, periodStart, periodEnd, TODAY),
        ).toBe(loanBlocksPeriod(clientLoan(raw), periodStart, periodEnd, NOW));
      }

      const serverCatalogue = availability.computeCatalogueAvailability(
        materiels,
        loans,
        periodStart,
        periodEnd,
        TODAY,
      );
      const serverById = new Map(
        serverCatalogue.map((item) => [item.id, item.available]),
      );

      for (const materiel of materiels) {
        const check = (label: string) => {
          expect(
            availability.calculateLoanedQuantityForPeriod(
              materiel.id,
              loans,
              periodStart,
              periodEnd,
              TODAY,
            ),
            `${label} ${materiel.id} ${periodStart}..${periodEnd}`,
          ).toBe(clientLoaned(materiel.id, loans, periodStart, periodEnd));
        };
        check("quantité empruntée");
        const expected =
          (materiel.quantity ?? 0) -
          clientLoaned(materiel.id, loans, periodStart, periodEnd) -
          (materiel.repairQuantity ?? 0);
        if (expected > 0) {
          expect(
            serverById.get(materiel.id),
            `catalogue ${materiel.id} ${periodStart}..${periodEnd}`,
          ).toBe(expected);
        } else {
          expect(
            serverById.has(materiel.id),
            `absent ${materiel.id} ${periodStart}..${periodEnd}`,
          ).toBe(false);
        }
      }

      // Parité étendue avec exclusion du prêt édité (excludeLoanId).
      for (const excluded of loans) {
        const excludedServer = availability.computeCatalogueAvailability(
          materiels,
          loans,
          periodStart,
          periodEnd,
          TODAY,
          String(excluded.id),
        );
        const excludedById = new Map(
          excludedServer.map((item) => [item.id, item.available]),
        );
        for (const materiel of materiels) {
          const loaned = clientLoaned(
            materiel.id,
            loans,
            periodStart,
            periodEnd,
            String(excluded.id),
          );
          const expected =
            (materiel.quantity ?? 0) - loaned - (materiel.repairQuantity ?? 0);
          const serverAvailable = excludedById.get(materiel.id);
          expect(
            serverAvailable ?? 0,
            `catalogue exclu ${excluded.id} ${materiel.id} ${periodStart}..${periodEnd}`,
          ).toBe(expected > 0 ? expected : 0);
          if (expected > 0) {
            expect(serverAvailable).toBe(expected);
          } else {
            expect(serverAvailable).toBeUndefined();
          }
        }
      }
    }
  });
});
