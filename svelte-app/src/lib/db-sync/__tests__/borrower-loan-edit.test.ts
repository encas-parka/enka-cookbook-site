/**
 * Édition et annulation emprunteur (`borrower-loan-update`,
 * `borrower-loan-cancel`) — décision pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/borrower-loan-edit.js`).
 *
 * Les tests importent le module réel chargé par `require()` dans le handler,
 * ainsi que la lib de traçabilité réelle pour la fusion du journal et le
 * tampon de clôture.
 */

import { describe, it, expect } from "vitest";

import * as editModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-edit.js";
import * as traceModule from "../../../../../pocketbase/pb_hooks/lib/materiel-loan-trace.js";
import * as calendarModule from "../../../../../pocketbase/pb_hooks/lib/borrower-calendar.js";
import * as validationModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-validation.js";
import * as participantModule from "../../../../../pocketbase/pb_hooks/lib/event-participant.js";
import {
  getLoanEditPolicy,
  type LoanLifecycleInput,
} from "$lib/utils/loan-lifecycle";

interface Policy {
  canEditStartDate: boolean;
  canEditEndDate: boolean;
  canEditItems: boolean;
  canEditNotes: boolean;
  canEditEvent: boolean;
  canCancel: boolean;
  canEditAny: boolean;
}

interface RefuseDecision {
  action: "refuse";
  code: "forbidden" | "bad_request";
  message: string;
}

interface UpdateDecision {
  action: "update";
  fields: Record<string, string>;
}

interface CancelDecision {
  action: "cancel";
  fields: Record<string, string>;
}

type UpdateResult = { action: "noop" } | UpdateDecision | RefuseDecision;

type CancelResult = { action: "noop" } | CancelDecision | RefuseDecision;

interface EditModule {
  FORBIDDEN_MESSAGE: string;
  FORBIDDEN_FIELDS: string[];
  MAX_ASKED_PER_BORROWER: number;
  NOTES_MAX_LENGTH: number;
  ENTRY_ID_MAX_LENGTH: number;
  MESSAGES: Record<string, string>;
  codePointLength: (value: unknown) => number;
  isTerminalStatus: (status: unknown) => boolean;
  isValidEntryId: (value: unknown) => boolean;
  readEntries: (raw: unknown) => Array<Record<string, unknown>>;
  getBorrowerLoanEditPolicy: (
    loan: Record<string, unknown>,
    today: string,
    parseValidDay: (value: unknown) => string,
  ) => Policy;
  canCancelLoan: (
    loan: Record<string, unknown>,
    today: string,
    borrowerStatus: string,
    parseValidDay: (value: unknown) => string,
  ) => boolean;
  validateUpdatePayload: (body: unknown) =>
    | {
        ok: true;
        loanId: string;
        entryId: string;
        fields: Record<string, unknown>;
        hasFields: boolean;
      }
    | { ok: false; message: string };
  validateCancelPayload: (
    body: unknown,
  ) =>
    | { ok: true; loanId: string; entryId: string }
    | { ok: false; message: string };
  decideBorrowerLoanUpdate: (input: Record<string, unknown>) => UpdateResult;
  decideBorrowerLoanCancel: (input: Record<string, unknown>) => CancelResult;
}

interface TraceModule {
  mergeModifications: (
    storedRaw: unknown,
    submittedRaw: unknown,
    actor: { id: string; name: string } | null,
    nowIso: string,
    derivedAction: string | null,
  ) => Array<Record<string, unknown>>;
  decideLoanClosure: (input: {
    storedStatus?: string;
    requestedStatus?: string;
  }) => "stamp" | "keep" | "clear";
  closureFields: (
    closure: unknown,
    input: {
      loan?: Record<string, unknown>;
      actor?: { id?: string; name?: string };
      nowIso?: string;
    },
  ) => Record<string, string>;
}

interface CalendarModule {
  parseValidDay: (value: unknown) => string;
  resolveClientToday: (clientToday: unknown, serverToday: string) => string;
}

interface ValidationModule {
  MESSAGES: Record<string, string>;
  exploitableStock: (materiel: Record<string, unknown>) => number;
  validateLoanItems: (
    submittedItems: unknown,
    catalogueRaw: unknown,
  ) => { ok: boolean; message?: string };
}

const edit = editModule as unknown as EditModule;
const trace = traceModule as unknown as TraceModule;
const calendar = calendarModule as unknown as CalendarModule;
const validation = validationModule as unknown as ValidationModule;
const participant = participantModule as unknown as {
  isEventParticipant: (
    eventFact: {
      createdBy?: string;
      guestUsers?: string[];
      teamsMembers?: string[];
    },
    userId: string,
  ) => boolean;
};

const TODAY = "2026-11-12";
const NOW_ISO = "2026-11-12T10:00:00.000Z";
const ACTOR = { id: "borrower0000001", name: "Emprunteur Sonde" };

const CATALOGUE = [
  { id: "mat_ballon", name: "Ballon courant", quantity: 10, repairQuantity: 0 },
  { id: "mat_tente", name: "Tente courante", quantity: 4, repairQuantity: 1 },
  { id: "mat_casse", name: "Toboggan casse", quantity: 1, repairQuantity: 1 },
];

