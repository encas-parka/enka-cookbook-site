/**
 * Projection de l'Espace emprunteur (`lib/borrower-space.js`) — logique pure
 * partagée avec le JSVM (`pocketbase/pb_hooks/borrower-space.pb.js`).
 * Le test importe le module réel chargé par `require()` dans le handler.
 */

import { describe, it, expect } from "vitest";

import * as spaceModule from "../../../../../pocketbase/pb_hooks/lib/borrower-space.js";
import * as participantModule from "../../../../../pocketbase/pb_hooks/lib/event-participant.js";

interface SpaceModule {
  MESSAGES: Record<string, string>;
  validatePayload: (body: unknown) => {
    ok: boolean;
    teamId?: string;
    excludeLoanId?: string;
    message?: string;
  };
  resolveExcludedLoanId: (
    loan: unknown,
    teamId: string,
    userId: string,
  ) => string;
  resolveStatus: (facts: Record<string, unknown>) => string;
  projectLoan: (loan: Record<string, unknown>) => Record<string, unknown>;
  projectLoans: (loans: Array<Record<string, unknown>>) => Array<object>;
  projectEvents: (
    events: unknown,
    today: string,
    userId: string,
    isEventParticipant: (eventFact: unknown, userId: string) => boolean,
  ) => Array<Record<string, unknown>>;
  projectCatalogue: (raw: unknown) => Array<Record<string, unknown>>;
  buildContactUrl: (status: string, page: unknown) => string;
  buildSpaceResponse: (
    facts: Record<string, unknown>,
  ) => Record<string, unknown>;
}

const mod = spaceModule as unknown as SpaceModule;
const participant = participantModule as unknown as {
  isEventParticipant: (eventFact: unknown, userId: string) => boolean;
};

const TEAM = {
  id: "team000000001",
  name: "Les Copains",
  members: ["m"],
  owners: ["o"],
};

const RAW_LOAN = {
  id: "loan000000001",
  status: "accepted",
  startDate: "2027-01-10 00:00:00.000Z",
  endDate: "2027-01-12 00:00:00.000Z",
  expectedReturnDate: "",
  materiels: [
    {
      materielId: "mat1",
      materielName: "Ballon",
      quantity: 2,
      lostQuantity: 1,
      brokenQuantity: 0,
      extraInternal: "dropped",
    },
  ],
  notes: "Note",
  returnNotes: "",
  returnedAt: "",
  completedAt: "",
  completedByName: "",
  modifications: [
    {
      entryId: "e1",
      at: "2027-01-01T10:00:00Z",
      actorId: "secret",
      actorName: "Alice",
      action: "amended",
    },
  ],
  ownerId: "secret-team",
  borrowerUser: "secret-user",
  created: "2027-01-01 09:00:00.000Z",
  updated: "2027-01-01 10:00:00.000Z",
};

describe("borrower-space — validatePayload", () => {
  it("exige un teamId non vide et le normalise", () => {
    expect(mod.validatePayload({ teamId: " team1 " })).toEqual({
      ok: true,
      teamId: "team1",
    });
    for (const body of [
      {},
      { teamId: "" },
      { teamId: "   " },
      null,
      { teamId: 3 },
    ]) {
      const result = mod.validatePayload(body);
      expect(result.ok).toBe(false);
      expect(result.message).toBe(mod.MESSAGES.teamIdRequired);
    }
  });

  it("renvoie excludeLoanId trimé s'il est une chaîne non vide, l'omet sinon", () => {
    expect(
      mod.validatePayload({ teamId: "team1", excludeLoanId: " loan1 " }),
    ).toEqual({ ok: true, teamId: "team1", excludeLoanId: "loan1" });
    for (const bad of ["", "   ", 42, null, { id: "x" }]) {
      const result = mod.validatePayload({
        teamId: "team1",
        excludeLoanId: bad,
      });
      expect(result).toEqual({ ok: true, teamId: "team1" });
      expect(result).not.toHaveProperty("excludeLoanId");
    }
    expect(mod.validatePayload({ teamId: "team1" })).not.toHaveProperty(
      "excludeLoanId",
    );
  });
});

