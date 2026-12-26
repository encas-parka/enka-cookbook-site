/**
 * Décision du hook `onRecordCreateRequest` de `materiel_loan` — logique pure
 * partagée avec le JSVM (`pocketbase/pb_hooks/lib/borrower-loan-create.js`).
 *
 * Le test importe le module réel chargé par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le même code.
 */

import { describe, it, expect } from "vitest";

import * as createModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-create.js";
import * as calendarModule from "../../../../../pocketbase/pb_hooks/lib/borrower-calendar.js";
import * as validationModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-validation.js";
import * as participantModule from "../../../../../pocketbase/pb_hooks/lib/event-participant.js";

interface RefuseDecision {
  action: "refuse";
  code: "forbidden" | "bad_request";
  message: string;
}

interface CreateDecision {
  action: "create";
  fields: Record<string, string>;
  items: Array<{ materielId: string; materielName: string; quantity: number }>;
}

type Decision = { action: "pass" } | CreateDecision | RefuseDecision;

interface CreateModule {
  FORBIDDEN_MESSAGE: string;
  MAX_ASKED_PER_BORROWER: number;
  NOTES_MAX_LENGTH: number;
  MESSAGES: Record<string, string>;
  codePointLength: (value: unknown) => number;
  decideBorrowerLoanCreate: (input: Record<string, unknown>) => Decision;
}

interface CalendarModule {
  parseValidDay: (value: unknown) => string;
}

interface ValidationModule {
  MESSAGES: Record<string, string>;
  exploitableStock: (materiel: {
    quantity?: unknown;
    repairQuantity?: unknown;
  }) => number;
  validateLoanItems: (
    submittedItems: unknown,
    catalogueRaw: unknown,
  ) => { ok: boolean; message?: string };
}

const mod = createModule as unknown as CreateModule;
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

const BORROWER = { id: "borrower000001", name: "Compte Emprunteur" };
const TEAM = { id: "team000000001", name: "Les Copains", members: ["owner01"] };
const TODAY = "2026-12-26";
const CATALOGUE = [
  { id: "mat_ballon", name: "Ballon courant", quantity: 10, repairQuantity: 0 },
  { id: "mat_tente", name: "Tente courante", quantity: 4, repairQuantity: 1 },
  { id: "mat_casse", name: "Toboggan casse", quantity: 1, repairQuantity: 1 },
];
const EVENT_PARTICIPANT = {
  id: "event000000001",
  name: "Événement serveur",
  status: "confirmed",
  dateEnd: "2026-12-31",
  createdBy: BORROWER.id,
  guestUsers: [],
  teamsMembers: [],
};

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    auth: BORROWER,
    team: TEAM,
    borrowerStatus: "active",
    askedCount: 0,
    catalogue: CATALOGUE,
    event: null,
    today: TODAY,
    parseValidDay: calendar.parseValidDay,
    validateLoanItems: validation.validateLoanItems,
    isEventParticipant: participant.isEventParticipant,
    loan: {
      eventId: "",
      startDate: "2026-12-30",
      endDate: "2026-12-31",
      materiels: [{ materielId: "mat_ballon", quantity: 2 }],
      notes: "Note",
    },
    ...overrides,
  };
}

function decide(overrides: Record<string, unknown> = {}): Decision {
  return mod.decideBorrowerLoanCreate(baseInput(overrides));
}

describe("decideBorrowerLoanCreate — pass-throughs inchangés", () => {
  it("superuser : passe sans exiger d'équipe ni de ligne emprunteur", () => {
    expect(
      mod.decideBorrowerLoanCreate({
        isSuperuser: true,
        auth: { id: "admin", name: "Admin" },
        team: null,
        borrowerStatus: "",
        parseValidDay: calendar.parseValidDay,
        validateLoanItems: validation.validateLoanItems,
        isEventParticipant: participant.isEventParticipant,
      }),
    ).toEqual({ action: "pass" });
  });

  it("membre de l'équipe propriétaire : passe, aucun champ touché", () => {
    const member = { id: "member0000001", name: "Membre" };
    expect(
      decide({
        auth: member,
        team: { ...TEAM, members: ["owner01", member.id] },
        borrowerStatus: "",
      }),
    ).toEqual({ action: "pass" });
  });

  it("session sans compte users : passe", () => {
    expect(decide({ auth: null })).toEqual({ action: "pass" });
  });
});

