/**
 * Politique d'édition/annulation emprunteur côté SPA — parité avec la
 * décision serveur réelle (`pocketbase/pb_hooks/lib/borrower-loan-edit.js`)
 * et restrictions d'affichage par statut d'accès.
 */

import { describe, it, expect } from "vitest";
import {
  canCancelBorrowerLoan,
  canReturnBorrowerLoan,
  getBorrowerLoanEditPolicy,
  getBorrowerLoanPolicy,
} from "../borrower-loan-policy";
import { todayInputDate } from "../date-helpers";
import * as editModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-edit.js";
import * as calendarModule from "../../../../../pocketbase/pb_hooks/lib/borrower-calendar.js";

interface ServerEdit {
  getBorrowerLoanEditPolicy: (
    loan: Record<string, unknown>,
    today: string,
    parseValidDay: (value: unknown) => string,
  ) => {
    canEditStartDate: boolean;
    canEditEndDate: boolean;
    canEditItems: boolean;
    canEditNotes: boolean;
    canEditEvent: boolean;
    canCancel: boolean;
    canEditAny: boolean;
  };
  canCancelLoan: (
    loan: Record<string, unknown>,
    today: string,
    borrowerStatus: string,
    parseValidDay: (value: unknown) => string,
  ) => boolean;
  canReturnLoan: (
    loan: Record<string, unknown>,
    borrowerStatus: string,
    allowBorrowerReturn: unknown,
  ) => boolean;
}

interface CalendarModule {
  parseValidDay: (value: unknown) => string;
}

const server = editModule as unknown as ServerEdit;
const calendar = calendarModule as unknown as CalendarModule;

const NOW = new Date("2026-11-12T12:00:00");
const TODAY = todayInputDate(NOW);

function loan(overrides: Record<string, unknown> = {}) {
  return {
    status: "asked",
    startDate: "2026-11-14",
    endDate: "2026-11-16",
    returnedAt: "",
    ...overrides,
  };
}

const LOANS: Array<{ name: string; value: Record<string, unknown> }> = [
  { name: "asked", value: loan({ status: "asked" }) },
  {
    name: "accepted avant début",
    value: loan({ status: "accepted", startDate: "2026-11-14" }),
  },
  {
    name: "accepted jour de début",
    value: loan({ status: "accepted", startDate: "2026-11-12" }),
  },
  {
    name: "accepted après début",
    value: loan({ status: "accepted", startDate: "2026-11-10" }),
  },
  {
    name: "accepted sans début avant fin",
    value: loan({ status: "accepted", startDate: "", endDate: "2026-11-20" }),
  },
  {
    name: "accepted sans début après fin",
    value: loan({ status: "accepted", startDate: "", endDate: "2026-11-05" }),
  },
  { name: "completed", value: loan({ status: "completed" }) },
  { name: "canceled", value: loan({ status: "canceled" }) },
  { name: "refused", value: loan({ status: "refused" }) },
  { name: "returned", value: loan({ status: "returned" }) },
  {
    name: "returnedAt sur accepted",
    value: loan({
      status: "accepted",
      returnedAt: "2026-11-11T09:00:00.000Z",
    }),
  },
  { name: "statut inconnu", value: loan({ status: "inconnu" }) },
];

describe("borrower-loan-policy — parité avec la lib serveur", () => {
  it.each(LOANS)("édition : $name", ({ value }) => {
    expect(getBorrowerLoanEditPolicy(value, NOW)).toEqual(
      server.getBorrowerLoanEditPolicy(value, TODAY, calendar.parseValidDay),
    );
  });

  it.each(LOANS)("annulation active : $name", ({ value }) => {
    expect(canCancelBorrowerLoan(value, "active", NOW)).toBe(
      server.canCancelLoan(value, TODAY, "active", calendar.parseValidDay),
    );
    expect(getBorrowerLoanEditPolicy(value, NOW).canCancel).toBe(
      server.canCancelLoan(value, TODAY, "active", calendar.parseValidDay),
    );
  });

  it.each(LOANS)("annulation révoquée : $name", ({ value }) => {
    expect(canCancelBorrowerLoan(value, "revoked", NOW)).toBe(
      server.canCancelLoan(value, TODAY, "revoked", calendar.parseValidDay),
    );
  });

  it("canEditEvent = reservationEditable : same windows as the member policy", () => {
    expect(
      getBorrowerLoanEditPolicy(loan({ status: "asked" }), NOW).canEditEvent,
    ).toBe(true);
    expect(
      getBorrowerLoanEditPolicy(
        loan({ status: "accepted", startDate: "2026-11-14" }),
        NOW,
      ).canEditEvent,
    ).toBe(true);
    expect(
      getBorrowerLoanEditPolicy(
        loan({ status: "accepted", startDate: "2026-11-12" }),
        NOW,
      ).canEditEvent,
    ).toBe(false);
    expect(
      getBorrowerLoanEditPolicy(
        loan({ status: "accepted", startDate: "2026-11-10" }),
        NOW,
      ).canEditEvent,
    ).toBe(false);
    expect(
      getBorrowerLoanEditPolicy(loan({ status: "completed" }), NOW)
        .canEditEvent,
    ).toBe(false);
    expect(
      getBorrowerLoanEditPolicy(
        loan({ status: "accepted", startDate: "", endDate: "2026-11-20" }),
        NOW,
      ).canEditEvent,
    ).toBe(true);
    expect(
      getBorrowerLoanEditPolicy(
        loan({ status: "accepted", startDate: "", endDate: "2026-11-05" }),
        NOW,
      ).canEditEvent,
    ).toBe(false);
  });
});

describe("borrower-loan-policy — politique UI par statut d'accès", () => {
  it("actif : édition et annulation selon la fenêtre", () => {
    const acceptedOnStart = loan({
      status: "accepted",
      startDate: "2026-11-12",
    });
    expect(getBorrowerLoanPolicy(acceptedOnStart, "active", NOW)).toEqual({
      canEditStartDate: false,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: false,
      canEditEvent: false,
      canCancel: true,
      canEditAny: true,
    });
  });

  it("révoqué : aucun champ éditable, annulation accepted seulement", () => {
    const acceptedBefore = loan({
      status: "accepted",
      startDate: "2026-11-14",
    });
    expect(getBorrowerLoanPolicy(acceptedBefore, "revoked", NOW)).toEqual({
      canEditStartDate: false,
      canEditEndDate: false,
      canEditItems: false,
      canEditNotes: false,
      canEditEvent: false,
      canCancel: true,
      canEditAny: false,
    });
    expect(
      getBorrowerLoanPolicy(loan({ status: "asked" }), "revoked", NOW)
        .canCancel,
    ).toBe(false);
    expect(
      getBorrowerLoanPolicy(
        loan({ status: "accepted", startDate: "2026-11-10" }),
        "revoked",
        NOW,
      ).canCancel,
    ).toBe(false);
  });
});

describe("borrower-loan-policy — déclaration de retour", () => {
  it.each(LOANS)("retour : $name (parité avec la lib serveur)", ({ value }) => {
    for (const allow of [true, false]) {
      expect(canReturnBorrowerLoan(value, allow)).toBe(
        server.canReturnLoan(value, "active", allow),
      );
      expect(canReturnBorrowerLoan(value, allow)).toBe(
        server.canReturnLoan(value, "revoked", allow),
      );
    }
  });

  it("réglage désactivé : jamais de retour", () => {
    expect(canReturnBorrowerLoan(loan({ status: "accepted" }), false)).toBe(
      false,
    );
    expect(canReturnBorrowerLoan(loan({ status: "accepted" }), true)).toBe(
      true,
    );
  });
});
