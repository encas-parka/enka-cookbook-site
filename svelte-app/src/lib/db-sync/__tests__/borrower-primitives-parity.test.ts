/**
 * Parité ciblée des primitives emprunteur (ADR 0030, point 3) — patron
 * `borrower-calendar.test.ts` : Vitest importe les modules réels (libs JSVM
 * CJS et modules SPA) et vérifie qu'ils portent le même contrat sur les mêmes
 * fixtures.
 *
 * Couvre : constantes client ↔ serveur et serveur ↔ serveur ; messages et
 * classification de dates create ↔ edit sur les cas de contrat commun ;
 * messages admin ↔ settings ; `isUniqueViolation` sur admin/join/settings ;
 * `isOwner`/`isTeamMember` sur admin/settings/join/space ;
 * `TERMINAL_STATUSES`/`isTerminalStatus`, `isValidEntryId` et `readEntries`
 * ↔ `parseModifications` entre `borrower-loan-edit.js` et
 * `materiel-loan-trace.js`.
 */

import { describe, it, expect } from "vitest";

import * as createModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-create.js";
import * as editModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-edit.js";
import * as validationModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-validation.js";
import * as traceModule from "../../../../../pocketbase/pb_hooks/lib/materiel-loan-trace.js";
import * as calendarModule from "../../../../../pocketbase/pb_hooks/lib/borrower-calendar.js";
import * as adminModule from "../../../../../pocketbase/pb_hooks/lib/borrower-admin.js";
import * as settingsModule from "../../../../../pocketbase/pb_hooks/lib/borrower-settings.js";
import * as joinModule from "../../../../../pocketbase/pb_hooks/lib/borrower-join.js";
import * as spaceModule from "../../../../../pocketbase/pb_hooks/lib/borrower-space.js";
import * as participantModule from "../../../../../pocketbase/pb_hooks/lib/event-participant.js";
import { NOTES_MAX_LENGTH } from "$lib/services/pb-borrowers-space";
import { MAX_INVITE_EMAILS } from "$lib/services/pb-borrowers-owner";
import { newPbId } from "$lib/utils/pb-id";

interface Decision {
  action: string;
  code?: string;
  message?: string;
}

interface CreateModule {
  MAX_ASKED_PER_BORROWER: number;
  NOTES_MAX_LENGTH: number;
  MESSAGES: Record<string, string>;
  FORBIDDEN_MESSAGE: string;
  decideBorrowerLoanCreate: (input: Record<string, unknown>) => Decision;
}

interface EditModule {
  MAX_ASKED_PER_BORROWER: number;
  NOTES_MAX_LENGTH: number;
  ENTRY_ID_MAX_LENGTH: number;
  TERMINAL_STATUSES: string[];
  MESSAGES: Record<string, string>;
  FORBIDDEN_MESSAGE: string;
  isTerminalStatus: (status: unknown) => boolean;
  isValidEntryId: (value: unknown) => boolean;
  readEntries: (raw: unknown) => Array<Record<string, unknown>>;
  decideBorrowerLoanUpdate: (input: Record<string, unknown>) => Decision;
}

interface ValidationModule {
  validateLoanItems: (
    submittedItems: unknown,
    catalogueRaw: unknown,
  ) => { ok: boolean };
}

interface TraceModule {
  ENTRY_ID_MAX_LENGTH: number;
  TERMINAL_STATUSES: string[];
  isTerminalStatus: (status: unknown) => boolean;
  isValidEntryId: (value: unknown) => boolean;
  mergeModifications: (
    storedRaw: unknown,
    submittedRaw: unknown,
    actor: { id: string; name: string } | null,
    nowIso: string,
    derivedAction: string | null,
  ) => Array<Record<string, unknown>>;
  parseModifications: (raw: unknown) => Array<Record<string, unknown>>;
}

interface CalendarModule {
  parseValidDay: (value: unknown) => string;
}

interface AdminModule {
  MAX_INVITE_EMAILS: number;
  ENTRY_ID_LENGTH: number;
  ENTRY_ID_ALPHABET: string;
  FORBIDDEN_MESSAGE: string;
  MESSAGES: Record<string, string>;
  isOwner: (team: unknown, userId: unknown) => boolean;
  isTeamMember: (team: unknown, userId: unknown) => boolean;
  isUniqueViolation: (err: unknown) => boolean;
}

interface SettingsModule {
  FORBIDDEN_MESSAGE: string;
  MESSAGES: Record<string, string>;
  isOwner: (team: unknown, userId: unknown) => boolean;
  isUniqueViolation: (err: unknown) => boolean;
}

interface JoinModule {
  isTeamMember: (team: unknown, userId: unknown) => boolean;
  isUniqueViolation: (err: unknown) => boolean;
}

