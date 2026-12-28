/**
 * @vitest-environment happy-dom
 */

/**
 * TeamPageStore — cache mémoire par équipe, TTL court, hors Dexie et hors
 * registre de sync.
 *
 * Contrats épinglés : TTL (pas de refetch dans la fenêtre, refetch après),
 * invalidation par écriture (le record sauvé remplace le cache sans refetch),
 * vidage au changement d'identité, résultat caduc ignoré si l'identité change
 * pendant un `await`, erreurs de lecture/écriture distinctes, aucune table
 * Dexie.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate, type FakePocketBase } from "./harness/stub-pb";
import { db } from "$lib/db-sync/pb-sync";
import {
  teamPageStore,
  TEAM_PAGE_CACHE_TTL_MS,
} from "$lib/stores/TeamPageStore.svelte";
import type { TeamPagesRecord } from "$lib/types/pb-generated";
import type { TeamPageInput } from "$lib/services/pb-team-pages";

const TEAM_ID = "t123team0000001";
const USER_ID = "t12user00000001";
const OTHER_USER_ID = "t12user00000002";
const PAGE_ID = "t12page00000001";
const NOW_MS = Date.parse("2026-12-24T09:00:00.000Z");

function pageRecord(overrides: Partial<TeamPagesRecord> = {}): TeamPagesRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: PAGE_ID,
    collectionId: "pbc_team_pages",
    collectionName: "team_pages",
    created: now,
    updated: now,
    team: TEAM_ID,
    slug: "cantine-du-port",
    published: false,
    summary: "Résumé enregistré",
    body: "",
    region: "bretagne",
    contactEmail: "equipe@example.test",
    contactFormEnabled: true,
    ...overrides,
  };
}

const INPUT: TeamPageInput = {
  published: false,
  name: "Cantine du Port",
  city: "Brest",
  department: "Finistère",
  annonces: "",
  summary: "Nouveau résumé",
  body: "Texte",
  region: "bretagne",
  contactEmail: "equipe@example.test",
  contactFormEnabled: true,
  publicEventsEnabled: true,
  replyViaContactEmail: false,
};

function signIn(userId = USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId } as never;
}

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  signIn();
  teamPageStore.softReset();
  teamPageStore.setIdentity(USER_ID);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TeamPageStore — lecture et TTL", () => {
  it("load : met la page en cache, absente ou présente", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);

    await teamPageStore.load(TEAM_ID);

    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(true);
    expect(teamPageStore.page(TEAM_ID)?.slug).toBe("cantine-du-port");

    await teamPageStore.load("t123team0000002");
    expect(teamPageStore.isLoaded("t123team0000002")).toBe(true);
    expect(teamPageStore.page("t123team0000002")).toBeNull();
    expect(teamPageStore.readError(TEAM_ID)).toBeNull();
    expect(teamPageStore.readError("t123team0000002")).toBeNull();
  });

  it("dans le TTL, ne refetch pas ; après le TTL, refetch", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ summary: "Avant" })]);
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await teamPageStore.load(TEAM_ID);
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Avant");

    // Le serveur change : le cache frais ne le voit pas.
    fake.seed("team_pages", [pageRecord({ summary: "Après" })]);
    await teamPageStore.load(TEAM_ID);
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Avant");

    now.mockReturnValue(NOW_MS + TEAM_PAGE_CACHE_TTL_MS + 1);
    await teamPageStore.load(TEAM_ID);
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Après");

    // `force` contourne le cache même frais.
    fake.seed("team_pages", [pageRecord({ summary: "Forcée" })]);
    await teamPageStore.load(TEAM_ID, { force: true });
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Forcée");
  });

  it("échec de lecture : readError affichable, pas d'exception", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        getFullList: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    await expect(teamPageStore.load(TEAM_ID)).resolves.toBeUndefined();

    expect(teamPageStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamPageStore.writeError).toBeNull();
    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("l'erreur de lecture est portée par l'équipe : aucune fuite entre équipes", async () => {
    const fake = currentFakePb();
    const OTHER_TEAM = "t123team0000002";
    fake.seed("team_pages", [pageRecord({ team: OTHER_TEAM })]);
    fake.failNextFetch("team_pages", new TypeError("réseau"));

    await teamPageStore.load(TEAM_ID);

    expect(teamPageStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(teamPageStore.readError(OTHER_TEAM)).toBeNull();
    expect(teamPageStore.isLoading(TEAM_ID)).toBe(false);

    await teamPageStore.load(OTHER_TEAM);

    expect(teamPageStore.isLoaded(OTHER_TEAM)).toBe(true);
    expect(teamPageStore.readError(OTHER_TEAM)).toBeNull();
    expect(teamPageStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
  });
});

describe("TeamPageStore — identité et invalidation", () => {
  it("changement d'identité : vide tout le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    await teamPageStore.load(TEAM_ID);
    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(true);

    teamPageStore.setIdentity(OTHER_USER_ID);

    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(false);
    expect(teamPageStore.page(TEAM_ID)).toBeNull();

    teamPageStore.clearIdentity();
    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("une lecture en vol d'une identité quittée n'écrit pas le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const original = fake.collection.bind(fake);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        async getFullList(options?: { filter?: string }) {
          await gate;
          return api.getFullList(options);
        },
      };
    });

    const pending = teamPageStore.load(TEAM_ID);
    teamPageStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(teamPageStore.isLoaded(TEAM_ID)).toBe(false);
    expect(teamPageStore.page(TEAM_ID)).toBeNull();
  });

  it("écriture : remplace le cache sans refetch et réarme le TTL", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ summary: "Avant" })]);
    await teamPageStore.load(TEAM_ID);

    const saved = await teamPageStore.update(TEAM_ID, PAGE_ID, {
      ...INPUT,
      summary: "Après écriture",
    });

    expect(saved.summary).toBe("Après écriture");
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Après écriture");

    // Le cache vient de l'écriture : un load immédiat ne refetch pas.
    const spy = vi.spyOn(fake, "collection");
    await teamPageStore.load(TEAM_ID);
    expect(spy).not.toHaveBeenCalled();
  });

  it("create remplit le cache depuis le record créé porteur du slug serveur", async () => {
    const fake = currentFakePb();
    // Le create du stub ne simule pas les hooks : on retourne le record tel
    // que le serveur le rendrait (slug généré, published du payload).
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        create: async (data: Record<string, unknown>) => {
          const created = await api.create(data);
          return { ...created, slug: "slug-genere" };
        },
      };
    });

    await teamPageStore.create(TEAM_ID, INPUT);

    expect(teamPageStore.page(TEAM_ID)?.slug).toBe("slug-genere");
    expect(teamPageStore.page(TEAM_ID)?.summary).toBe("Nouveau résumé");
    expect(teamPageStore.page(TEAM_ID)?.published).toBe(false);
    expect(fake.records("team_pages")).toHaveLength(1);
  });

  it("update publie quand le payload porte published et remplace le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    await teamPageStore.load(TEAM_ID);

    await teamPageStore.update(TEAM_ID, PAGE_ID, { ...INPUT, published: true });

    expect(teamPageStore.page(TEAM_ID)?.published).toBe(true);
    expect(fake.records("team_pages")[0]?.published).toBe(true);
  });

  it("échec d'écriture : writeError posé et exception relancée", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        create: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    await expect(teamPageStore.create(TEAM_ID, INPUT)).rejects.toThrow(
      "réseau indisponible",
    );

    expect(teamPageStore.writeError).toContain("réseau indisponible");
    expect(teamPageStore.readError(TEAM_ID)).toBeNull();
  });
});

describe("TeamPageStore — aucun état Dexie", () => {
  it("aucune table créée : les pages restent en mémoire", async () => {
    const fake = currentFakePb();
    const tablesBefore = db.tables.map((table) => table.name).sort();
    fake.seed("team_pages", [pageRecord()]);

    await teamPageStore.load(TEAM_ID);
    await teamPageStore.update(TEAM_ID, PAGE_ID, { ...INPUT, published: true });

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect(tablesBefore).not.toContain("teamPages");
    expect("teamPages" in db).toBe(false);
  });
});