function makeLoan(overrides: Record<string, unknown> = {}) {
  return {
    id: "loan000000001",
    status: "asked",
    ownerId: "team000000001",
    borrowerUser: ACTOR.id,
    eventId: "",
    eventName: "",
    startDate: "2026-11-14",
    endDate: "2026-11-16",
    expectedReturnDate: "",
    returnedAt: "",
    materiels: [
      {
        materielId: "mat_ballon",
        materielName: "Ancien nom",
        quantity: 2,
      },
    ],
    notes: "Note initiale",
    returnNotes: "",
    completedAt: "",
    completedById: "",
    completedByName: "",
    modifications: [],
    ...overrides,
  };
}

function updateFacts(overrides: Record<string, unknown> = {}) {
  return {
    loan: makeLoan(),
    borrowerStatus: "active",
    today: TODAY,
    nowIso: NOW_ISO,
    actor: ACTOR,
    fields: { notes: "Note modifiée" },
    hasFields: true,
    entryId: "entry0000000001",
    catalogue: CATALOGUE,
    askedCount: 0,
    event: null,
    parseValidDay: calendar.parseValidDay,
    validateLoanItems: validation.validateLoanItems,
    isEventParticipant: participant.isEventParticipant,
    mergeModifications: trace.mergeModifications,
    ...overrides,
  };
}

function cancelFacts(overrides: Record<string, unknown> = {}) {
  return {
    loan: makeLoan(),
    borrowerStatus: "active",
    today: TODAY,
    nowIso: NOW_ISO,
    actor: ACTOR,
    entryId: "cancel00000001",
    parseValidDay: calendar.parseValidDay,
    mergeModifications: trace.mergeModifications,
    decideLoanClosure: trace.decideLoanClosure,
    closureFields: trace.closureFields,
    ...overrides,
  };
}

function policyOf(loan: Record<string, unknown>, today = TODAY): Policy {
  return edit.getBorrowerLoanEditPolicy(loan, today, calendar.parseValidDay);
}

function memberPolicy(
  loan: Record<string, unknown>,
  now: Date = new Date(`${TODAY}T12:00:00`),
) {
  return getLoanEditPolicy(loan as unknown as LoanLifecycleInput, now);
}

describe("getBorrowerLoanEditPolicy — fenêtres et parité membre", () => {
  it("asked : dates, items et note éditables, annulation possible (parité membre)", () => {
    const loan = makeLoan({ status: "asked" });
    const borrowerPolicy = policyOf(loan);
    const member = memberPolicy(loan);
    expect(borrowerPolicy).toEqual({
      canEditStartDate: true,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: true,
      canEditEvent: true,
      canCancel: true,
      canEditAny: true,
    });
    expect(borrowerPolicy.canEditStartDate).toBe(member.canEditStartDate);
    expect(borrowerPolicy.canEditEndDate).toBe(member.canEditEndDate);
    expect(borrowerPolicy.canEditItems).toBe(member.canEditItems);
    expect(borrowerPolicy.canEditNotes).toBe(member.canEditNotes);
    expect(borrowerPolicy.canEditEvent).toBe(member.canEditEvent);
    expect(borrowerPolicy.canCancel).toBe(member.canCancel);
  });

  it("accepted avant le jour de début : tout est éditable, annulation possible (parité membre)", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-14",
      endDate: "2026-11-16",
    });
    const borrowerPolicy = policyOf(loan);
    const member = memberPolicy(loan);
    expect(borrowerPolicy).toEqual({
      canEditStartDate: true,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: true,
      canEditEvent: true,
      canCancel: true,
      canEditAny: true,
    });
    expect(borrowerPolicy.canEditStartDate).toBe(member.canEditStartDate);
    expect(borrowerPolicy.canEditEndDate).toBe(member.canEditEndDate);
    expect(borrowerPolicy.canEditItems).toBe(member.canEditItems);
    expect(borrowerPolicy.canEditNotes).toBe(member.canEditNotes);
    expect(borrowerPolicy.canEditEvent).toBe(member.canEditEvent);
    expect(borrowerPolicy.canCancel).toBe(member.canCancel);
  });

  it("accepted le jour de début : endDate et materiels seuls, annulation encore possible (parité membre)", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-12",
      endDate: "2026-11-14",
    });
    const borrowerPolicy = policyOf(loan);
    const member = memberPolicy(loan);
    expect(borrowerPolicy).toEqual({
      canEditStartDate: false,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: false,
      canEditEvent: false,
      canCancel: true,
      canEditAny: true,
    });
    expect(borrowerPolicy.canEditStartDate).toBe(member.canEditStartDate);
    expect(borrowerPolicy.canEditEndDate).toBe(member.canEditEndDate);
    expect(borrowerPolicy.canEditItems).toBe(member.canEditItems);
    expect(borrowerPolicy.canEditNotes).toBe(member.canEditNotes);
    expect(borrowerPolicy.canEditEvent).toBe(member.canEditEvent);
    expect(borrowerPolicy.canCancel).toBe(member.canCancel);
  });

  it("accepted après le jour de début : aucun champ éditable ni annulation (durcissement vs membre)", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
    });
    const borrowerPolicy = policyOf(loan);
    const member = memberPolicy(loan);
    expect(borrowerPolicy).toEqual({
      canEditStartDate: false,
      canEditEndDate: false,
      canEditItems: false,
      canEditNotes: false,
      canEditEvent: false,
      canCancel: false,
      canEditAny: false,
    });
    // Le membre garde l'ajustement de fin en cours : l'emprunteur, non.
    expect(member.canEditEndDate).toBe(true);
    expect(borrowerPolicy.canEditEndDate).toBe(false);
  });

  it.each(["completed", "canceled", "refused", "returned", "archived"])(
    "statut terminal %s : aucun champ éditable ni annulation",
    (status) => {
      const loan = makeLoan({
        status,
        startDate: "2026-11-14",
        endDate: "2026-11-16",
      });
      expect(policyOf(loan)).toEqual({
        canEditStartDate: false,
        canEditEndDate: false,
        canEditItems: false,
        canEditNotes: false,
        canEditEvent: false,
        canCancel: false,
        canEditAny: false,
      });
    },
  );

  it("retourné (`returnedAt` posé même sur accepted) : aucun champ éditable", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-14",
      endDate: "2026-11-16",
      returnedAt: "2026-11-12T09:00:00.000Z",
    });
    expect(policyOf(loan).canEditAny).toBe(false);
  });

  it("statut inconnu ou jour invalide : aucun champ éditable", () => {
    expect(policyOf(makeLoan({ status: "weird" })).canEditAny).toBe(false);
    expect(policyOf(makeLoan({ status: "asked" }), "invalide").canEditAny).toBe(
      false,
    );
  });

  it("le jour résolu ±1 décide de la fenêtre (parité calendaire)", () => {
    const accepted = makeLoan({
      status: "accepted",
      startDate: "2026-11-12",
      endDate: "2026-11-14",
    });
    const serverToday = TODAY;
    // Déclaré la veille (±1 accepté) : encore avant le début, tout est éditable.
    const before = calendar.resolveClientToday("2026-11-11", serverToday);
    expect(before).toBe("2026-11-11");
    expect(policyOf(accepted, before)).toMatchObject({
      canEditStartDate: true,
      canEditNotes: true,
    });
    // Déclaré au lendemain (±1 accepté) : après le début, plus rien.
    const after = calendar.resolveClientToday("2026-11-13", serverToday);
    expect(after).toBe("2026-11-13");
    expect(policyOf(accepted, after).canEditAny).toBe(false);
    // Hors fenêtre : repli sur le jour serveur (jour de début).
    const far = calendar.resolveClientToday("2026-11-20", serverToday);
    expect(far).toBe(serverToday);
    expect(policyOf(accepted, far)).toMatchObject({
      canEditStartDate: false,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: false,
      canCancel: true,
    });
  });
});