interface SpaceModule {
  isTeamMember: (team: unknown, userId: unknown) => boolean;
}

interface ParticipantModule {
  isEventParticipant: (
    eventFact: {
      createdBy?: string;
      guestUsers?: string[];
      teamsMembers?: string[];
    } | null,
    userId: string,
  ) => boolean;
}

const create = createModule as unknown as CreateModule;
const edit = editModule as unknown as EditModule;
const validation = validationModule as unknown as ValidationModule;
const trace = traceModule as unknown as TraceModule;
const calendar = calendarModule as unknown as CalendarModule;
const admin = adminModule as unknown as AdminModule;
const settings = settingsModule as unknown as SettingsModule;
const join = joinModule as unknown as JoinModule;
const space = spaceModule as unknown as SpaceModule;
const participant = participantModule as unknown as ParticipantModule;

const ACTOR = { id: "borrower0000001", name: "Emprunteur Sonde" };
const CATALOGUE = [
  { id: "mat_ballon", name: "Ballon courant", quantity: 10, repairQuantity: 0 },
];
const NOW_ISO = "2026-12-25T10:00:00.000Z";
const TODAY = "2026-12-25";

describe("parité des constantes client ↔ serveur", () => {
  it("NOTES_MAX_LENGTH : SPA, création et édition portent la même borne", () => {
    expect(NOTES_MAX_LENGTH).toBe(500);
    expect(create.NOTES_MAX_LENGTH).toBe(NOTES_MAX_LENGTH);
    expect(edit.NOTES_MAX_LENGTH).toBe(NOTES_MAX_LENGTH);
  });

  it("MAX_INVITE_EMAILS : SPA et borrower-admin.js portent la même borne", () => {
    expect(MAX_INVITE_EMAILS).toBe(20);
    expect(admin.MAX_INVITE_EMAILS).toBe(MAX_INVITE_EMAILS);
  });

  it("newPbId() respecte ENTRY_ID_LENGTH et ENTRY_ID_ALPHABET de borrower-admin.js", () => {
    expect(admin.ENTRY_ID_ALPHABET).toBe(
      "abcdefghijklmnopqrstuvwxyz0123456789",
    );
    const observed = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const id = newPbId();
      expect(id).toHaveLength(admin.ENTRY_ID_LENGTH);
      expect(id).toMatch(/^[a-z0-9]+$/);
      for (const char of id) {
        expect(admin.ENTRY_ID_ALPHABET).toContain(char);
        observed.add(char);
      }
    }
    expect([...observed].sort().join("")).toBe(
      [...admin.ENTRY_ID_ALPHABET].sort().join(""),
    );
  });

  it("ENTRY_ID_MAX_LENGTH : édition et traçabilité portent la même borne", () => {
    expect(edit.ENTRY_ID_MAX_LENGTH).toBe(64);
    expect(trace.ENTRY_ID_MAX_LENGTH).toBe(edit.ENTRY_ID_MAX_LENGTH);
  });

  it("MAX_ASKED_PER_BORROWER : création et édition portent le même plafond", () => {
    expect(create.MAX_ASKED_PER_BORROWER).toBe(5);
    expect(edit.MAX_ASKED_PER_BORROWER).toBe(create.MAX_ASKED_PER_BORROWER);
  });
});

function createDecision(startDate: string, endDate: string, notes: unknown) {
  return create.decideBorrowerLoanCreate({
    auth: ACTOR,
    team: { id: "team1", name: "Les Copains", members: ["owner01"] },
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
      startDate,
      endDate,
      materiels: [{ materielId: "mat_ballon", quantity: 1 }],
      notes,
    },
  });
}

function editDecision(startDate: string, endDate: string, notes: unknown) {
  return edit.decideBorrowerLoanUpdate({
    loan: {
      id: "loan000000001",
      status: "asked",
      borrowerUser: ACTOR.id,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      returnedAt: "",
      modifications: [],
    },
    borrowerStatus: "active",
    today: TODAY,
    nowIso: NOW_ISO,
    actor: ACTOR,
    fields: { startDate, endDate, notes },
    hasFields: true,
    entryId: "entry0000000001",
    catalogue: CATALOGUE,
    askedCount: 0,
    event: null,
    parseValidDay: calendar.parseValidDay,
    validateLoanItems: validation.validateLoanItems,
    isEventParticipant: participant.isEventParticipant,
    mergeModifications: trace.mergeModifications,
  });
}

describe("parité des messages create ↔ edit", () => {
  it.each([
    "forbidden",
    "invalidDate",
    "invalidDateOrder",
    "notesTooLong",
    "invalidNotes",
    "askedCapReached",
    "eventNotFound",
    "eventNotAvailable",
    "eventPast",
    "eventNotParticipant",
    "invalidEvent",
  ])("message %s identique", (key) => {
    expect(edit.MESSAGES[key], key).toBe(create.MESSAGES[key]);
  });

  it("FORBIDDEN_MESSAGE identique", () => {
    expect(create.FORBIDDEN_MESSAGE).toBe("Accès emprunteur requis.");
    expect(edit.FORBIDDEN_MESSAGE).toBe(create.FORBIDDEN_MESSAGE);
  });
});