describe("decideBorrowerLoanCreate — autorité emprunteur", () => {
  it("ligne active : crée", () => {
    expect(decide().action).toBe("create");
  });

  it("ligne révoquée : 403 Accès emprunteur requis.", () => {
    expect(decide({ borrowerStatus: "revoked" })).toEqual({
      action: "refuse",
      code: "forbidden",
      message: "Accès emprunteur requis.",
    });
  });

  it("aucune ligne : même 403", () => {
    expect(decide({ borrowerStatus: "" })).toEqual({
      action: "refuse",
      code: "forbidden",
      message: mod.FORBIDDEN_MESSAGE,
    });
  });

  it("équipe introuvable : refus 400", () => {
    expect(decide({ team: null })).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.teamNotFound,
    });
  });

  it("le 403 prime sur la validation du payload", () => {
    const decision = decide({
      borrowerStatus: "revoked",
      loan: { startDate: "invalide" },
    });
    expect(decision).toMatchObject({ action: "refuse", code: "forbidden" });
  });
});

describe("decideBorrowerLoanCreate — champs forcés", () => {
  it("identité, forme asked, champs d'événement/journal/clôture et items canoniques", () => {
    const decision = decide({
      loan: {
        eventId: "",
        startDate: "2026-12-30",
        endDate: "2026-12-31",
        materiels: [
          { materielId: "mat_ballon", materielName: "Faux nom", quantity: 2 },
          { materielId: "mat_tente", materielName: "Autre faux", quantity: 3 },
        ],
        notes: "Note",
      },
    });
    expect(decision).toEqual({
      action: "create",
      fields: {
        status: "asked",
        borrowerUser: BORROWER.id,
        createdBy: BORROWER.id,
        responsibleId: BORROWER.id,
        responsibleName: "Compte Emprunteur",
        ownerName: "Les Copains",
        eventId: "",
        eventName: "",
        modifications: "[]",
        returnedAt: "",
        returnNotes: "",
        expectedReturnDate: "",
        completedAt: "",
        completedById: "",
        completedByName: "",
        materiels: JSON.stringify([
          {
            materielId: "mat_ballon",
            materielName: "Ballon courant",
            quantity: 2,
          },
          {
            materielId: "mat_tente",
            materielName: "Tente courante",
            quantity: 3,
          },
        ]),
      },
      items: [
        {
          materielId: "mat_ballon",
          materielName: "Ballon courant",
          quantity: 2,
        },
        {
          materielId: "mat_tente",
          materielName: "Tente courante",
          quantity: 3,
        },
      ],
    });
  });

  it("aucun email du compte n'apparaît dans les champs forcés", () => {
    const decision = decide({
      auth: {
        id: BORROWER.id,
        name: "Compte Emprunteur",
        email: "emprunteur@example.test",
      },
    });
    expect(JSON.stringify(decision)).not.toContain("emprunteur@example.test");
  });

  it("dates normalisées PocketBase (minuit UTC) acceptées", () => {
    expect(
      decide({
        loan: {
          eventId: "",
          startDate: "2026-12-30 00:00:00.000Z",
          endDate: "2026-12-31 00:00:00.000Z",
          materiels: [{ materielId: "mat_ballon", quantity: 1 }],
          notes: "",
        },
      }).action,
    ).toBe("create");
  });
});

