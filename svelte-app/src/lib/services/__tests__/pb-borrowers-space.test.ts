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
import {
  BORROWER_JOIN_ROUTE,
  BORROWER_SPACE_ROUTE,
  BorrowerSpaceAuthRequiredError,
  BorrowerSpaceNotFoundError,
  BorrowerSpaceValidationError,
  getBorrowerSpace,
  joinBorrowerByLink,
  normalizeBorrowerJoinResponse,
  normalizeBorrowerSpaceLoan,
  normalizeBorrowerSpaceResponse,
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

  it("statut inconnu → none (aucune fuite)", () => {
    expect(
      normalizeBorrowerSpaceResponse({
        status: "weird",
        team: { id: TEAM_ID, name: "Fuite" },
      }),
    ).toEqual({ status: "none", contactUrl: "" });
  });
});
