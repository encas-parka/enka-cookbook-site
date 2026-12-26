/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-borrowers-space` — contrat de la couche d'accès de l'Espace emprunteur
 * (hors sync).
 *
 * Faux client PocketBase : aucun réseau. Contrats : appels aux routes
 * `borrower-join` / `borrower-space` avec body exact, session requise avant
 * réseau, erreurs typées (validation, 404), normalisation défensive des
 * réponses (aucune fuite de `teamId` sur `invalid_token`, `none` sans équipe,
 * projection sans `actorId`, `contactUrl` seulement pour `revoked`, défaut
 * `allowBorrowerReturn` faux).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  currentFakePb,
  type FakePocketBase,
} from "../../stores/__tests__/harness/stub-pb";
import { todayInputDate } from "$lib/utils/date-helpers";
import { getLoanPhase } from "$lib/utils/loan-lifecycle";
import {
  BORROWER_JOIN_ROUTE,
  BORROWER_LOAN_CANCEL_ROUTE,
  BORROWER_LOAN_COLLECTION,
  BORROWER_LOAN_RETURN_ROUTE,
  BORROWER_LOAN_UPDATE_ROUTE,
  BORROWER_SPACE_ROUTE,
  BorrowerSpaceAuthRequiredError,
  BorrowerSpaceNotFoundError,
  BorrowerSpaceValidationError,
  cancelBorrowerLoan,
  createBorrowerLoanRequest,
  getBorrowerSpace,
  joinBorrowerByLink,
  normalizeBorrowerJoinResponse,
  normalizeBorrowerSpaceCatalogue,
  normalizeBorrowerSpaceEvents,
  normalizeBorrowerSpaceLoan,
  normalizeBorrowerSpaceResponse,
  returnBorrowerLoan,
  updateBorrowerLoan,
} from "$lib/services/pb-borrowers-space";

const TEAM_ID = "t123team0000001";
const USER_ID = "t12user00000001";

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

function signOut(): void {
  const fake = currentFakePb();
  fake.authStore.token = "";
  fake.authStore.isValid = false;
  fake.authStore.record = null;
}

function interceptSend(
  fake: FakePocketBase,
  handler: (
    path: string,
    options?: { method?: string; body?: unknown },
  ) => unknown,
) {
  const sent: Array<{
    path: string;
    options?: { method?: string; body?: unknown };
  }> = [];
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    sent.push({ path, options });
    return handler(path, options) as never;
  });
  return sent;
}

function loanPayload(overrides: Record<string, unknown> = {}) {
  return {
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
        internal: "drop",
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
        actorId: "secret-actor",
        actorName: "Alice",
        action: "amended",
      },
    ],
    ownerId: "secret-team",
    borrowerUser: "secret-user",
    ...overrides,
  };
}

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  signIn();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("pb-borrowers-space — join", () => {
  it("poste le jeton sur la route et renvoie l'issue avec l'équipe", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      result: "joined",
      teamId: TEAM_ID,
      teamName: "Les Copains",
    }));

    const response = await joinBorrowerByLink("jeton-secret");

    expect(sent).toEqual([
      {
        path: BORROWER_JOIN_ROUTE,
        options: { method: "POST", body: { token: "jeton-secret" } },
      },
    ]);
    expect(response).toEqual({
      result: "joined",
      teamId: TEAM_ID,
      teamName: "Les Copains",
    });
  });

  it("invalid_token ne porte jamais teamId/teamName, même si le serveur en envoie", () => {
    expect(
      normalizeBorrowerJoinResponse({
        result: "invalid_token",
        teamId: TEAM_ID,
        teamName: "Fuite",
      }),
    ).toEqual({ result: "invalid_token" });
    expect(normalizeBorrowerJoinResponse({ result: "unknown" })).toEqual({
      result: "invalid_token",
    });
  });

  it("exige une session avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({ result: "joined" }));
    signOut();
    await expect(joinBorrowerByLink("jeton")).rejects.toBeInstanceOf(
      BorrowerSpaceAuthRequiredError,
    );
    expect(sent).toEqual([]);
  });
});

describe("pb-borrowers-space — lecture", () => {
  it("poste teamId et clientToday (défaut : jour local) puis projette", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: false },
      loans: [loanPayload()],
      contactUrl: "/cantines/ne-doit-pas-rester",
    }));

    const space = await getBorrowerSpace(TEAM_ID);

    expect(sent).toEqual([
      {
        path: BORROWER_SPACE_ROUTE,
        options: {
          method: "POST",
          body: { teamId: TEAM_ID, clientToday: todayInputDate() },
        },
      },
    ]);
    expect(space).toEqual({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: false },
      loans: [
        {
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
            {
              at: "2027-01-01T10:00:00Z",
              actorName: "Alice",
              action: "amended",
            },
          ],
        },
      ],
      contactUrl: "",
    });
  });

  it("transmet clientToday et la période quand fournis", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      status: "none",
      contactUrl: "",
    }));

    await getBorrowerSpace(TEAM_ID, {
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
    });

    expect(sent[0]?.options?.body).toEqual({
      teamId: TEAM_ID,
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
    });
  });

  it("transmet excludeLoanId quand fourni, l'omet sinon", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: false },
      loans: [],
      events: [],
      catalogue: [],
      contactUrl: "",
    }));

    await getBorrowerSpace(TEAM_ID, {
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
      excludeLoanId: "loan000000001",
    });
    await getBorrowerSpace(TEAM_ID, {
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
    });

    expect(sent[0]?.options?.body).toEqual({
      teamId: TEAM_ID,
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
      excludeLoanId: "loan000000001",
    });
    expect(sent[1]?.options?.body).toEqual({
      teamId: TEAM_ID,
      clientToday: "2026-12-25",
      startDate: "2026-12-27",
      endDate: "2026-12-29",
    });
    expect(sent[1]?.options?.body).not.toHaveProperty("excludeLoanId");
  });

  it("équipe inconnue : 404 converti en BorrowerSpaceNotFoundError", async () => {
    const fake = currentFakePb();
    interceptSend(fake, () => {
      throw Object.assign(new Error("Not found"), { status: 404 });
    });
    await expect(getBorrowerSpace(TEAM_ID)).rejects.toBeInstanceOf(
      BorrowerSpaceNotFoundError,
    );
  });

  it("exige une session et un teamId non vide avant réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({ status: "none" }));
    await expect(getBorrowerSpace("   ")).rejects.toBeInstanceOf(
      BorrowerSpaceValidationError,
    );
    signOut();
    await expect(getBorrowerSpace(TEAM_ID)).rejects.toBeInstanceOf(
      BorrowerSpaceAuthRequiredError,
    );
    expect(sent).toEqual([]);
  });
});

describe("pb-borrowers-space — normalisation défensive", () => {
  it("none : ni équipe, ni réglages, ni prêts même si le serveur en envoie", () => {
    expect(
      normalizeBorrowerSpaceResponse({
        status: "none",
        team: { id: TEAM_ID, name: "Fuite" },
        settings: { allowBorrowerReturn: true },
        loans: [loanPayload()],
        contactUrl: "/cantines/team",
      }),
    ).toEqual({ status: "none", contactUrl: "" });
  });

  it("member : équipe seule, sans réglages ni prêts", () => {
    expect(
      normalizeBorrowerSpaceResponse({
        status: "member",
        team: { id: TEAM_ID, name: "Les Copains" },
        settings: { allowBorrowerReturn: true },
        loans: [loanPayload()],
      }),
    ).toEqual({
      status: "member",
      team: { id: TEAM_ID, name: "Les Copains" },
      contactUrl: "",
    });
  });

  it("revoked : contactUrl conservé, réglages et prêts projetés", () => {
    const space = normalizeBorrowerSpaceResponse({
      status: "revoked",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: true },
      loans: [loanPayload()],
      contactUrl: "/cantines/les-copains",
    });
    expect(space).toMatchObject({
      status: "revoked",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: true },
      contactUrl: "/cantines/les-copains",
    });
    expect(space.loans).toHaveLength(1);
  });

  it("active sans réglages ni prêts : défaut false et liste vide", () => {
    expect(
      normalizeBorrowerSpaceResponse({
        status: "active",
        team: { id: TEAM_ID, name: "Les Copains" },
      }),
    ).toEqual({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      settings: { allowBorrowerReturn: false },
      loans: [],
      contactUrl: "",
    });
  });

  it("projette un prêt sans actorId ni champs internes", () => {
    const projected = normalizeBorrowerSpaceLoan(loanPayload());
    expect(projected.materiels).toEqual([
      {
        materielId: "mat1",
        materielName: "Ballon",
        quantity: 2,
        lostQuantity: 1,
        brokenQuantity: 0,
      },
    ]);
    expect(projected.modifications).toEqual([
      { at: "2027-01-01T10:00:00Z", actorName: "Alice", action: "amended" },
    ]);
    expect(JSON.stringify(projected)).not.toContain("secret");
    expect(JSON.stringify(projected)).not.toContain("drop");
  });

  it("événement lié d'un prêt : chaînes conservées, sinon chaînes vides", () => {
    const linked = normalizeBorrowerSpaceLoan(
      loanPayload({ eventId: "evt1", eventName: "Fête du port" }),
    );
    expect(linked.eventId).toBe("evt1");
    expect(linked.eventName).toBe("Fête du port");

    for (const bad of [
      {},
      { eventId: 42, eventName: { name: "x" } },
      { eventId: null, eventName: false },
    ]) {
      const normalized = normalizeBorrowerSpaceLoan(loanPayload(bad));
      expect(normalized.eventId).toBe("");
      expect(normalized.eventName).toBe("");
    }
  });

  it("events : normalisés en {id, name, dateStart, dateEnd}, ids non vides et chaînes seulement", () => {
    expect(
      normalizeBorrowerSpaceEvents([
        {
          id: "evt1",
          name: "Fête",
          dateStart: "2027-01-10 00:00:00.000Z",
          dateEnd: "2027-01-12 00:00:00.000Z",
          status: "confirmed",
          createdBy: "secret",
        },
        { id: "", name: "Sans id" },
        { id: 42, name: "Id numérique" },
        null,
        "pas un objet",
        { id: "evt2", name: { fuite: true }, dateStart: 12, dateEnd: null },
      ]),
    ).toEqual([
      {
        id: "evt1",
        name: "Fête",
        dateStart: "2027-01-10 00:00:00.000Z",
        dateEnd: "2027-01-12 00:00:00.000Z",
      },
      { id: "evt2", name: "", dateStart: "", dateEnd: "" },
    ]);
    expect(normalizeBorrowerSpaceEvents(undefined)).toBeUndefined();
    expect(normalizeBorrowerSpaceEvents("pas un tableau")).toEqual([]);
  });

  it("events : retenus pour active seulement, absents de la réponse → clé absente", () => {
    const active = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      events: [
        {
          id: "evt1",
          name: "Fête",
          dateStart: "2027-01-10 00:00:00.000Z",
          dateEnd: "2027-01-12 00:00:00.000Z",
        },
      ],
    });
    expect(active.events).toEqual([
      {
        id: "evt1",
        name: "Fête",
        dateStart: "2027-01-10 00:00:00.000Z",
        dateEnd: "2027-01-12 00:00:00.000Z",
      },
    ]);

    const withoutEvents = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
    });
    expect(withoutEvents).not.toHaveProperty("events");

    const emptyEvents = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      events: [],
    });
    expect(emptyEvents.events).toEqual([]);

    const revoked = normalizeBorrowerSpaceResponse({
      status: "revoked",
      team: { id: TEAM_ID, name: "Les Copains" },
      events: [{ id: "evt1", name: "Fuite" }],
    });
    expect(revoked).not.toHaveProperty("events");

    const member = normalizeBorrowerSpaceResponse({
      status: "member",
      team: { id: TEAM_ID, name: "Les Copains" },
      events: [{ id: "evt1", name: "Fuite" }],
    });
    expect(member).not.toHaveProperty("events");

    const none = normalizeBorrowerSpaceResponse({
      status: "none",
      events: [{ id: "evt1", name: "Fuite" }],
    });
    expect(none).not.toHaveProperty("events");
  });

  it("statut de prêt hors union ou absent → chaîne vide, phase traitée comme asked", () => {
    expect(
      normalizeBorrowerSpaceLoan(loanPayload({ status: "__weird__" })).status,
    ).toBe("");
    expect(normalizeBorrowerSpaceLoan(loanPayload({ status: 42 })).status).toBe(
      "",
    );
    expect(normalizeBorrowerSpaceLoan({}).status).toBe("");

    const normalized = normalizeBorrowerSpaceLoan(
      loanPayload({ status: "__weird__" }),
    );
    expect(
      getLoanPhase({
        id: normalized.id,
        status: normalized.status,
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        expectedReturnDate: normalized.expectedReturnDate,
        returnedAt: normalized.returnedAt,
      }),
    ).toBe("asked");
  });

  it("statut inconnu → none (aucune fuite)", () => {
    expect(
      normalizeBorrowerSpaceResponse({
        status: "weird",
        team: { id: TEAM_ID, name: "Fuite" },
      }),
    ).toEqual({ status: "none", contactUrl: "" });
  });

  it("catalogue : présent pour active seulement, champs {id, name, available} filtrés > 0", () => {
    const space = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      catalogue: [
        {
          id: "mat1",
          name: "Ballon",
          available: 3,
          quantity: 10,
          repairQuantity: 1,
          type: "other",
        },
        { id: "mat2", name: "Casse", available: 0 },
        { id: "mat3", name: "Négatif", available: -1 },
        { id: "", name: "Sans id", available: 2 },
      ],
    });
    expect(space.catalogue).toEqual([
      { id: "mat1", name: "Ballon", available: 3 },
    ]);
    expect(JSON.stringify(space.catalogue)).not.toContain("quantity");
    expect(JSON.stringify(space.catalogue)).not.toContain("repairQuantity");
    expect(JSON.stringify(space.catalogue)).not.toContain("type");
  });

  it("catalogue : clé absente sans période, tableau vide conservé, ignoré hors active", () => {
    const withoutPeriod = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
    });
    expect(withoutPeriod).not.toHaveProperty("catalogue");

    const emptyPeriod = normalizeBorrowerSpaceResponse({
      status: "active",
      team: { id: TEAM_ID, name: "Les Copains" },
      catalogue: [],
    });
    expect(emptyPeriod.catalogue).toEqual([]);

    const revoked = normalizeBorrowerSpaceResponse({
      status: "revoked",
      team: { id: TEAM_ID, name: "Les Copains" },
      catalogue: [{ id: "mat1", name: "Ballon", available: 3 }],
    });
    expect(revoked).not.toHaveProperty("catalogue");

    expect(normalizeBorrowerSpaceCatalogue(undefined)).toBeUndefined();
    expect(normalizeBorrowerSpaceCatalogue("pas un tableau")).toEqual([]);
  });
});

describe("pb-borrowers-space — dépôt de la Demande d'emprunt", () => {
  function interceptLoanCreate(fake: FakePocketBase) {
    const calls: Array<{
      collection: string;
      data: Record<string, unknown>;
      options?: unknown;
    }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const collection = original(name);
      if (name === BORROWER_LOAN_COLLECTION) {
        const originalCreate = collection.create.bind(collection);
        collection.create = (async (
          data: Record<string, unknown>,
          options?: unknown,
        ) => {
          calls.push({ collection: name, data, options });
          return originalCreate(data);
        }) as typeof collection.create;
      }
      return collection;
    });
    return calls;
  }

  const REQUEST = {
    startDate: "2099-01-10",
    endDate: "2099-01-12",
    materiels: [{ materielId: "mat1", quantity: 2 }],
    notes: "  Merci pour le prêt  ",
  };

  it("crée un prêt asked sur l'endpoint collection, sans événement ni store de sync", async () => {
    const fake = currentFakePb();
    const calls = interceptLoanCreate(fake);

    const created = await createBorrowerLoanRequest(TEAM_ID, REQUEST);

    expect(calls).toEqual([
      {
        collection: BORROWER_LOAN_COLLECTION,
        data: {
          ownerId: TEAM_ID,
          status: "asked",
          startDate: "2099-01-10",
          endDate: "2099-01-12",
          materiels: [{ materielId: "mat1", quantity: 2 }],
          notes: "Merci pour le prêt",
        },
        options: { requestKey: null },
      },
    ]);
    expect(JSON.stringify(calls[0]?.data)).not.toContain("event");
    expect(calls[0]?.data).not.toHaveProperty("eventId");
    expect(created).toMatchObject({
      status: "asked",
      startDate: "2099-01-10",
      endDate: "2099-01-12",
      materiels: [
        {
          materielId: "mat1",
          materielName: "",
          quantity: 2,
          lostQuantity: 0,
          brokenQuantity: 0,
        },
      ],
      notes: "Merci pour le prêt",
    });
  });

  it("crée un prêt avec événement lié : eventId trimé et inclus dans le payload", async () => {
    const fake = currentFakePb();
    const calls = interceptLoanCreate(fake);

    await createBorrowerLoanRequest(TEAM_ID, {
      ...REQUEST,
      eventId: " evt1 ",
    });

    expect(calls[0]?.data).toMatchObject({ eventId: "evt1" });
  });

  it("eventId vide ou blanc : omis du payload de création", async () => {
    const fake = currentFakePb();
    const calls = interceptLoanCreate(fake);

    await createBorrowerLoanRequest(TEAM_ID, { ...REQUEST, eventId: "   " });

    expect(calls[0]?.data).not.toHaveProperty("eventId");
  });

  it("exige une session et un teamId avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const calls = interceptLoanCreate(fake);

    await expect(
      createBorrowerLoanRequest("   ", REQUEST),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);
    signOut();
    await expect(
      createBorrowerLoanRequest(TEAM_ID, REQUEST),
    ).rejects.toBeInstanceOf(BorrowerSpaceAuthRequiredError);
    expect(calls).toEqual([]);
  });
});

describe("pb-borrowers-space — édition et annulation d'un prêt", () => {
  it("update : poste les seuls champs fournis avec entryId et clientToday", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      ...loanPayload({ notes: "Note modifiée" }),
      internal: "drop",
    }));

    const updated = await updateBorrowerLoan(" loan000000001 ", {
      entryId: " entry-1 ",
      endDate: "2027-01-15",
      materiels: [{ materielId: " mat1 ", quantity: 2 }],
      notes: "  Note modifiée  ",
    });

    expect(sent).toEqual([
      {
        path: BORROWER_LOAN_UPDATE_ROUTE,
        options: {
          method: "POST",
          body: {
            loanId: "loan000000001",
            clientToday: todayInputDate(),
            entryId: "entry-1",
            endDate: "2027-01-15",
            notes: "Note modifiée",
            materiels: [{ materielId: "mat1", quantity: 2 }],
          },
        },
      },
    ]);
    expect(JSON.stringify(sent[0]?.options?.body)).not.toContain("startDate");
    expect(sent[0]?.options?.body).not.toHaveProperty("eventId");
    expect(updated.notes).toBe("Note modifiée");
    expect(JSON.stringify(updated)).not.toContain("secret");
  });

  it("update : eventId transmis quand fourni, vide pour détachement, absent sinon", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => loanPayload());

    await updateBorrowerLoan("loan000000001", {
      entryId: "entry-3",
      eventId: " evt-2 ",
    });
    await updateBorrowerLoan("loan000000001", {
      entryId: "entry-4",
      eventId: "",
    });
    await updateBorrowerLoan("loan000000001", {
      entryId: "entry-5",
      notes: "sans événement",
    });

    expect(sent[0]?.options?.body).toMatchObject({ eventId: "evt-2" });
    expect(sent[1]?.options?.body).toMatchObject({ eventId: "" });
    expect(sent[2]?.options?.body).not.toHaveProperty("eventId");
  });

  it("update : clientToday explicite et notes vidées transmises", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => loanPayload({ notes: "" }));

    await updateBorrowerLoan("loan000000001", {
      entryId: "entry-2",
      clientToday: "2026-12-25",
      notes: "",
    });

    expect(sent[0]?.options?.body).toEqual({
      loanId: "loan000000001",
      clientToday: "2026-12-25",
      entryId: "entry-2",
      notes: "",
    });
  });

  it("cancel : poste loanId, clientToday et entryId, projette la réponse", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      ...loanPayload({ status: "canceled" }),
      internal: "drop",
    }));

    const canceled = await cancelBorrowerLoan("loan000000001", {
      entryId: "cancel-1",
    });

    expect(sent).toEqual([
      {
        path: BORROWER_LOAN_CANCEL_ROUTE,
        options: {
          method: "POST",
          body: {
            loanId: "loan000000001",
            clientToday: todayInputDate(),
            entryId: "cancel-1",
          },
        },
      },
    ]);
    expect(canceled.status).toBe("canceled");
    expect(JSON.stringify(canceled)).not.toContain("secret");
  });

  it("valide loanId et entryId et exige une session avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => loanPayload());

    await expect(
      updateBorrowerLoan("   ", { entryId: "entry-1", notes: "x" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);
    await expect(
      updateBorrowerLoan("loan000000001", { entryId: "   ", notes: "x" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);
    await expect(
      cancelBorrowerLoan("   ", { entryId: "cancel-1" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);
    await expect(
      cancelBorrowerLoan("loan000000001", { entryId: "" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);

    signOut();
    await expect(
      updateBorrowerLoan("loan000000001", { entryId: "entry-1", notes: "x" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceAuthRequiredError);
    await expect(
      cancelBorrowerLoan("loan000000001", { entryId: "cancel-1" }),
    ).rejects.toBeInstanceOf(BorrowerSpaceAuthRequiredError);
    expect(sent).toEqual([]);
  });

  it("propage le refus serveur (message métier conservé par l'appelant)", async () => {
    const fake = currentFakePb();
    const serverMessage = "Prêt déjà clos.";
    interceptSend(fake, () => {
      throw Object.assign(new Error("Bad Request"), {
        status: 400,
        response: { code: 400, message: serverMessage, data: {} },
      });
    });

    await expect(
      cancelBorrowerLoan("loan000000001", { entryId: "cancel-1" }),
    ).rejects.toMatchObject({
      status: 400,
      response: { message: serverMessage },
    });
  });
});

describe("pb-borrowers-space — déclaration de retour", () => {
  it("poste loanId, entryId, déclarations bornées et note puis projette la réponse", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () => ({
      ...loanPayload({
        status: "completed",
        returnNotes: "Retour",
        returnedAt: "2027-01-13T10:00:00.000Z",
      }),
      internal: "drop",
    }));

    const returned = await returnBorrowerLoan(" loan000000001 ", {
      entryId: " return-1 ",
      items: [
        { materielId: " mat1 ", lostQuantity: 1, brokenQuantity: 1 },
        { materielId: "mat2" },
      ],
      returnNotes: "  Retour  ",
    });

    expect(sent).toEqual([
      {
        path: BORROWER_LOAN_RETURN_ROUTE,
        options: {
          method: "POST",
          body: {
            loanId: "loan000000001",
            clientToday: todayInputDate(),
            entryId: "return-1",
            return: [
              { materielId: "mat1", lostQuantity: 1, brokenQuantity: 1 },
              { materielId: "mat2", lostQuantity: 0, brokenQuantity: 0 },
            ],
            returnNotes: "Retour",
          },
        },
      },
    ]);
    expect(returned.status).toBe("completed");
    expect(JSON.stringify(returned)).not.toContain("secret");
    expect(JSON.stringify(returned)).not.toContain("drop");
  });

  it("clientToday explicite transmis", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () =>
      loanPayload({ status: "completed" }),
    );

    await returnBorrowerLoan("loan000000001", {
      entryId: "return-2",
      clientToday: "2026-12-25",
      items: [{ materielId: "mat1", lostQuantity: 0, brokenQuantity: 2 }],
    });

    expect(sent[0]?.options?.body).toEqual({
      loanId: "loan000000001",
      clientToday: "2026-12-25",
      entryId: "return-2",
      return: [{ materielId: "mat1", lostQuantity: 0, brokenQuantity: 2 }],
      returnNotes: "",
    });
  });

  it("valide loanId et entryId et exige une session avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, () =>
      loanPayload({ status: "completed" }),
    );
    const items = [{ materielId: "mat1", lostQuantity: 0 }];

    await expect(
      returnBorrowerLoan("   ", { entryId: "return-1", items }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);
    await expect(
      returnBorrowerLoan("loan000000001", { entryId: "   ", items }),
    ).rejects.toBeInstanceOf(BorrowerSpaceValidationError);

    signOut();
    await expect(
      returnBorrowerLoan("loan000000001", { entryId: "return-1", items }),
    ).rejects.toBeInstanceOf(BorrowerSpaceAuthRequiredError);
    expect(sent).toEqual([]);
  });
});