describe("canCancelLoan — fenêtre d'annulation actif / révoqué", () => {
  const asked = makeLoan({ status: "asked" });
  const acceptedBefore = makeLoan({
    status: "accepted",
    startDate: "2026-11-14",
    endDate: "2026-11-16",
  });
  const acceptedOnStart = makeLoan({
    status: "accepted",
    startDate: "2026-11-12",
    endDate: "2026-11-14",
  });
  const acceptedAfter = makeLoan({
    status: "accepted",
    startDate: "2026-11-10",
    endDate: "2026-11-15",
  });
  const completed = makeLoan({ status: "completed" });

  it("actif : asked ou accepted jusqu'au jour de début inclus", () => {
    const parse = calendar.parseValidDay;
    expect(edit.canCancelLoan(asked, TODAY, "active", parse)).toBe(true);
    expect(edit.canCancelLoan(acceptedBefore, TODAY, "active", parse)).toBe(
      true,
    );
    expect(edit.canCancelLoan(acceptedOnStart, TODAY, "active", parse)).toBe(
      true,
    );
    expect(edit.canCancelLoan(acceptedAfter, TODAY, "active", parse)).toBe(
      false,
    );
    expect(edit.canCancelLoan(completed, TODAY, "active", parse)).toBe(false);
  });

  it("révoqué : accepted seulement, même fenêtre", () => {
    const parse = calendar.parseValidDay;
    expect(edit.canCancelLoan(asked, TODAY, "revoked", parse)).toBe(false);
    expect(edit.canCancelLoan(acceptedBefore, TODAY, "revoked", parse)).toBe(
      true,
    );
    expect(edit.canCancelLoan(acceptedOnStart, TODAY, "revoked", parse)).toBe(
      true,
    );
    expect(edit.canCancelLoan(acceptedAfter, TODAY, "revoked", parse)).toBe(
      false,
    );
    expect(edit.canCancelLoan(completed, TODAY, "revoked", parse)).toBe(false);
  });

  it("aucun statut emprunteur : jamais", () => {
    const parse = calendar.parseValidDay;
    expect(edit.canCancelLoan(acceptedBefore, TODAY, "", parse)).toBe(false);
    expect(edit.canCancelLoan(acceptedBefore, TODAY, "none", parse)).toBe(
      false,
    );
  });
});