describe("parité de classification des dates create ↔ edit (cas de contrat commun)", () => {
  it.each([
    {
      label: "jour inexistant en début",
      startDate: "2026-02-30",
      endDate: "2026-12-31",
      key: "invalidDate",
    },
    {
      label: "jour inexistant en fin",
      startDate: "2026-12-30",
      endDate: "2026-02-30",
      key: "invalidDate",
    },
    {
      label: "jour non zéro-paddé",
      startDate: "2026-12-3",
      endDate: "2026-12-31",
      key: "invalidDate",
    },
    {
      label: "date-heure non minuit",
      startDate: "2026-12-30T12:00:00.000Z",
      endDate: "2026-12-31",
      key: "invalidDate",
    },
    {
      label: "forme locale non reconnue",
      startDate: "25/12/2026",
      endDate: "2026-12-31",
      key: "invalidDate",
    },
    {
      label: "début = fin",
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      key: "invalidDateOrder",
    },
    {
      label: "début après fin",
      startDate: "2026-12-31",
      endDate: "2026-12-30",
      key: "invalidDateOrder",
    },
  ])("$label : même refus et même message", ({ startDate, endDate, key }) => {
    const fromCreate = createDecision(startDate, endDate, "");
    const fromEdit = editDecision(startDate, endDate, "");
    expect(fromCreate.action).toBe("refuse");
    expect(fromEdit.action).toBe("refuse");
    expect(fromCreate.code).toBe("bad_request");
    expect(fromEdit.code).toBe("bad_request");
    expect(fromCreate.message).toBe(create.MESSAGES[key]);
    expect(fromEdit.message).toBe(edit.MESSAGES[key]);
    expect(fromCreate.message).toBe(fromEdit.message);
  });

  it("notes : non-chaîne refusée invalidNotes des deux côtés ; 500/501 identiques", () => {
    for (const notes of [null, 42, [], { text: "x" }]) {
      const fromCreate = createDecision("2026-12-30", "2026-12-31", notes);
      const fromEdit = editDecision("2026-12-30", "2026-12-31", notes);
      expect(fromCreate).toMatchObject({
        action: "refuse",
        code: "bad_request",
        message: create.MESSAGES.invalidNotes,
      });
      expect(fromEdit).toMatchObject({
        action: "refuse",
        code: "bad_request",
        message: edit.MESSAGES.invalidNotes,
      });
    }
    expect(
      createDecision("2026-12-30", "2026-12-31", "😀".repeat(500)).action,
    ).toBe("create");
    expect(
      editDecision("2026-12-30", "2026-12-31", "😀".repeat(500)).action,
    ).toBe("update");
    expect(
      createDecision("2026-12-30", "2026-12-31", "😀".repeat(501)),
    ).toMatchObject({
      action: "refuse",
      message: create.MESSAGES.notesTooLong,
    });
    expect(
      editDecision("2026-12-30", "2026-12-31", "😀".repeat(501)),
    ).toMatchObject({
      action: "refuse",
      message: edit.MESSAGES.notesTooLong,
    });
  });
});

describe("parité des messages admin ↔ settings", () => {
  it("forbidden identique", () => {
    expect(admin.MESSAGES.forbidden).toBe(settings.MESSAGES.forbidden);
    expect(admin.FORBIDDEN_MESSAGE).toBe(settings.FORBIDDEN_MESSAGE);
    expect(admin.FORBIDDEN_MESSAGE).toBe(
      "Réservé aux responsables de l'équipe.",
    );
  });
});

describe("parité isUniqueViolation admin / join / settings", () => {
  it.each([
    {
      label: "code validation_not_unique",
      err: "validation_not_unique",
      expected: true,
    },
    {
      label: "Error Value must be unique",
      err: new Error("Value must be unique."),
      expected: true,
    },
    {
      label: "message Value must be unique seul",
      err: "Value must be unique.",
      expected: true,
    },
    {
      label: "UNIQUE constraint failed",
      err: "UNIQUE constraint failed: team_borrowers.team",
      expected: true,
    },
    {
      label: "value.message validation_not_unique",
      err: { value: { message: "validation_not_unique" } },
      expected: true,
    },
    {
      label: "value.message UNIQUE constraint",
      err: { value: { message: "UNIQUE constraint failed" } },
      expected: true,
    },
    {
      label: "toString personnalisé",
      err: { toString: () => "validation_not_unique" },
      expected: true,
    },
    { label: "autre Error", err: new Error("autre erreur"), expected: false },
    { label: "objet quelconque", err: {}, expected: false },
    {
      label: "toString qui jette",
      err: {
        toString: () => {
          throw new Error("x");
        },
      },
      expected: false,
    },
    { label: "null", err: null, expected: false },
    { label: "undefined", err: undefined, expected: false },
    { label: "nombre", err: 42, expected: false },
  ])("$label", ({ err, expected }) => {
    expect(admin.isUniqueViolation(err)).toBe(expected);
    expect(settings.isUniqueViolation(err)).toBe(expected);
    expect(join.isUniqueViolation(err)).toBe(expected);
  });
});