describe("decideBorrowerLoanCreate — validation dates", () => {
  it("refuse startDate = endDate (strict)", () => {
    const decision = decide({
      loan: {
        startDate: "2026-12-30",
        endDate: "2026-12-30",
        materiels: [{ materielId: "mat_ballon", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.invalidDateOrder,
    });
  });

  it("refuse startDate > endDate", () => {
    const decision = decide({
      loan: {
        startDate: "2026-12-31",
        endDate: "2026-12-30",
        materiels: [{ materielId: "mat_ballon", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.invalidDateOrder,
    });
  });

  it.each([
    "2026-02-30",
    "2026-12-3",
    "30-12-2026",
    "",
    null,
    "2026-12-30T12:00:00.000Z",
  ])("refuse la date invalide %p", (invalid) => {
    const decision = decide({
      loan: {
        startDate: invalid,
        endDate: "2026-12-31",
        materiels: [{ materielId: "mat_ballon", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.invalidDate,
    });
  });
});

describe("decideBorrowerLoanCreate — validation catalogue et quantités", () => {
  it("refuse une liste de matériels vide ou absente", () => {
    expect(
      decide({ loan: { ...baseInput().loan, materiels: [] } }),
    ).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: validation.MESSAGES.emptyItems,
    });
    expect(
      decide({ loan: { ...baseInput().loan, materiels: undefined } }),
    ).toMatchObject({ action: "refuse", code: "bad_request" });
  });

  it("refuse un matériel hors catalogue de l'équipe", () => {
    const decision = decide({
      loan: {
        ...baseInput().loan,
        materiels: [{ materielId: "mat_inconnu", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: validation.MESSAGES.unknownItem,
    });
  });

  it("refuse un matériel en double", () => {
    const decision = decide({
      loan: {
        ...baseInput().loan,
        materiels: [
          { materielId: "mat_ballon", quantity: 1 },
          { materielId: "mat_ballon", quantity: 2 },
        ],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: validation.MESSAGES.duplicateItem,
    });
  });

  it.each([0, -1, 1.5, "2", null])("refuse la quantité %p", (quantity) => {
    const decision = decide({
      loan: {
        ...baseInput().loan,
        materiels: [{ materielId: "mat_ballon", quantity }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
    });
    expect((decision as RefuseDecision).message).toContain("Ballon courant");
  });

  it("borne la quantité au stock exploitable (quantity - repairQuantity)", () => {
    // mat_tente : quantity 4, repairQuantity 1 → stock exploitable 3.
    expect(
      decide({
        loan: {
          ...baseInput().loan,
          materiels: [{ materielId: "mat_tente", quantity: 3 }],
        },
      }).action,
    ).toBe("create");
    const beyond = decide({
      loan: {
        ...baseInput().loan,
        materiels: [{ materielId: "mat_tente", quantity: 4 }],
      },
    });
    expect(beyond).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: validation.MESSAGES.quantityExceedsStock.replace(
        "{{name}}",
        "Tente courante",
      ),
    });
  });

  it("refuse un matériel sans stock exploitable (<= 0)", () => {
    const decision = decide({
      loan: {
        ...baseInput().loan,
        materiels: [{ materielId: "mat_casse", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({
      action: "refuse",
      code: "bad_request",
      message: validation.MESSAGES.outOfStock.replace(
        "{{name}}",
        "Toboggan casse",
      ),
    });
  });

  it("stock inconnu (quantity null) vaut 0 : refus", () => {
    const decision = decide({
      catalogue: [{ id: "mat_x", name: "Sans stock", quantity: null }],
      loan: {
        ...baseInput().loan,
        materiels: [{ materielId: "mat_x", quantity: 1 }],
      },
    });
    expect(decision).toMatchObject({ action: "refuse", code: "bad_request" });
  });
});

describe("decideBorrowerLoanCreate — eventId sous prédicat participant", () => {
  it("eventId avec participant créateur : accepté, eventName forcé depuis l'événement serveur", () => {
    const decision = decide({
      event: EVENT_PARTICIPANT,
      loan: {
        ...baseInput().loan,
        eventId: EVENT_PARTICIPANT.id,
        eventName: "Nom client piège",
      },
    });
    expect(decision.action).toBe("create");
    if (decision.action !== "create") throw new Error("attendu create");
    expect(decision.fields.eventId).toBe(EVENT_PARTICIPANT.id);
    expect(decision.fields.eventName).toBe(EVENT_PARTICIPANT.name);
    expect(decision.fields.eventName).not.toBe("Nom client piège");
  });

  it.each([
    [
      "guestUsers",
      { createdBy: "autre", guestUsers: [BORROWER.id], teamsMembers: [] },
    ],
    [
      "teamsMembers",
      { createdBy: "", guestUsers: [], teamsMembers: [BORROWER.id] },
    ],
  ])("participant de l'événement via %s : accepté", (_label, membership) => {
    const decision = decide({
      event: { ...EVENT_PARTICIPANT, ...membership },
      loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
    });
    expect(decision.action).toBe("create");
  });

  it("non participant : refus forbidden", () => {
    expect(
      decide({
        event: {
          ...EVENT_PARTICIPANT,
          createdBy: "autre",
          guestUsers: [],
          teamsMembers: [],
        },
        loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
      }),
    ).toEqual({
      action: "refuse",
      code: "forbidden",
      message: mod.MESSAGES.eventNotParticipant,
    });
  });

  it.each(["canceled", "archive"])(
    "événement au statut %s : refus bad_request",
    (status) => {
      expect(
        decide({
          event: { ...EVENT_PARTICIPANT, status },
          loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
        }),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: mod.MESSAGES.eventNotAvailable,
      });
    },
  );

  it("événement passé (dateEnd < jour serveur UTC) : refus", () => {
    expect(
      decide({
        today: TODAY,
        event: { ...EVENT_PARTICIPANT, dateEnd: "2026-12-25" },
        loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
      }),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.eventPast,
    });
  });

  it("événement sans dateEnd : non passé, accepté", () => {
    expect(
      decide({
        event: { ...EVENT_PARTICIPANT, dateEnd: "" },
        loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
      }).action,
    ).toBe("create");
  });

  it("événement introuvable (faits null) : refus bad_request", () => {
    expect(
      decide({
        event: null,
        loan: { ...baseInput().loan, eventId: EVENT_PARTICIPANT.id },
      }),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.eventNotFound,
    });
  });

  it.each([undefined, null, "", "   "])(
    "eventId vide/omis/nul (%p) : sans événement, eventName vide",
    (eventId) => {
      const decision = decide({
        loan: { ...baseInput().loan, eventId, eventName: "Nom client piège" },
      });
      expect(decision.action).toBe("create");
      if (decision.action !== "create") throw new Error("attendu create");
      expect(decision.fields.eventId).toBe("");
      expect(decision.fields.eventName).toBe("");
    },
  );

  it("eventId non chaîne : refus invalidEvent", () => {
    expect(decide({ loan: { ...baseInput().loan, eventId: 42 } })).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.invalidEvent,
    });
  });

  it("isEventParticipant injecté obligatoire", () => {
    const input: Record<string, unknown> = baseInput();
    delete input.isEventParticipant;
    expect(() => mod.decideBorrowerLoanCreate(input)).toThrow(
      /isEventParticipant/,
    );
  });
});

describe("decideBorrowerLoanCreate — notes et plafond", () => {
  it("notes : 500 points de code acceptés, 501 refusés", () => {
    const accepted = decide({
      loan: { ...baseInput().loan, notes: "é".repeat(500) },
    });
    expect(accepted.action).toBe("create");
    const refused = decide({
      loan: { ...baseInput().loan, notes: "é".repeat(501) },
    });
    expect(refused).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.notesTooLong,
    });
  });

  it("notes : un emoji compte pour un point de code", () => {
    expect(mod.codePointLength("😀".repeat(500))).toBe(500);
    expect(
      decide({ loan: { ...baseInput().loan, notes: "😀".repeat(500) } }).action,
    ).toBe("create");
    expect(
      decide({ loan: { ...baseInput().loan, notes: "😀".repeat(501) } }).action,
    ).toBe("refuse");
  });

  it("notes non-chaîne : refusée invalidNotes (aligné sur l'édition)", () => {
    for (const notes of [null, 42, [], { text: "x" }]) {
      expect(decide({ loan: { ...baseInput().loan, notes } })).toEqual({
        action: "refuse",
        code: "bad_request",
        message: mod.MESSAGES.invalidNotes,
      });
    }
    expect(
      decide({ loan: { ...baseInput().loan, notes: undefined } }).action,
    ).toBe("create");
  });

  it("plafond : 4 demandes asked existantes passent, 5 refusent", () => {
    expect(decide({ askedCount: 4 }).action).toBe("create");
    expect(decide({ askedCount: 5 })).toEqual({
      action: "refuse",
      code: "bad_request",
      message: mod.MESSAGES.askedCapReached,
    });
  });
});

describe("borrower-loan-create — helpers purs", () => {
  it("exploitableStock", () => {
    expect(
      validation.exploitableStock({ quantity: 4, repairQuantity: 1 }),
    ).toBe(3);
    expect(validation.exploitableStock({})).toBe(0);
  });

  it("parseValidDay injecté obligatoire", () => {
    const input: Record<string, unknown> = baseInput();
    delete input.parseValidDay;
    expect(() => mod.decideBorrowerLoanCreate(input)).toThrow(/parseValidDay/);
  });

  it("validateLoanItems injecté obligatoire", () => {
    const input: Record<string, unknown> = baseInput();
    delete input.validateLoanItems;
    expect(() => mod.decideBorrowerLoanCreate(input)).toThrow(
      /validateLoanItems/,
    );
  });
});