describe("validateUpdatePayload / validateCancelPayload", () => {
  it("update : loanId et entryId requis, entryId borné à 64 caractères", () => {
    expect(edit.validateUpdatePayload({})).toEqual({
      ok: false,
      message: edit.MESSAGES.loanIdRequired,
    });
    expect(edit.validateUpdatePayload({ loanId: "loan1" })).toEqual({
      ok: false,
      message: edit.MESSAGES.entryIdRequired,
    });
    expect(
      edit.validateUpdatePayload({ loanId: "loan1", entryId: "   " }),
    ).toEqual({ ok: false, message: edit.MESSAGES.entryIdRequired });
    expect(
      edit.validateUpdatePayload({ loanId: "loan1", entryId: "a".repeat(65) }),
    ).toEqual({ ok: false, message: edit.MESSAGES.entryIdRequired });
    expect(
      edit.validateUpdatePayload({ loanId: "loan1", entryId: "a".repeat(64) }),
    ).toMatchObject({ ok: true, loanId: "loan1", hasFields: false });
  });

  it("update : chaque champ interdit soumis est refusé (même vide)", () => {
    for (const field of edit.FORBIDDEN_FIELDS) {
      expect(
        edit.validateUpdatePayload({
          loanId: "loan1",
          entryId: "entry1",
          [field]: "",
        }),
      ).toMatchObject({ ok: false });
    }
  });

  it("FORBIDDEN_FIELDS : ownerId/status/borrowerUser/responsibleId seuls ; eventId accepté, eventName ignoré", () => {
    expect(edit.FORBIDDEN_FIELDS).toEqual([
      "ownerId",
      "status",
      "borrowerUser",
      "responsibleId",
    ]);
    for (const field of [
      "ownerId",
      "status",
      "borrowerUser",
      "responsibleId",
    ]) {
      expect(
        edit.validateUpdatePayload({
          loanId: "loan1",
          entryId: "entry1",
          [field]: "valeur",
        }),
      ).toMatchObject({ ok: false });
    }
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: "event000000001",
      }),
    ).toMatchObject({
      ok: true,
      fields: { eventId: "event000000001" },
    });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventName: "Faux",
      }),
    ).toMatchObject({ ok: true, fields: {}, hasFields: false });
  });

  it("update : champs applicables collectés, inconnus ignorés", () => {
    const result = edit.validateUpdatePayload({
      loanId: " loan1 ",
      entryId: "entry1",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      materiels: [{ materielId: "mat_ballon", quantity: 2 }],
      notes: "",
      eventId: "event000000001",
      inconnu: "ignoré",
    });
    expect(result).toEqual({
      ok: true,
      loanId: "loan1",
      entryId: "entry1",
      fields: {
        startDate: "2026-12-01",
        endDate: "2026-12-03",
        materiels: [{ materielId: "mat_ballon", quantity: 2 }],
        notes: "",
        eventId: "event000000001",
      },
      hasFields: true,
    });
  });

  it("eventId : chaîne, vide et null acceptés (null normalisé en détachement) ; non-chaîne refusée", () => {
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: " event000000001 ",
      }),
    ).toMatchObject({
      ok: true,
      fields: { eventId: "event000000001" },
      hasFields: true,
    });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: "",
      }),
    ).toMatchObject({ ok: true, fields: { eventId: "" }, hasFields: true });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: null,
      }),
    ).toMatchObject({ ok: true, fields: { eventId: "" }, hasFields: true });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: 42,
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.invalidEvent });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventId: ["e1"],
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.invalidEvent });
  });

  it("eventName : ni interdit ni collecté (forcé serveur)", () => {
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventName: "Nom client piège",
        notes: "x",
      }),
    ).toMatchObject({
      ok: true,
      fields: { notes: "x" },
      hasFields: true,
    });
    expect(
      edit.validateUpdatePayload({
        loanId: "loan1",
        entryId: "entry1",
        eventName: "Nom client piège",
      }),
    ).toMatchObject({ ok: true, fields: {}, hasFields: false });
  });

  it("cancel : loanId et entryId requis", () => {
    expect(edit.validateCancelPayload({})).toEqual({
      ok: false,
      message: edit.MESSAGES.loanIdRequired,
    });
    expect(edit.validateCancelPayload({ loanId: "loan1" })).toEqual({
      ok: false,
      message: edit.MESSAGES.entryIdRequired,
    });
    expect(
      edit.validateCancelPayload({ loanId: "loan1", entryId: "entry1" }),
    ).toEqual({ ok: true, loanId: "loan1", entryId: "entry1" });
  });
});

