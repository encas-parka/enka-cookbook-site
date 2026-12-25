/**
 * Projection de l'Espace emprunteur (`lib/borrower-space.js`) — logique pure
 * partagée avec le JSVM (`pocketbase/pb_hooks/borrower-space.pb.js`).
 * Le test importe le module réel chargé par `require()` dans le handler.
 */

import { describe, it, expect } from "vitest";

import * as spaceModule from "../../../../../pocketbase/pb_hooks/lib/borrower-space.js";

interface SpaceModule {
  MESSAGES: Record<string, string>;
  validatePayload: (body: unknown) => {
    ok: boolean;
    teamId?: string;
    message?: string;
  };
  resolveStatus: (facts: Record<string, unknown>) => string;
  projectLoan: (loan: Record<string, unknown>) => Record<string, unknown>;
  projectLoans: (loans: Array<Record<string, unknown>>) => Array<object>;
  projectCatalogue: (raw: unknown) => Array<Record<string, unknown>>;
  buildContactUrl: (status: string, page: unknown) => string;
  buildSpaceResponse: (
    facts: Record<string, unknown>,
  ) => Record<string, unknown>;
}

const mod = spaceModule as unknown as SpaceModule;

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

  it("projectLoans projette chaque entrée et accepte l'absence", () => {
    expect(mod.projectLoans([RAW_LOAN]).map((l: any) => l.id)).toEqual([
      "loan000000001",
    ]);
    expect(mod.projectLoans([])).toEqual([]);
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
  });

  it("active : settings (défaut faux sans ligne) et loans présents, contactUrl vide", () => {
    const response = mod.buildSpaceResponse({
      status: "active",
      team: TEAM,
      settings: null,
      loans: [RAW_LOAN],
      teamPage: { published: true, contactFormEnabled: true, slug: "cantine" },
    });
    expect(response).toMatchObject({
      status: "active",
      team: { id: TEAM.id, name: TEAM.name },
      settings: { allowBorrowerReturn: false },
      contactUrl: "",
    });
    expect((response as any).loans).toHaveLength(1);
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