describe("borrower-space — resolveExcludedLoanId", () => {
  it("n'honore que le prêt de l'équipe appartenant à l'appelant", () => {
    expect(
      mod.resolveExcludedLoanId(
        { id: "loan1", ownerId: "team1", borrowerUser: "u1" },
        "team1",
        "u1",
      ),
    ).toBe("loan1");
  });

  it("prêt étranger, appelant étranger, id inconnu ou malformé : aucune exclusion", () => {
    expect(
      mod.resolveExcludedLoanId(
        { id: "loan1", ownerId: "other-team", borrowerUser: "u1" },
        "team1",
        "u1",
      ),
    ).toBe("");
    expect(
      mod.resolveExcludedLoanId(
        { id: "loan1", ownerId: "team1", borrowerUser: "other-user" },
        "team1",
        "u1",
      ),
    ).toBe("");
    expect(mod.resolveExcludedLoanId(null, "team1", "u1")).toBe("");
    expect(
      mod.resolveExcludedLoanId(
        { id: "loan1", ownerId: "", borrowerUser: "u1" },
        "team1",
        "u1",
      ),
    ).toBe("");
    expect(
      mod.resolveExcludedLoanId(
        { ownerId: "team1", borrowerUser: "u1" },
        "team1",
        "u1",
      ),
    ).toBe("");
    expect(
      mod.resolveExcludedLoanId(
        { id: "loan1", ownerId: "team1", borrowerUser: "u1" },
        "",
        "u1",
      ),
    ).toBe("");
  });
});

describe("borrower-space — resolveStatus", () => {
  it("membre ou owner de l'équipe → member, même avec une ligne", () => {
    expect(
      mod.resolveStatus({ userId: "m", team: TEAM, borrowerStatus: "active" }),
    ).toBe("member");
    expect(
      mod.resolveStatus({ userId: "o", team: TEAM, borrowerStatus: "" }),
    ).toBe("member");
  });

  it("ligne active → active, ligne révoquée → revoked, sinon none", () => {
    expect(
      mod.resolveStatus({ userId: "u", team: TEAM, borrowerStatus: "active" }),
    ).toBe("active");
    expect(
      mod.resolveStatus({ userId: "u", team: TEAM, borrowerStatus: "revoked" }),
    ).toBe("revoked");
    expect(
      mod.resolveStatus({ userId: "u", team: TEAM, borrowerStatus: "" }),
    ).toBe("none");
    expect(
      mod.resolveStatus({ userId: "u", team: TEAM, borrowerStatus: "inconnu" }),
    ).toBe("none");
  });
});

describe("borrower-space — projection minimale des prêts", () => {
  it("ne dresse que les champs minimaux, sans actorId ni entryId", () => {
    const projected = mod.projectLoan(RAW_LOAN);
    expect(projected).toEqual({
      id: "loan000000001",
      status: "accepted",
      startDate: "2027-01-10 00:00:00.000Z",
      endDate: "2027-01-12 00:00:00.000Z",
      expectedReturnDate: "",
      eventId: "",
      eventName: "",
      materiels: [
        {
          materielId: "mat1",
          materielName: "Ballon",
          quantity: 2,
          lostQuantity: 1,
          brokenQuantity: 0,
        },
      ],
      notes: "Note",
      returnNotes: "",
      returnedAt: "",
      completedAt: "",
      completedByName: "",
      modifications: [
        { at: "2027-01-01T10:00:00Z", actorName: "Alice", action: "amended" },
      ],
    });
    expect(JSON.stringify(projected)).not.toContain("actorId");
    expect(JSON.stringify(projected)).not.toContain("entryId");
    expect(JSON.stringify(projected)).not.toContain("secret");
  });

  it("tolère les champs JSON en chaîne, absents ou malformés", () => {
    const projected = mod.projectLoan({
      id: "loan2",
      status: "asked",
      materiels: JSON.stringify([
        { materielId: "m", materielName: "Tente", quantity: 1 },
      ]),
      modifications: "not json",
    });
    expect(projected.materiels).toEqual([
      {
        materielId: "m",
        materielName: "Tente",
        quantity: 1,
        lostQuantity: 0,
        brokenQuantity: 0,
      },
    ]);
    expect(projected.modifications).toEqual([]);
    expect(projected.notes).toBe("");
  });

  it("projette eventId et eventName, chaînes vides si absent", () => {
    const linked = mod.projectLoan({
      ...RAW_LOAN,
      eventId: "event00000001",
      eventName: "Fête du village",
    });
    expect(linked.eventId).toBe("event00000001");
    expect(linked.eventName).toBe("Fête du village");
    const missing = mod.projectLoan({ id: "loan3" });
    expect(missing.eventId).toBe("");
    expect(missing.eventName).toBe("");
    const malformed = mod.projectLoan({
      id: "loan4",
      eventId: 42,
      eventName: null,
    });
    expect(malformed.eventId).toBe("");
    expect(malformed.eventName).toBe("");
  });

  it("projectLoans projette chaque entrée et accepte l'absence", () => {
    expect(mod.projectLoans([RAW_LOAN]).map((l: any) => l.id)).toEqual([
      "loan000000001",
    ]);
    expect(mod.projectLoans([])).toEqual([]);
  });
});