describe("decideBorrowerLoanUpdate — autorisation et fenêtre", () => {
  it("emprunteur non actif (absent ou révoqué) : 403 Accès emprunteur requis.", () => {
    for (const borrowerStatus of ["", "revoked"]) {
      expect(
        edit.decideBorrowerLoanUpdate(updateFacts({ borrowerStatus })),
      ).toEqual({
        action: "refuse",
        code: "forbidden",
        message: "Accès emprunteur requis.",
      });
    }
  });

  it("prêt d'un autre emprunteur : même 403", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ loan: makeLoan({ borrowerUser: "autre-user00001" }) }),
      ),
    ).toEqual({
      action: "refuse",
      code: "forbidden",
      message: "Accès emprunteur requis.",
    });
  });

  it("aucun champ soumis : 400", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ fields: {}, hasFields: false }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.noField,
    });
  });

  it("accepted le jour de début : startDate et notes refusés, endDate et materiels acceptés", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-12",
      endDate: "2026-11-14",
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan,
          fields: { startDate: "2026-11-13" },
        }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ loan, fields: { notes: "Interdit" } }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
    const allowed = edit.decideBorrowerLoanUpdate(
      updateFacts({
        loan,
        fields: {
          endDate: "2026-11-16",
          materiels: [{ materielId: "mat_ballon", quantity: 3 }],
        },
      }),
    );
    expect(allowed.action).toBe("update");
    if (allowed.action !== "update") throw new Error("attendu update");
    expect(allowed.fields.endDate).toBe("2026-11-16");
    expect(JSON.parse(allowed.fields.materiels)).toEqual([
      { materielId: "mat_ballon", materielName: "Ballon courant", quantity: 3 },
    ]);
  });

  it("accepted après le jour de début : tout champ est refusé, hors idempotence", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ loan, fields: { endDate: "2026-11-18" } }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ loan, fields: { notes: "Refusé" } }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan,
          fields: { endDate: "2026-11-18" },
          entryId: "entry0000000009",
        }),
      ).action,
    ).toBe("refuse");
  });

  it("prêt terminal ou retourné : 400 « Prêt déjà clos. »", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ loan: makeLoan({ status: "completed" }) }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: "Prêt déjà clos.",
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: makeLoan({ returnedAt: "2026-11-11T09:00:00.000Z" }),
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: "Prêt déjà clos.",
    });
  });
});

describe("decideBorrowerLoanUpdate — validation et journal", () => {
  it("édition asked : applique les champs, nom d'item écrasé par le catalogue courant, journal amended avec l'acteur de session", () => {
    const loan = makeLoan({
      modifications: [
        {
          entryId: "entry-existante",
          at: "2026-11-01T08:00:00.000Z",
          actorId: ACTOR.id,
          actorName: ACTOR.name,
          action: "amended",
        },
      ],
    });
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        loan,
        entryId: "entry-nouvelle",
        fields: {
          startDate: "2026-11-20",
          endDate: "2026-11-22",
          materiels: [
            { materielId: "mat_ballon", materielName: "Faux nom", quantity: 2 },
          ],
          notes: "Note finale",
        },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.startDate).toBe("2026-11-20");
    expect(result.fields.endDate).toBe("2026-11-22");
    expect(JSON.parse(result.fields.materiels)).toEqual([
      { materielId: "mat_ballon", materielName: "Ballon courant", quantity: 2 },
    ]);
    expect(result.fields.notes).toBe("Note finale");
    const merged = JSON.parse(result.fields.modifications);
    expect(merged).toEqual([
      {
        entryId: "entry-existante",
        at: "2026-11-01T08:00:00.000Z",
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
      {
        entryId: "entry-nouvelle",
        at: NOW_ISO,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ]);
    expect(Object.keys(result.fields).sort()).toEqual([
      "endDate",
      "materiels",
      "modifications",
      "notes",
      "startDate",
    ]);
  });

  it("validation des dates : jour inexistant, format invalide et ordre", () => {
    for (const bad of [
      { startDate: "2026-02-30" },
      { endDate: "2026-13-01" },
      { startDate: "2026/11/20" },
    ]) {
      expect(
        edit.decideBorrowerLoanUpdate(updateFacts({ fields: bad })),
      ).toMatchObject({
        action: "refuse",
        code: "bad_request",
        message: edit.MESSAGES.invalidDate,
      });
    }
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ fields: { startDate: "2026-11-16" } }),
      ),
    ).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.invalidDateOrder,
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ fields: { endDate: "2026-11-14" } }),
      ),
    ).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.invalidDateOrder,
    });
  });

  it("validation des items : vide, inconnu, doublon, quantité, stock exploitable frais", () => {
    const check = (materiels: unknown) =>
      edit.decideBorrowerLoanUpdate(updateFacts({ fields: { materiels } }));
    expect(check([])).toMatchObject({
      action: "refuse",
      message: validation.MESSAGES.emptyItems,
    });
    expect(check([{ materielId: "inconnu", quantity: 1 }])).toMatchObject({
      action: "refuse",
      message: validation.MESSAGES.unknownItem,
    });
    expect(
      check([
        { materielId: "mat_ballon", quantity: 1 },
        { materielId: "mat_ballon", quantity: 2 },
      ]),
    ).toMatchObject({
      action: "refuse",
      message: validation.MESSAGES.duplicateItem,
    });
    expect(check([{ materielId: "mat_ballon", quantity: 0 }])).toMatchObject({
      action: "refuse",
    });
    expect(check([{ materielId: "mat_ballon", quantity: 1.5 }])).toMatchObject({
      action: "refuse",
    });
    expect(check([{ materielId: "mat_casse", quantity: 1 }])).toMatchObject({
      action: "refuse",
      message: validation.MESSAGES.outOfStock.replace(
        "{{name}}",
        "Toboggan casse",
      ),
    });
    // mat_tente : quantity 4, repairQuantity 1 → stock exploitable 3.
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          fields: { materiels: [{ materielId: "mat_tente", quantity: 4 }] },
        }),
      ),
    ).toMatchObject({
      action: "refuse",
      message: validation.MESSAGES.quantityExceedsStock.replace(
        "{{name}}",
        "Tente courante",
      ),
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          fields: { materiels: [{ materielId: "mat_tente", quantity: 3 }] },
        }),
      ).action,
    ).toBe("update");
  });

  it("validation des notes : 500 points de code acceptés, 501 refusés, non-chaîne refusée", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ fields: { notes: "😀".repeat(500) } }),
      ).action,
    ).toBe("update");
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({ fields: { notes: "😀".repeat(501) } }),
      ),
    ).toMatchObject({
      action: "refuse",
      message: edit.MESSAGES.notesTooLong,
    });
    expect(
      edit.decideBorrowerLoanUpdate(updateFacts({ fields: { notes: null } })),
    ).toMatchObject({
      action: "refuse",
      message: edit.MESSAGES.invalidNotes,
    });
  });

  it("plafond de 5 demandes asked : 4 autres passent, 5 autres refusent", () => {
    expect(
      edit.decideBorrowerLoanUpdate(updateFacts({ askedCount: 4 })).action,
    ).toBe("update");
    expect(
      edit.decideBorrowerLoanUpdate(updateFacts({ askedCount: 5 })),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.askedCapReached,
    });
  });

  it("le plafond ne concerne pas un prêt accepted", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: makeLoan({
            status: "accepted",
            startDate: "2026-11-14",
            endDate: "2026-11-16",
          }),
          askedCount: 5,
        }),
      ).action,
    ).toBe("update");
  });
});

