/**
 * @vitest-environment happy-dom
 */

/**
 * TeamBorrowersStore — cache mémoire par équipe des réglages du Lien
 * emprunteur, TTL court, hors Dexie et hors registre de sync.
 *
 * Contrats épinglés : TTL 60 s (pas de refetch dans la fenêtre, refetch après,
 * `force`), ligne absente = `null`, erreurs lecture/écriture distinctes,
 * écritures owner (ensure / update / rotate) qui remplacent le cache depuis la
 * réponse serveur sans refetch, vidage au changement d'identité, résultat
 * (ou erreur) caduc d'un compte quitté ignoré, aucune table Dexie.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate, type FakePocketBase } from "./harness/stub-pb";
import { db } from "$lib/db-sync/pb-sync";
import {
  teamBorrowersStore,
  BORROWER_SETTINGS_CACHE_TTL_MS,
} from "$lib/stores/TeamBorrowersStore.svelte";
import type {
  TeamBorrowerSettingsRecord,
  TeamBorrowersRecord,
} from "$lib/types/pb-generated";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";
const OTHER_USER_ID = "t12user00000002";
const SETTINGS_ID = "t12sett00000001";
const TOKEN = "A".repeat(48);
const ROTATED_TOKEN = "Z".repeat(48);
const NOW_MS = Date.parse("2026-12-25T09:00:00.000Z");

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

function settingsResponse(overrides: Record<string, unknown> = {}) {
  return {
    teamId: TEAM_ID,
    token: TOKEN,
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
    ...overrides,
  };
}

function signIn(userId = USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId } as never;
}

function interceptSend(
  fake: FakePocketBase,
  response: unknown = settingsResponse(),
) {
  const sent: Array<{
    path: string;
    options?: { method?: string; body?: Record<string, unknown> };
  }> = [];
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    sent.push({ path, options });
    return response as never;
  });
  return sent;
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  signIn();
  teamBorrowersStore.softReset();
  teamBorrowersStore.setIdentity(USER_ID);
});

afterEach(() => {
  vi.restoreAllMocks();
  consoleError.mockRestore();
});

describe("TeamBorrowersStore — lecture et TTL", () => {
  it("load : met les réglages de l'équipe en cache, absent → null", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [
      settingsRecord({ allowBorrowerReturn: true }),
      settingsRecord({
        id: "t12sett00000002",
        team: OTHER_TEAM_ID,
        token: "B".repeat(48),
      }),
    ]);

    await teamBorrowersStore.load(TEAM_ID);

    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(true);
    expect(teamBorrowersStore.settings(TEAM_ID)).toEqual({
      teamId: TEAM_ID,
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: "",
    });
    expect(teamBorrowersStore.readError(TEAM_ID)).toBeNull();

    await teamBorrowersStore.load("t123team0000999");
    expect(teamBorrowersStore.isLoaded("t123team0000999")).toBe(true);
    expect(teamBorrowersStore.settings("t123team0000999")).toBeNull();
  });

  it("dans le TTL, ne refetch pas ; après le TTL, refetch ; force contourne", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [
      settingsRecord({ token: "A".repeat(48) }),
    ]);
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await teamBorrowersStore.load(TEAM_ID);
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe("A".repeat(48));

    fake.seed("team_borrower_settings", [
      settingsRecord({ token: "B".repeat(48) }),
    ]);
    await teamBorrowersStore.load(TEAM_ID);
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe("A".repeat(48));

    now.mockReturnValue(NOW_MS + BORROWER_SETTINGS_CACHE_TTL_MS + 1);
    await teamBorrowersStore.load(TEAM_ID);
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe("B".repeat(48));

    fake.seed("team_borrower_settings", [
      settingsRecord({ token: "C".repeat(48) }),
    ]);
    await teamBorrowersStore.load(TEAM_ID, { force: true });
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe("C".repeat(48));
  });

  it("échec de lecture : readError affichable, pas d'exception, writeError intact", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_borrower_settings") return api;
      return {
        ...api,
        getFullList: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    await expect(teamBorrowersStore.load(TEAM_ID)).resolves.toBeUndefined();

    expect(teamBorrowersStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamBorrowersStore.writeError).toBeNull();
    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("l'erreur de lecture est portée par l'équipe : aucune fuite entre équipes", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [
      settingsRecord({ team: OTHER_TEAM_ID }),
    ]);
    fake.failNextFetch("team_borrower_settings", new TypeError("réseau"));

    await teamBorrowersStore.load(TEAM_ID);

    expect(teamBorrowersStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamBorrowersStore.readError(OTHER_TEAM_ID)).toBeNull();

    await teamBorrowersStore.load(OTHER_TEAM_ID);

    expect(teamBorrowersStore.isLoaded(OTHER_TEAM_ID)).toBe(true);
    expect(teamBorrowersStore.readError(OTHER_TEAM_ID)).toBeNull();
    expect(teamBorrowersStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
  });
});

describe("TeamBorrowersStore — écritures owner et cache", () => {
  it("ensure : route ensure, cache rempli depuis la réponse, aucun refetch", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, settingsResponse());

    const result = await teamBorrowersStore.ensure(TEAM_ID);

    expect(sent).toEqual([
      {
        path: "/api/enka/borrower-settings",
        options: {
          method: "POST",
          body: { teamId: TEAM_ID, action: "ensure" },
        },
      },
    ]);
    expect(result.token).toBe(TOKEN);
    expect(teamBorrowersStore.settings(TEAM_ID)).toEqual({
      teamId: TEAM_ID,
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });

    const collectionSpy = vi.spyOn(fake, "collection");
    await teamBorrowersStore.load(TEAM_ID);
    expect(collectionSpy).not.toHaveBeenCalled();
  });

  it("update bascule et remplace le cache ; rotate change le jeton", async () => {
    const fake = currentFakePb();
    const sent = interceptSend(fake, settingsResponse());
    await teamBorrowersStore.ensure(TEAM_ID);

    let linkEnabled = true;
    vi.mocked(fake.send).mockImplementation(async (_path, options) => {
      sent.push({ path: _path, options });
      const body = options?.body as { action?: string; linkEnabled?: boolean };
      if (body.action === "rotate") {
        return settingsResponse({
          token: ROTATED_TOKEN,
          rotatedAt: "2026-12-25 09:00:00.000Z",
          linkEnabled,
        }) as never;
      }
      if (typeof body.linkEnabled === "boolean") linkEnabled = body.linkEnabled;
      return settingsResponse({ linkEnabled }) as never;
    });

    await teamBorrowersStore.update(TEAM_ID, { linkEnabled: false });
    expect(teamBorrowersStore.settings(TEAM_ID)?.linkEnabled).toBe(false);
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe(TOKEN);

    await teamBorrowersStore.rotate(TEAM_ID);
    expect(teamBorrowersStore.settings(TEAM_ID)?.token).toBe(ROTATED_TOKEN);
    expect(teamBorrowersStore.settings(TEAM_ID)?.rotatedAt).toBe(
      "2026-12-25 09:00:00.000Z",
    );
    expect(teamBorrowersStore.settings(TEAM_ID)?.linkEnabled).toBe(false);
    expect(sent[1]?.options?.body).toEqual({
      teamId: TEAM_ID,
      action: "update",
      linkEnabled: false,
    });
    expect(sent[2]?.options?.body).toEqual({
      teamId: TEAM_ID,
      action: "rotate",
    });
  });

  it("échec d'écriture : writeError classifié, exception relancée, cache inchangé, détail brut en console", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [settingsRecord()]);
    await teamBorrowersStore.load(TEAM_ID);
    const networkError = new TypeError("réseau indisponible");
    vi.spyOn(fake, "send").mockRejectedValue(networkError);

    await expect(
      teamBorrowersStore.update(TEAM_ID, { linkEnabled: false }),
    ).rejects.toThrow("réseau indisponible");

    expect(teamBorrowersStore.writeError).toBe(
      "Serveur injoignable — rien n'a été enregistré.",
    );
    expect(teamBorrowersStore.writeError).not.toContain("réseau indisponible");
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("TeamBorrowersStore"),
      networkError,
    );
    expect(teamBorrowersStore.readError(TEAM_ID)).toBeNull();
    expect(teamBorrowersStore.settings(TEAM_ID)?.linkEnabled).toBe(true);
  });
});

describe("TeamBorrowersStore — identité et absence de Dexie", () => {
  it("changement d'identité : vide tout le cache (jeton secret)", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [settingsRecord()]);
    await teamBorrowersStore.load(TEAM_ID);
    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(true);

    teamBorrowersStore.setIdentity(OTHER_USER_ID);

    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.settings(TEAM_ID)).toBeNull();

    teamBorrowersStore.clearIdentity();
    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("une lecture en vol d'une identité quittée n'écrit pas le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [settingsRecord()]);
    const original = fake.collection.bind(fake);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_borrower_settings") return api;
      return {
        ...api,
        async getFullList(options?: { filter?: string }) {
          await gate;
          return api.getFullList(options);
        },
      };
    });

    const pending = teamBorrowersStore.load(TEAM_ID);
    teamBorrowersStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.settings(TEAM_ID)).toBeNull();
  });

  it("une erreur de lecture en vol d'une identité quittée ne s'affiche pas", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_borrower_settings") return api;
      return {
        ...api,
        async getFullList() {
          await gate;
          throw new TypeError("réseau indisponible");
        },
      };
    });

    const pending = teamBorrowersStore.load(TEAM_ID);
    teamBorrowersStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(teamBorrowersStore.readError(TEAM_ID)).toBeNull();
    expect(teamBorrowersStore.isLoading(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("une écriture en vol d'une identité quittée ne réécrit pas le cache", async () => {
    const fake = currentFakePb();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "send").mockImplementation(async () => {
      await gate;
      return settingsResponse() as never;
    });

    const pending = teamBorrowersStore.ensure(TEAM_ID);
    teamBorrowersStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(teamBorrowersStore.isLoaded(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.settings(TEAM_ID)).toBeNull();
  });

  it("aucune table Dexie créée", async () => {
    const fake = currentFakePb();
    const tablesBefore = db.tables.map((table) => table.name).sort();
    fake.seed("team_borrower_settings", [settingsRecord()]);

    await teamBorrowersStore.load(TEAM_ID);
    await teamBorrowersStore
      .update(TEAM_ID, { linkEnabled: false })
      .catch(() => undefined);

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect("teamBorrowerSettings" in db).toBe(false);
  });
});

// ===========================================================================
//  LISTE DES EMPRUNTEURS, INVITATION, RÉVOCATION
// ===========================================================================

const LINE_ID = "line00000000001";
const OTHER_LINE_ID = "line00000000002";

function borrowerRecord(
  overrides: Partial<TeamBorrowersRecord> & {
    expand?: { user?: { id?: string; name?: string } };
  } = {},
): TeamBorrowersRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 25, 9)));
  return {
    id: LINE_ID,
    collectionId: "pbc_team_borrowers",
    collectionName: "team_borrowers",
    created: now,
    updated: now,
    team: TEAM_ID,
    user: "user00000000001",
    status: "active",
    source: "link",
    invitedBy: "",
    revokedAt: "",
    revokedBy: "",
    ...overrides,
  } as TeamBorrowersRecord;
}

describe("TeamBorrowersStore — liste des emprunteurs", () => {
  it("loadBorrowers : cache par équipe, TTL, force et erreur par équipe", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [
      {
        ...borrowerRecord(),
        expand: { user: { id: "user00000000001", name: "Marion" } },
      },
      borrowerRecord({
        id: OTHER_LINE_ID,
        team: OTHER_TEAM_ID,
        user: "user00000000002",
      }),
    ]);
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    expect(teamBorrowersStore.areBorrowersLoaded(TEAM_ID)).toBe(true);
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toHaveLength(1);
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]).toMatchObject({
      id: LINE_ID,
      team: TEAM_ID,
      userName: "Marion",
      status: "active",
    });

    fake.seed("team_borrowers", [
      borrowerRecord({
        status: "revoked",
        revokedAt: "2026-12-25 09:00:00.000Z",
      }),
    ]);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]?.status).toBe("active");

    now.mockReturnValue(NOW_MS + BORROWER_SETTINGS_CACHE_TTL_MS + 1);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]?.status).toBe("revoked");

    await teamBorrowersStore.loadBorrowers(TEAM_ID, { force: true });
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]?.status).toBe("revoked");

    fake.failNextFetch("team_borrowers", new TypeError("réseau"));
    await teamBorrowersStore.loadBorrowers(TEAM_ID, { force: true });
    expect(teamBorrowersStore.borrowersReadError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toHaveLength(1);
    expect(teamBorrowersStore.writeError).toBeNull();
  });

  it("une lecture en vol d'une identité quittée n'écrit pas le cache de la liste", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [borrowerRecord()]);
    const original = fake.collection.bind(fake);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_borrowers") return api;
      return {
        ...api,
        async getFullList(options?: { filter?: string }) {
          await gate;
          return api.getFullList(options);
        },
      };
    });

    const pending = teamBorrowersStore.loadBorrowers(TEAM_ID);
    teamBorrowersStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(teamBorrowersStore.areBorrowersLoaded(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toEqual([]);
  });

  it("changement d'identité : vide aussi la liste des emprunteurs", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [borrowerRecord()]);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toHaveLength(1);

    teamBorrowersStore.setIdentity(OTHER_USER_ID);
    expect(teamBorrowersStore.areBorrowersLoaded(TEAM_ID)).toBe(false);
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toEqual([]);
  });
});

describe("TeamBorrowersStore — invitation et révocation", () => {
  it("invite : route puis relecture forcée de la liste (même sous TTL)", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [borrowerRecord()]);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    const fetchesBefore = fake.fetchCalls("team_borrowers").length;
    const sent: Array<{ path: string; options?: { body?: unknown } }> = [];

    vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
      sent.push({ path, options });
      fake.seed("team_borrowers", [
        borrowerRecord(),
        borrowerRecord({
          id: OTHER_LINE_ID,
          user: "user00000000002",
          source: "invitation",
        }),
      ]);
      return {
        results: [
          { email: "new@example.test", result: "invited" },
          { email: "old@example.test", result: "reactivated" },
        ],
      } as never;
    });

    const results = await teamBorrowersStore.invite(TEAM_ID, [
      "New@Example.Test",
    ]);

    expect(sent).toEqual([
      {
        path: "/api/enka/borrower-invite",
        options: {
          method: "POST",
          body: { teamId: TEAM_ID, emails: ["new@example.test"] },
        },
      },
    ]);
    expect(results).toEqual([
      { email: "new@example.test", result: "invited" },
      { email: "old@example.test", result: "reactivated" },
    ]);
    expect(fake.fetchCalls("team_borrowers").length).toBe(fetchesBefore + 1);
    expect(teamBorrowersStore.borrowers(TEAM_ID)).toHaveLength(2);
    expect(teamBorrowersStore.writeError).toBeNull();
  });

  it("revoke : route puis relecture forcée de la liste révoquée", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [borrowerRecord()]);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    const fetchesBefore = fake.fetchCalls("team_borrowers").length;
    const sent: Array<{ path: string; options?: { body?: unknown } }> = [];

    vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
      sent.push({ path, options });
      fake.seed("team_borrowers", [
        borrowerRecord({
          status: "revoked",
          revokedAt: "2026-12-25 10:00:00.000Z",
          revokedBy: USER_ID,
        }),
      ]);
      return {
        id: LINE_ID,
        team: TEAM_ID,
        user: "user00000000001",
        status: "revoked",
        source: "link",
        invitedBy: "",
        revokedAt: "2026-12-25 10:00:00.000Z",
        revokedBy: USER_ID,
        created: "2026-12-25 09:00:00.000Z",
        updated: "2026-12-25 10:00:00.000Z",
      } as never;
    });

    const line = await teamBorrowersStore.revoke(TEAM_ID, LINE_ID);

    expect(sent).toEqual([
      {
        path: "/api/enka/borrower-revoke",
        options: { method: "POST", body: { borrowerId: LINE_ID } },
      },
    ]);
    expect(line.id).toBe(LINE_ID);
    expect(line.status).toBe("revoked");
    expect(fake.fetchCalls("team_borrowers").length).toBe(fetchesBefore + 1);
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]?.status).toBe("revoked");
  });

  it("échec d'invitation/révocation : message métier rendu, liste inchangée", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [borrowerRecord()]);
    await teamBorrowersStore.loadBorrowers(TEAM_ID);
    const refusal = Object.assign(new Error("Forbidden"), {
      status: 403,
      response: {
        code: 403,
        message: "Réservé aux responsables de l'équipe.",
        data: {},
      },
    });
    vi.spyOn(fake, "send").mockRejectedValue(refusal);

    await expect(
      teamBorrowersStore.invite(TEAM_ID, ["a@example.test"]),
    ).rejects.toThrow("Forbidden");
    expect(teamBorrowersStore.writeError).toBe(
      "Réservé aux responsables de l'équipe.",
    );
    await expect(teamBorrowersStore.revoke(TEAM_ID, LINE_ID)).rejects.toThrow();
    expect(teamBorrowersStore.writeError).toBe(
      "Réservé aux responsables de l'équipe.",
    );
    expect(teamBorrowersStore.borrowers(TEAM_ID)[0]?.status).toBe("active");
  });

  it("échec métier typé : le message du domaine est rendu, jamais le texto brut", async () => {
    const fake = currentFakePb();
    // Liste vide : refus local du service (BorrowerSettingsValidationError).
    await expect(teamBorrowersStore.invite(TEAM_ID, [])).rejects.toThrow(
      "Au moins une adresse email requise.",
    );
    expect(teamBorrowersStore.writeError).toBe(
      "Au moins une adresse email requise.",
    );

    // Sans session : BorrowerSettingsAuthRequiredError.
    fake.authStore.record = null as never;
    await expect(
      teamBorrowersStore.invite(TEAM_ID, ["a@example.test"]),
    ).rejects.toThrow("Authentification requise");
    expect(teamBorrowersStore.writeError).toBe(
      "Authentification requise pour gérer le lien emprunteur",
    );
  });
});