describe("borrower-space — projectEvents", () => {
  const TODAY = "2026-12-26";
  const EVENTS = [
    {
      id: "ev_created",
      name: "Créé",
      dateStart: "2026-12-26 00:00:00.000Z",
      dateEnd: "2026-12-28 00:00:00.000Z",
      status: "confirmed",
      createdBy: "u1",
      guestUsers: [],
      teamsMembers: [],
    },
    {
      id: "ev_guest",
      name: "Invité",
      dateStart: "2026-12-20 00:00:00.000Z",
      dateEnd: "2026-12-26 00:00:00.000Z",
      status: "proposition",
      createdBy: "other",
      guestUsers: ["u1"],
      teamsMembers: [],
    },
    {
      id: "ev_team",
      name: "Équipe",
      dateStart: "2027-01-01 00:00:00.000Z",
      dateEnd: "",
      status: "confirmed",
      createdBy: "other",
      guestUsers: [],
      teamsMembers: ["x", "u1"],
    },
    {
      id: "ev_past",
      name: "Passé",
      dateStart: "2026-12-01 00:00:00.000Z",
      dateEnd: "2026-12-25 00:00:00.000Z",
      status: "confirmed",
      createdBy: "u1",
      guestUsers: [],
      teamsMembers: [],
    },
    {
      id: "ev_canceled",
      name: "Annulé",
      dateStart: "2026-12-26 00:00:00.000Z",
      dateEnd: "2026-12-28 00:00:00.000Z",
      status: "canceled",
      createdBy: "u1",
      guestUsers: [],
      teamsMembers: [],
    },
    {
      id: "ev_archive",
      name: "Archivé",
      dateStart: "2026-12-26 00:00:00.000Z",
      dateEnd: "2026-12-28 00:00:00.000Z",
      status: "archive",
      createdBy: "u1",
      guestUsers: [],
      teamsMembers: [],
    },
    {
      id: "ev_other",
      name: "Autre",
      dateStart: "2026-12-26 00:00:00.000Z",
      dateEnd: "2026-12-28 00:00:00.000Z",
      status: "confirmed",
      createdBy: "other",
      guestUsers: ["someone"],
      teamsMembers: ["x"],
    },
  ];

  it("garde les événements où l'appelant participe, non canceled/archive, dateEnd absent ou ≥ today", () => {
    const result = mod.projectEvents(
      EVENTS,
      TODAY,
      "u1",
      participant.isEventParticipant,
    );
    expect(result.map((event) => event.id)).toEqual([
      "ev_created",
      "ev_guest",
      "ev_team",
    ]);
    expect(result[0]).toEqual({
      id: "ev_created",
      name: "Créé",
      dateStart: "2026-12-26 00:00:00.000Z",
      dateEnd: "2026-12-28 00:00:00.000Z",
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("status");
    expect(serialized).not.toContain("createdBy");
    expect(serialized).not.toContain("guestUsers");
    expect(serialized).not.toContain("teamsMembers");
  });

  it("isEventParticipant est injecté (prédicat personnalisé respecté)", () => {
    const seen: string[] = [];
    const stub = (fact: any, userId: string) => {
      seen.push(`${fact.createdBy}:${userId}`);
      return fact.createdBy === "other";
    };
    const result = mod.projectEvents(EVENTS, TODAY, "u1", stub);
    expect(result.map((event) => event.id)).toEqual([
      "ev_guest",
      "ev_team",
      "ev_other",
    ]);
    expect(seen.length).toBeGreaterThan(0);
    expect(() =>
      mod.projectEvents(EVENTS, TODAY, "u1", undefined as any),
    ).toThrow(/isEventParticipant/);
  });

  it("défensif : tableau absent, entrées malformées ou sans id ignorées", () => {
    expect(
      mod.projectEvents(null, TODAY, "u1", participant.isEventParticipant),
    ).toEqual([]);
    expect(
      mod.projectEvents(
        [null, 3, "x", { name: "Sans id" }, { id: "ok", createdBy: "u1" }],
        TODAY,
        "u1",
        participant.isEventParticipant,
      ),
    ).toEqual([{ id: "ok", name: "", dateStart: "", dateEnd: "" }]);
  });
});

describe("borrower-space — contactUrl", () => {
  it("n'est fourni que pour revoked avec page publiée et formulaire actif", () => {
    const page = {
      published: true,
      contactFormEnabled: true,
      slug: "cantine-du-port",
    };
    expect(mod.buildContactUrl("revoked", page)).toBe(
      "/cantines/cantine-du-port",
    );
    expect(mod.buildContactUrl("active", page)).toBe("");
    expect(mod.buildContactUrl("member", page)).toBe("");
    expect(mod.buildContactUrl("none", page)).toBe("");
    expect(mod.buildContactUrl("revoked", { ...page, published: false })).toBe(
      "",
    );
    expect(
      mod.buildContactUrl("revoked", { ...page, contactFormEnabled: false }),
    ).toBe("");
    expect(mod.buildContactUrl("revoked", { ...page, slug: "" })).toBe("");
    expect(mod.buildContactUrl("revoked", null)).toBe("");
  });
});

describe("borrower-space — buildSpaceResponse", () => {
  it("none : ni équipe, ni réglages, ni prêts — aucune fuite du nom", () => {
    const response = mod.buildSpaceResponse({
      status: "none",
      team: TEAM,
      settings: { allowBorrowerReturn: true },
      loans: [RAW_LOAN],
      teamPage: { published: true, contactFormEnabled: true, slug: "cantine" },
    });
    expect(response).toEqual({ status: "none", contactUrl: "" });
    expect(response).not.toHaveProperty("team");
    expect(response).not.toHaveProperty("settings");
    expect(response).not.toHaveProperty("loans");
  });

  it("member : équipe présente, sans réglages ni prêts", () => {
    const response = mod.buildSpaceResponse({
      status: "member",
      team: TEAM,
      settings: { allowBorrowerReturn: true },
      loans: [RAW_LOAN],
    });
    expect(response).toEqual({
      status: "member",
      team: { id: TEAM.id, name: TEAM.name },
      contactUrl: "",
    });
    expect(response).not.toHaveProperty("settings");
    expect(response).not.toHaveProperty("loans");
    expect(response).not.toHaveProperty("events");
  });

  it("active : settings (défaut faux sans ligne) et loans présents, contactUrl vide", () => {
    const response = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      settings: null,
      loans: [RAW_LOAN],
      events: [{ id: "ev1", name: "Fête", dateStart: "s", dateEnd: "e" }],
      teamPage: { published: true, contactFormEnabled: true, slug: "cantine" },
    });
    expect(response).toMatchObject({
      status: "active",
      team: { id: TEAM.id, name: TEAM.name },
      settings: { allowBorrowerReturn: false },
      contactUrl: "",
    });
    expect((response as any).loans).toHaveLength(1);
    expect((response as any).events).toEqual([
      { id: "ev1", name: "Fête", dateStart: "s", dateEnd: "e" },
    ]);
  });

  it("active : events toujours présent (tableau, éventuellement vide)", () => {
    const withoutEvents = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      settings: { allowBorrowerReturn: false },
      loans: [],
    });
    expect(withoutEvents).toHaveProperty("events");
    expect((withoutEvents as any).events).toEqual([]);

    const nullEvents = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      events: null,
    });
    expect((nullEvents as any).events).toEqual([]);

    const malformedEvents = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      events: "pas un tableau",
    });
    expect((malformedEvents as any).events).toEqual([]);
  });

  it("active : events projeté défensivement (aucune fuite de fait interne)", () => {
    const response = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      events: [
        null,
        3,
        { name: "Sans id" },
        {
          id: "ev1",
          name: "Fête",
          dateStart: "2026-12-26 00:00:00.000Z",
          dateEnd: "2026-12-27 00:00:00.000Z",
          status: "confirmed",
          createdBy: "secret",
          guestUsers: ["secret"],
          teamsMembers: ["secret"],
        },
      ],
    });
    expect((response as any).events).toEqual([
      {
        id: "ev1",
        name: "Fête",
        dateStart: "2026-12-26 00:00:00.000Z",
        dateEnd: "2026-12-27 00:00:00.000Z",
      },
    ]);
    expect(JSON.stringify((response as any).events)).not.toContain("secret");
  });

  it("revoked : pas de clé events même si fournie", () => {
    const response = mod.buildSpaceResponse({
      status: "revoked",
      team: TEAM,
      loans: [RAW_LOAN],
      events: [{ id: "ev1", name: "Fête", dateStart: "s", dateEnd: "e" }],
    });
    expect(response).not.toHaveProperty("events");
  });

  it("revoked : réglages lus, prêts projetés, contactUrl calculé", () => {
    const response = mod.buildSpaceResponse({
      status: "revoked",
      team: TEAM,
      settings: { allowBorrowerReturn: true },
      loans: [RAW_LOAN],
      teamPage: { published: true, contactFormEnabled: true, slug: "cantine" },
    });
    expect(response).toMatchObject({
      status: "revoked",
      settings: { allowBorrowerReturn: true },
      contactUrl: "/cantines/cantine",
    });
    expect((response as any).loans).toHaveLength(1);
  });

  it("active avec période valide : catalogue projeté en {id, name, available} seulement, filtré > 0", () => {
    const response = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      settings: { allowBorrowerReturn: false },
      loans: [],
      catalogue: [
        {
          id: "mat1",
          name: "Ballon",
          available: 8,
          quantity: 10,
          repairQuantity: 0,
          type: "other",
        },
        { id: "mat2", name: "Casse", available: 0, quantity: 1 },
        { id: "mat3", name: "Négatif", available: -2 },
        { id: "", name: "Sans id", available: 3 },
      ],
    });
    expect((response as any).catalogue).toEqual([
      { id: "mat1", name: "Ballon", available: 8 },
    ]);
    const catalogueText = JSON.stringify((response as any).catalogue);
    expect(catalogueText).not.toContain("quantity");
    expect(catalogueText).not.toContain("repairQuantity");
    expect(catalogueText).not.toContain("type");
  });

  it("catalogue absent sans période calculée, ou hors statut active", () => {
    const withoutPeriod = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      settings: { allowBorrowerReturn: false },
      loans: [],
    });
    expect(withoutPeriod).not.toHaveProperty("catalogue");

    const nullCatalogue = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      catalogue: null,
    });
    expect(nullCatalogue).not.toHaveProperty("catalogue");

    for (const status of ["member", "revoked", "none"]) {
      const response = mod.buildSpaceResponse({
        status,
        team: TEAM,
        settings: { allowBorrowerReturn: false },
        loans: [],
        teamPage: {
          published: true,
          contactFormEnabled: true,
          slug: "cantine",
        },
        catalogue: [{ id: "mat1", name: "Ballon", available: 8 }],
      });
      expect(response).not.toHaveProperty("catalogue");
    }
  });

  it("projectCatalogue défensif : tableau vide ou malformé", () => {
    expect(mod.projectCatalogue(undefined)).toEqual([]);
    expect(mod.projectCatalogue("pas un tableau")).toEqual([]);
    expect(mod.projectCatalogue([null, 3, { id: "x" }])).toEqual([]);
  });
});