describe("decideBorrowerLoanUpdate — lien événement", () => {
  const EVENT_A = {
    id: "eventA000000001",
    name: "Événement A",
    status: "confirmed",
    dateEnd: "2026-11-20",
    createdBy: ACTOR.id,
    guestUsers: [],
    teamsMembers: [],
  };
  const EVENT_B = {
    id: "eventB000000001",
    name: "Événement B",
    status: "proposition",
    dateEnd: "2026-11-25",
    createdBy: "autre-user0001",
    guestUsers: [],
    teamsMembers: [ACTOR.id],
  };

  it("eventId créé sous prédicat participant : accepté, eventName forcé serveur (client ignoré)", () => {
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        event: EVENT_A,
        fields: { eventId: EVENT_A.id, eventName: "Nom client piège" },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.eventId).toBe(EVENT_A.id);
    expect(result.fields.eventName).toBe(EVENT_A.name);
    expect(result.fields.eventName).not.toBe("Nom client piège");
  });

  it("participant de l'événement via teamsMembers : accepté", () => {
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        event: EVENT_B,
        fields: { eventId: EVENT_B.id },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.eventId).toBe(EVENT_B.id);
    expect(result.fields.eventName).toBe(EVENT_B.name);
  });

  it("eventId changé A→B : accepté sous prédicat participant, eventName du nouvel événement", () => {
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        loan: makeLoan({ eventId: EVENT_A.id, eventName: EVENT_A.name }),
        event: EVENT_B,
        fields: { eventId: EVENT_B.id },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.eventId).toBe(EVENT_B.id);
    expect(result.fields.eventName).toBe(EVENT_B.name);
  });

  it("détachement (eventId vide ou null) : eventId et eventName vidés", () => {
    for (const eventId of ["", null]) {
      const result = edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: makeLoan({ eventId: EVENT_A.id, eventName: EVENT_A.name }),
          event: null,
          fields: { eventId },
        }),
      );
      expect(result.action).toBe("update");
      if (result.action !== "update") throw new Error("attendu update");
      expect(result.fields.eventId).toBe("");
      expect(result.fields.eventName).toBe("");
    }
  });

  it("eventId inchangé : jamais revalidé ni refusé, même avec d'autres champs modifiés et des faits d'événement invalides", () => {
    const archivedPast = {
      ...EVENT_A,
      status: "archive",
      dateEnd: "2026-11-01",
      createdBy: "autre-user0001",
      guestUsers: [],
      teamsMembers: [],
    };
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        loan: makeLoan({ eventId: EVENT_A.id, eventName: EVENT_A.name }),
        event: archivedPast,
        fields: { eventId: EVENT_A.id, notes: "Note modifiée" },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.notes).toBe("Note modifiée");
    expect(result.fields).not.toHaveProperty("eventId");
    expect(result.fields).not.toHaveProperty("eventName");
  });

  it("eventId inchangé hors fenêtre canEditEvent : accepté quand un autre champ est encore éditable (jour de début)", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: TODAY,
      endDate: "2026-11-14",
      eventId: EVENT_A.id,
      eventName: EVENT_A.name,
    });
    const result = edit.decideBorrowerLoanUpdate(
      updateFacts({
        loan,
        event: null,
        fields: {
          eventId: EVENT_A.id,
          materiels: [{ materielId: "mat_ballon", quantity: 2 }],
        },
      }),
    );
    expect(result.action).toBe("update");
    if (result.action !== "update") throw new Error("attendu update");
    expect(result.fields.materiels).toBeDefined();
    expect(result.fields).not.toHaveProperty("eventId");
  });

  it("changement hors fenêtre canEditEvent : refusé (après début et jour de début)", () => {
    const afterStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
      eventId: EVENT_A.id,
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: afterStart,
          event: EVENT_B,
          fields: { eventId: EVENT_B.id },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.fieldNotEditable.replace("{{field}}", "eventId"),
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: afterStart,
          event: null,
          fields: { eventId: "" },
        }),
      ).action,
    ).toBe("refuse");

    const onStart = makeLoan({
      status: "accepted",
      startDate: TODAY,
      endDate: "2026-11-14",
      eventId: EVENT_A.id,
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: onStart,
          event: EVENT_B,
          fields: { eventId: EVENT_B.id },
        }),
      ),
    ).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.fieldNotEditable.replace("{{field}}", "eventId"),
    });
  });

  it("non participant : refus forbidden", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          event: {
            ...EVENT_A,
            createdBy: "autre-user0001",
            guestUsers: [],
            teamsMembers: [],
          },
          fields: { eventId: EVENT_A.id },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "forbidden",
      message: edit.MESSAGES.eventNotParticipant,
    });
  });

  it.each(["canceled", "archive"])(
    "événement au statut %s : refus bad_request",
    (status) => {
      expect(
        edit.decideBorrowerLoanUpdate(
          updateFacts({
            event: { ...EVENT_A, status },
            fields: { eventId: EVENT_A.id },
          }),
        ),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: edit.MESSAGES.eventNotAvailable,
      });
    },
  );

  it("événement passé au jour résolu, introuvable, ou type invalide : refus bad_request", () => {
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          event: { ...EVENT_A, dateEnd: "2026-11-11" },
          fields: { eventId: EVENT_A.id },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.eventPast,
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          event: null,
          fields: { eventId: EVENT_A.id },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.eventNotFound,
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          event: EVENT_A,
          fields: { eventId: 42 },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.invalidEvent,
    });
  });

  it("jour client résolu : pilote la validité dateEnd de l'événement", () => {
    const eventEndsToday = { ...EVENT_A, dateEnd: TODAY };
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          today: TODAY,
          event: eventEndsToday,
          fields: { eventId: EVENT_A.id },
        }),
      ).action,
    ).toBe("update");
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          today: "2026-11-13",
          event: eventEndsToday,
          fields: { eventId: EVENT_A.id },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.eventPast,
    });
  });
});

