/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-borrowers-owner` — contrat de la couche d'accès owner aux réglages du
 * Lien emprunteur (hors sync).
 *
 * Faux client PocketBase : aucun réseau. Contrats : lecture filtrée par équipe
 * (`requestKey: null`, mapping défensif), écritures par la route serveur
 * `POST /api/enka/borrower-settings` (body exact par action), session requise,
 * validation avant réseau (update vide ou type invalide), normalisation de la
 * réponse.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  currentFakePb,
  pbDate,
  type FakePocketBase,
} from "../../stores/__tests__/harness/stub-pb";
import {
  BORROWER_SETTINGS_ROUTE,
  BorrowerSettingsAuthRequiredError,
  BorrowerSettingsValidationError,
  ensureBorrowerSettings,
  getBorrowerSettings,
  mapBorrowerSettingsRecord,
  normalizeBorrowerSettings,
  rotateBorrowerSettings,
  updateBorrowerSettings,
} from "$lib/services/pb-borrowers-owner";
import type { TeamBorrowerSettingsRecord } from "$lib/types/pb-generated";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";
const SETTINGS_ID = "t12sett00000001";
const TOKEN = "A".repeat(48);

function settingsRecord(
  overrides: Partial<TeamBorrowerSettingsRecord> = {},
): TeamBorrowerSettingsRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 25, 9)));
  return {
    id: SETTINGS_ID,
    collectionId: "pbc_team_borrower_settings",
    collectionName: "team_borrower_settings",
    created: now,
    updated: now,
    team: TEAM_ID,
    token: TOKEN,
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
    ...overrides,
  } as TeamBorrowerSettingsRecord;
}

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
  response: unknown = {
    teamId: TEAM_ID,
    token: TOKEN,
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
  },
) {
  const sent: Array<{
    path: string;
    options?: { method?: string; body?: unknown };
  }> = [];
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    sent.push({ path, options });
    return response as never;
  });
  return sent;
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

describe("pb-borrowers-owner — lecture", () => {
  it("lit les réglages de l'équipe et renvoie null si la ligne est absente", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [
      settingsRecord({
        token: "B".repeat(48),
        allowBorrowerReturn: true,
        rotatedAt: "2026-12-20 08:00:00.000Z",
      }),
      settingsRecord({
        id: "t12sett00000002",
        team: OTHER_TEAM_ID,
        token: "C".repeat(48),
      }),
    ]);

    const settings = await getBorrowerSettings(TEAM_ID);

    expect(settings).toEqual({
      teamId: TEAM_ID,
      token: "B".repeat(48),
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: "2026-12-20 08:00:00.000Z",
    });

    await expect(getBorrowerSettings("t123team0000999")).resolves.toBeNull();
  });

  it("mappe défensivement : booléens absents en false, rotatedAt absent en chaîne vide", () => {
    expect(
      mapBorrowerSettingsRecord(
        settingsRecord({
          linkEnabled: undefined,
          allowBorrowerReturn: undefined,
          rotatedAt: undefined,
        }),
      ),
    ).toEqual({
      teamId: TEAM_ID,
      token: TOKEN,
      linkEnabled: false,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });
    expect(mapBorrowerSettingsRecord(null)).toBeNull();
    expect(normalizeBorrowerSettings(undefined, TEAM_ID)).toEqual({
      teamId: TEAM_ID,
      token: "",
      linkEnabled: false,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });
  });

  it("requestKey null : l'auto-annulation du SDK n'aborde pas deux lectures d'équipe", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [settingsRecord()]);
    const original = fake.collection.bind(fake);
    const keys: Array<string | null | undefined> = [];
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_borrower_settings") return api;
      return {
        ...api,
        getFullList: (options?: { requestKey?: string | null }) => {
          keys.push(options?.requestKey);
          return api.getFullList(options);
        },
      };
    });

    await getBorrowerSettings(TEAM_ID);
    await getBorrowerSettings(OTHER_TEAM_ID);

    expect(keys).toEqual([null, null]);
  });

  it("refuse un teamId vide avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const send = interceptSend(fake);

    await expect(getBorrowerSettings("  ")).rejects.toBeInstanceOf(
      BorrowerSettingsValidationError,
    );
    expect(send).toHaveLength(0);
  });
});

describe("pb-borrowers-owner — écriture par la route", () => {
  it("ensure : POST borrower-settings { teamId, action: ensure }", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake);

    const result = await ensureBorrowerSettings(TEAM_ID);

    expect(sent).toEqual([
      {
        path: BORROWER_SETTINGS_ROUTE,
        options: {
          method: "POST",
          body: { teamId: TEAM_ID, action: "ensure" },
        },
      },
    ]);
    expect(result).toEqual({
      teamId: TEAM_ID,
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });
  });

  it("update : n'envoie que les booléens fournis", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake);

    await updateBorrowerSettings(TEAM_ID, {
      linkEnabled: false,
      allowBorrowerReturn: true,
    });
    await updateBorrowerSettings(TEAM_ID, { allowBorrowerReturn: false });

    expect(sent.map((entry) => entry.options?.body)).toEqual([
      {
        teamId: TEAM_ID,
        action: "update",
        linkEnabled: false,
        allowBorrowerReturn: true,
      },
      {
        teamId: TEAM_ID,
        action: "update",
        allowBorrowerReturn: false,
      },
    ]);
  });

  it("rotate : POST borrower-settings { teamId, action: rotate }", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, {
      teamId: TEAM_ID,
      token: "Z".repeat(48),
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: "2026-12-25 09:00:00.000Z",
    });

    const result = await rotateBorrowerSettings(TEAM_ID);

    expect(sent[0]?.options?.body).toEqual({
      teamId: TEAM_ID,
      action: "rotate",
    });
    expect(result.token).toBe("Z".repeat(48));
    expect(result.rotatedAt).toBe("2026-12-25 09:00:00.000Z");
  });

  it("écritures sans session : erreur typée, aucun appel réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake);
    signOut();

    await expect(ensureBorrowerSettings(TEAM_ID)).rejects.toBeInstanceOf(
      BorrowerSettingsAuthRequiredError,
    );
    await expect(
      updateBorrowerSettings(TEAM_ID, { linkEnabled: false }),
    ).rejects.toBeInstanceOf(BorrowerSettingsAuthRequiredError);
    await expect(rotateBorrowerSettings(TEAM_ID)).rejects.toBeInstanceOf(
      BorrowerSettingsAuthRequiredError,
    );
    expect(sent).toHaveLength(0);
  });

  it("update vide ou type invalide : refusé avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake);

    await expect(updateBorrowerSettings(TEAM_ID, {})).rejects.toBeInstanceOf(
      BorrowerSettingsValidationError,
    );
    await expect(
      updateBorrowerSettings(TEAM_ID, {
        linkEnabled: "oui" as unknown as boolean,
      }),
    ).rejects.toBeInstanceOf(BorrowerSettingsValidationError);
    await expect(
      updateBorrowerSettings(TEAM_ID, {
        allowBorrowerReturn: null as unknown as boolean,
      }),
    ).rejects.toBeInstanceOf(BorrowerSettingsValidationError);
    await expect(ensureBorrowerSettings(" ")).rejects.toBeInstanceOf(
      BorrowerSettingsValidationError,
    );

    expect(sent).toHaveLength(0);
  });

  it("échoue si la route renvoie une erreur (propagée telle quelle)", async () => {
    const fake = currentFakePb();
    vi.spyOn(fake, "send").mockRejectedValue(
      new Error("Réservé aux responsables de l'équipe."),
    );

    await expect(ensureBorrowerSettings(TEAM_ID)).rejects.toThrow(
      "Réservé aux responsables de l'équipe.",
    );
  });
});