describe("parité isOwner / isTeamMember admin / settings / join / space", () => {
  it.each([
    {
      label: "owner",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "o1",
      expected: true,
    },
    {
      label: "membre seul",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "m1",
      expected: false,
    },
    {
      label: "inconnu",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "x",
      expected: false,
    },
    {
      label: "userId vide",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "",
      expected: false,
    },
    { label: "team null", team: null, userId: "o1", expected: false },
    {
      label: "owners absent",
      team: { members: ["m1"] },
      userId: "o1",
      expected: false,
    },
  ])("isOwner — $label", ({ team, userId, expected }) => {
    expect(admin.isOwner(team, userId)).toBe(expected);
    expect(settings.isOwner(team, userId)).toBe(expected);
  });

  it.each([
    {
      label: "owner",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "o1",
      expected: true,
    },
    {
      label: "membre",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "m1",
      expected: true,
    },
    {
      label: "inconnu",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "x",
      expected: false,
    },
    {
      label: "userId vide",
      team: { owners: ["o1"], members: ["m1"] },
      userId: "",
      expected: false,
    },
    { label: "team null", team: null, userId: "m1", expected: false },
    {
      label: "members null",
      team: { members: null, owners: ["o1"] },
      userId: "o1",
      expected: true,
    },
    {
      label: "owners absent",
      team: { members: ["m1"] },
      userId: "m1",
      expected: true,
    },
  ])("isTeamMember — $label", ({ team, userId, expected }) => {
    expect(admin.isTeamMember(team, userId)).toBe(expected);
    expect(join.isTeamMember(team, userId)).toBe(expected);
    expect(space.isTeamMember(team, userId)).toBe(expected);
  });
});

describe("parité edit ↔ trace : statuts terminaux, entryId et lecture du journal", () => {
  it("TERMINAL_STATUSES identique", () => {
    expect(edit.TERMINAL_STATUSES).toEqual(trace.TERMINAL_STATUSES);
  });

  it.each([
    { status: "completed", expected: true },
    { status: "canceled", expected: true },
    { status: "refused", expected: true },
    { status: "returned", expected: true },
    { status: "archived", expected: true },
    { status: "asked", expected: false },
    { status: "accepted", expected: false },
    { status: "", expected: false },
    { status: "weird", expected: false },
    { status: null, expected: false },
    { status: undefined, expected: false },
    { status: 42, expected: false },
  ])("isTerminalStatus(%p)", ({ status, expected }) => {
    expect(edit.isTerminalStatus(status)).toBe(expected);
    expect(trace.isTerminalStatus(status)).toBe(expected);
  });

  it.each([
    { value: "", expected: false },
    { value: "a", expected: true },
    { value: "a".repeat(64), expected: true },
    { value: "a".repeat(65), expected: false },
    { value: null, expected: false },
    { value: undefined, expected: false },
    { value: 42, expected: false },
    { value: {}, expected: false },
  ])("isValidEntryId(%p)", ({ value, expected }) => {
    expect(edit.isValidEntryId(value)).toBe(expected);
    expect(trace.isValidEntryId(value)).toBe(expected);
  });

  it.each([
    { label: "undefined", raw: undefined, expected: [] },
    { label: "null", raw: null, expected: [] },
    { label: "chaîne vide", raw: "", expected: [] },
    { label: "json invalide", raw: "pas du json", expected: [] },
    { label: "objet non tableau", raw: "{}", expected: [] },
    { label: "tableau vide", raw: [], expected: [] },
    {
      label: "tableau direct filtré des non-objets",
      raw: [{ entryId: "e1" }, null, 3, "x", { entryId: "e2" }],
      expected: [{ entryId: "e1" }, { entryId: "e2" }],
    },
    {
      label: "chaîne JSON filtrée des non-objets",
      raw: JSON.stringify([{ entryId: "e1" }, null, 3, "x"]),
      expected: [{ entryId: "e1" }],
    },
  ])("readEntries ↔ parseModifications — $label", ({ raw, expected }) => {
    expect(edit.readEntries(raw)).toEqual(expected);
    expect(trace.parseModifications(raw)).toEqual(expected);
  });
});