describe("decideBorrowerLoanUpdate — idempotence", () => {
  it("entryId déjà journalisé et prêt encore dans la fenêtre → no-op", () => {
    const loan = makeLoan({
      modifications: [
        {
          entryId: "entry-deja",
          at: "2026-11-10T09:00:00.000Z",
          actorId: ACTOR.id,
          actorName: ACTOR.name,
          action: "amended",
        },
      ],
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan,
          entryId: "entry-deja",
          fields: { notes: "Peu importe" },
        }),
      ),
    ).toEqual({ action: "noop" });
  });

  it("entryId déjà journalisé mais prêt hors fenêtre (après début ou terminal) → 400", () => {
    const afterStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
      modifications: [{ entryId: "entry-deja", action: "amended" }],
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: afterStart,
          entryId: "entry-deja",
          fields: { endDate: "2026-11-18" },
        }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });

    const terminal = makeLoan({
      status: "completed",
      modifications: [{ entryId: "entry-deja", action: "amended" }],
    });
    expect(
      edit.decideBorrowerLoanUpdate(
        updateFacts({
          loan: terminal,
          entryId: "entry-deja",
          fields: { notes: "x" },
        }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: "Prêt déjà clos.",
    });
  });
});

describe("decideBorrowerLoanCancel — autorisation, fenêtre et écritures", () => {
  it("actif, asked : canceled + tampon de clôture + entrée amended de session", () => {
    const result = edit.decideBorrowerLoanCancel(cancelFacts());
    expect(result.action).toBe("cancel");
    if (result.action !== "cancel") throw new Error("attendu cancel");
    expect(result.fields.status).toBe("canceled");
    expect(result.fields.completedAt).toBe(NOW_ISO);
    expect(result.fields.completedById).toBe(ACTOR.id);
    expect(result.fields.completedByName).toBe(ACTOR.name);
    expect(JSON.parse(result.fields.modifications)).toEqual([
      {
        entryId: "cancel00000001",
        at: NOW_ISO,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ]);
    expect(Object.keys(result.fields).sort()).toEqual([
      "completedAt",
      "completedById",
      "completedByName",
      "modifications",
      "status",
    ]);
  });

  it("actif : accepted avant le début et le jour du début annulables, après le début refusé", () => {
    const before = makeLoan({
      status: "accepted",
      startDate: "2026-11-14",
      endDate: "2026-11-16",
    });
    expect(
      edit.decideBorrowerLoanCancel(cancelFacts({ loan: before })).action,
    ).toBe("cancel");
    const onStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-12",
      endDate: "2026-11-14",
    });
    expect(
      edit.decideBorrowerLoanCancel(cancelFacts({ loan: onStart })).action,
    ).toBe("cancel");
    const after = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
    });
    expect(
      edit.decideBorrowerLoanCancel(cancelFacts({ loan: after })),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
  });

  it("révoqué : accepted jusqu'au jour de début inclus seulement", () => {
    const before = makeLoan({
      status: "accepted",
      startDate: "2026-11-14",
      endDate: "2026-11-16",
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: before, borrowerStatus: "revoked" }),
      ).action,
    ).toBe("cancel");
    const onStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-12",
      endDate: "2026-11-14",
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: onStart, borrowerStatus: "revoked" }),
      ).action,
    ).toBe("cancel");
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({
          loan: makeLoan({ status: "asked" }),
          borrowerStatus: "revoked",
        }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
    const after = makeLoan({
      status: "accepted",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: after, borrowerStatus: "revoked" }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
  });

  it("aucune ligne, statut inconnu ou autre emprunteur : 403 « Accès emprunteur requis. »", () => {
    for (const borrowerStatus of ["", "none", "other"]) {
      expect(
        edit.decideBorrowerLoanCancel(cancelFacts({ borrowerStatus })),
      ).toEqual({
        action: "refuse",
        code: "forbidden",
        message: "Accès emprunteur requis.",
      });
    }
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: makeLoan({ borrowerUser: "autre-user" }) }),
      ),
    ).toEqual({
      action: "refuse",
      code: "forbidden",
      message: "Accès emprunteur requis.",
    });
  });

  it("prêt terminal sans entryId journalisé : 400 « Prêt déjà clos. »", () => {
    for (const status of ["completed", "canceled", "refused", "returned"]) {
      expect(
        edit.decideBorrowerLoanCancel(
          cancelFacts({
            loan: makeLoan({ status }),
            entryId: "cancel-nouveau",
          }),
        ),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: "Prêt déjà clos.",
      });
    }
  });

  it("idempotence : entryId + canceled → no-op ; entryId + autre état → 400", () => {
    const canceled = makeLoan({
      status: "canceled",
      modifications: [{ entryId: "cancel-deja", action: "amended" }],
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: canceled, entryId: "cancel-deja" }),
      ),
    ).toEqual({ action: "noop" });

    const askedWithEntry = makeLoan({
      status: "asked",
      modifications: [{ entryId: "cancel-deja", action: "amended" }],
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: askedWithEntry, entryId: "cancel-deja" }),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.entryAlreadyUsed,
    });

    const completedWithEntry = makeLoan({
      status: "completed",
      modifications: [{ entryId: "cancel-deja", action: "amended" }],
    });
    expect(
      edit.decideBorrowerLoanCancel(
        cancelFacts({ loan: completedWithEntry, entryId: "cancel-deja" }),
      ),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
  });

  it("tampon de clôture délégué à decideLoanClosure (keep / clear)", () => {
    const loan = makeLoan({
      status: "asked",
      completedAt: "2026-11-01T08:00:00.000Z",
      completedById: "ancien",
      completedByName: "Ancien",
    });
    const keep = edit.decideBorrowerLoanCancel(
      cancelFacts({ loan, decideLoanClosure: () => "keep" }),
    );
    expect(keep.action).toBe("cancel");
    if (keep.action !== "cancel") throw new Error("attendu cancel");
    expect(keep.fields.completedAt).toBe("2026-11-01T08:00:00.000Z");
    expect(keep.fields.completedById).toBe("ancien");
    expect(keep.fields.completedByName).toBe("Ancien");

    const clear = edit.decideBorrowerLoanCancel(
      cancelFacts({ loan, decideLoanClosure: () => "clear" }),
    );
    expect(clear.action).toBe("cancel");
    if (clear.action !== "cancel") throw new Error("attendu cancel");
    expect(clear.fields.completedAt).toBe("");
    expect(clear.fields.completedById).toBe("");
    expect(clear.fields.completedByName).toBe("");
  });
});

