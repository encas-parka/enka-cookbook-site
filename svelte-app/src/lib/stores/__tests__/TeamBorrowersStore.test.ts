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
import type { TeamBorrowerSettingsRecord } from "$lib/types/pb-generated";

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

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  signIn();
  teamBorrowersStore.softReset();
  teamBorrowersStore.setIdentity(USER_ID);
});

afterEach(() => {
  vi.restoreAllMocks();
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

  it("échec d'écriture : writeError posé, exception relancée, cache inchangé", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrower_settings", [settingsRecord()]);
    await teamBorrowersStore.load(TEAM_ID);
    vi.spyOn(fake, "send").mockRejectedValue(
      new TypeError("réseau indisponible"),
    );

    await expect(
      teamBorrowersStore.update(TEAM_ID, { linkEnabled: false }),
    ).rejects.toThrow("réseau indisponible");

    expect(teamBorrowersStore.writeError).toContain("réseau indisponible");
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