describe("helpers purs", () => {
  it("codePointLength / exploitableStock / isValidEntryId", () => {
    expect(edit.codePointLength("😀".repeat(3))).toBe(3);
    expect(
      validation.exploitableStock({ quantity: 4, repairQuantity: 1 }),
    ).toBe(3);
    expect(validation.exploitableStock({})).toBe(0);
    expect(edit.isValidEntryId("a".repeat(64))).toBe(true);
    expect(edit.isValidEntryId("a".repeat(65))).toBe(false);
    expect(edit.isValidEntryId("")).toBe(false);
    expect(edit.isValidEntryId(null)).toBe(false);
  });

  it("parseValidDay injecté obligatoire (update, cancel, politique)", () => {
    const update: Record<string, unknown> = updateFacts();
    delete update.parseValidDay;
    expect(() => edit.decideBorrowerLoanUpdate(update)).toThrow(
      /parseValidDay/,
    );
    const cancel: Record<string, unknown> = cancelFacts();
    delete cancel.parseValidDay;
    expect(() => edit.decideBorrowerLoanCancel(cancel)).toThrow(
      /parseValidDay/,
    );
    expect(() =>
      edit.getBorrowerLoanEditPolicy(makeLoan(), TODAY, undefined as never),
    ).toThrow(/parseValidDay/);
  });

  it("validateLoanItems injecté obligatoire (update)", () => {
    const update: Record<string, unknown> = updateFacts();
    delete update.validateLoanItems;
    expect(() => edit.decideBorrowerLoanUpdate(update)).toThrow(
      /validateLoanItems/,
    );
  });

  it("isEventParticipant injecté obligatoire (update)", () => {
    const update: Record<string, unknown> = updateFacts();
    delete update.isEventParticipant;
    expect(() => edit.decideBorrowerLoanUpdate(update)).toThrow(
      /isEventParticipant/,
    );
  });

  it("closureFields injecté obligatoire (cancel)", () => {
    const cancel: Record<string, unknown> = cancelFacts();
    delete cancel.closureFields;
    expect(() => edit.decideBorrowerLoanCancel(cancel)).toThrow(
      /closureFields/,
    );
  });
});
