/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-team-pages` — contrat de la couche d'accès aux pages publiques
 * d'équipes (hors sync).
 *
 * Faux client PocketBase : aucun réseau pour le CRUD ; l'aperçu (fetch HTML
 * brut) est testé par un `fetch` simulé — URL, en-tête d'auth brut, lecture du
 * texte, et convergence du 401 vers le canal `auth-refusal`.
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
import { db } from "$lib/db-sync/pb-sync";
import { setAuthRefusalListener } from "$lib/db-sync/auth-refusal";
import {
  createTeamPage,
  fetchTeamPagePreview,
  getTeamPage,
  isTeamPageRegion,
  isValidTeamPageContactEmail,
  setTeamPagePublished,
  TEAM_PAGE_REGIONS,
  TeamPageAuthRequiredError,
  TeamPagePreviewError,
  updateTeamPage,
  type TeamPageInput,
} from "$lib/services/pb-team-pages";
import type { TeamPagesRecord } from "$lib/types/pb-generated";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";

function pageRecord(overrides: Partial<TeamPagesRecord> = {}): TeamPagesRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: "t12page00000001",
    collectionId: "pbc_team_pages",
    collectionName: "team_pages",
    created: now,
    updated: now,
    team: TEAM_ID,
    slug: "cantine-du-port",
    published: false,
    name: "Cantine du Port",
    city: "Brest",
    department: "Finistère",
    annonces: "Ouvert du mardi au samedi.",
    summary: "",
    body: "",
    region: "bretagne",
    contactEmail: "",
    contactFormEnabled: true,
    publicEventsEnabled: true,
    replyViaContactEmail: false,
    ...overrides,
  };
}

const INPUT: TeamPageInput = {
  name: "Cuisine solidaire",
  city: "Brest",
  department: "Finistère",
  annonces: "Ouvert du mardi au samedi.",
  summary: "Cuisine solidaire",
  body: "Nous cuisinons ensemble.",
  region: "bretagne",
  contactEmail: "equipe@example.test",
  contactFormEnabled: true,
  publicEventsEnabled: true,
  replyViaContactEmail: false,
};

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

/** Espionne les écritures sur team_pages sans changer le comportement du stub. */
function trackPageWrites(fake: FakePocketBase): {
  calls: Array<
    | { op: "create"; data: Record<string, unknown> }
    | { op: "update"; id: string; data: Record<string, unknown> }
  >;
} {
  const original = fake.collection.bind(fake);
  const calls: Array<
    | { op: "create"; data: Record<string, unknown> }
    | { op: "update"; id: string; data: Record<string, unknown> }
  > = [];
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    if (name !== "team_pages") return api;
    return {
      ...api,
      create: (data: Record<string, unknown>) => {
        calls.push({ op: "create", data });
        return api.create(data);
      },
      update: (id: string, data: Record<string, unknown>) => {
        calls.push({ op: "update", id, data });
        return api.update(id, data);
      },
    };
  });
  return { calls };
}

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  signIn();
});

afterEach(() => {
  setAuthRefusalListener(null);
  vi.restoreAllMocks();
});

describe("pb-team-pages — CRUD", () => {
  it("getTeamPage : ne renvoie que la page de l'équipe, null sinon", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ id: "t12page00000001", team: TEAM_ID }),
      pageRecord({
        id: "t12page00000002",
        team: OTHER_TEAM_ID,
        slug: "autre",
      }),
    ]);

    const page = await getTeamPage(TEAM_ID);
    expect(page?.id).toBe("t12page00000001");
    expect(await getTeamPage("t123team0000999")).toBeNull();
  });

  it("getTeamPage : requestKey null, l'auto-annulation du SDK n'aborde pas deux équipes", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const original = fake.collection.bind(fake);
    const keys: Array<string | null | undefined> = [];
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        getFullList: (options?: {
          filter?: string;
          sort?: string;
          requestKey?: string | null;
        }) => {
          keys.push(options?.requestKey);
          return api.getFullList(options);
        },
      };
    });

    await getTeamPage(TEAM_ID);
    await getTeamPage(OTHER_TEAM_ID);

    expect(keys).toEqual([null, null]);
  });

  it("createTeamPage : sans session, erreur typée et aucune écriture", async () => {
    signOut();

    await expect(createTeamPage(TEAM_ID, INPUT)).rejects.toBeInstanceOf(
      TeamPageAuthRequiredError,
    );
    expect(currentFakePb().records("team_pages")).toHaveLength(0);
  });

  it("createTeamPage : champs éditables + team, jamais slug ni published", async () => {
    const fake = currentFakePb();
    const tracked = trackPageWrites(fake);

    await createTeamPage(TEAM_ID, INPUT);

    expect(tracked.calls).toHaveLength(1);
    expect(tracked.calls[0]).toEqual({
      op: "create",
      data: {
        team: TEAM_ID,
        name: "Cuisine solidaire",
        city: "Brest",
        department: "Finistère",
        annonces: "Ouvert du mardi au samedi.",
        summary: "Cuisine solidaire",
        body: "Nous cuisinons ensemble.",
        region: "bretagne",
        contactEmail: "equipe@example.test",
        contactFormEnabled: true,
        publicEventsEnabled: true,
        replyViaContactEmail: false,
      },
    });
    expect(fake.records("team_pages")).toHaveLength(1);
  });

  it("updateTeamPage : jamais slug, team ni published", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const tracked = trackPageWrites(fake);

    const saved = await updateTeamPage("t12page00000001", {
      ...INPUT,
      name: "Cantine rénovée",
      city: "Lorient",
      department: "Morbihan",
      annonces: "Fermé en août.",
      contactFormEnabled: false,
      publicEventsEnabled: false,
      replyViaContactEmail: true,
      region: "corse",
    });

    expect(tracked.calls).toEqual([
      {
        op: "update",
        id: "t12page00000001",
        data: {
          name: "Cantine rénovée",
          city: "Lorient",
          department: "Morbihan",
          annonces: "Fermé en août.",
          summary: "Cuisine solidaire",
          body: "Nous cuisinons ensemble.",
          region: "corse",
          contactEmail: "equipe@example.test",
          contactFormEnabled: false,
          publicEventsEnabled: false,
          replyViaContactEmail: true,
        },
      },
    ]);
    expect(saved).toMatchObject({
      slug: "cantine-du-port",
      team: TEAM_ID,
      name: "Cantine rénovée",
      city: "Lorient",
      department: "Morbihan",
      annonces: "Fermé en août.",
      contactFormEnabled: false,
      replyViaContactEmail: true,
    });
  });

  it("setTeamPagePublished : update partiel de published uniquement", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    const tracked = trackPageWrites(fake);

    const saved = await setTeamPagePublished("t12page00000001", true);

    expect(tracked.calls).toEqual([
      { op: "update", id: "t12page00000001", data: { published: true } },
    ]);
    expect(saved.published).toBe(true);
    expect(saved.summary).toBe("");
  });

  it("aucune table Dexie : team_pages reste hors sync", async () => {
    const fake = currentFakePb();
    const tablesBefore = db.tables.map((table) => table.name).sort();
    await getTeamPage(TEAM_ID);
    const created = await createTeamPage(TEAM_ID, INPUT);
    await updateTeamPage(created.id, INPUT);
    await setTeamPagePublished(created.id, true);

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect(tablesBefore).not.toContain("teamPages");
    expect("teamPages" in db).toBe(false);
    expect(fake.records("team_pages")).toHaveLength(1);
  });
});

describe("pb-team-pages — validations partagées", () => {
  it("expose les 18 régions françaises", () => {
    expect(TEAM_PAGE_REGIONS).toHaveLength(18);
    expect(isTeamPageRegion("bretagne")).toBe(true);
    expect(isTeamPageRegion("inconnue")).toBe(false);
  });

  it("valide l'adresse de contact sans CR/LF", () => {
    expect(isValidTeamPageContactEmail("equipe@example.test")).toBe(true);
    expect(isValidTeamPageContactEmail("pas-une-adresse")).toBe(false);
    expect(isValidTeamPageContactEmail("a@b.test\r\nBcc: x@y.test")).toBe(
      false,
    );
  });
});

describe("fetchTeamPagePreview", () => {
  function mockFetch(response: Response | (() => Promise<never>)) {
    const spy = vi.spyOn(globalThis, "fetch");
    if (typeof response === "function") {
      spy.mockImplementation(response);
    } else {
      spy.mockResolvedValue(response);
    }
    return spy;
  }

  it("lit le HTML brut avec l'en-tête Authorization brut et rend le texte", async () => {
    const spy = mockFetch(
      new Response("<!doctype html><html><body>aperçu</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );

    const html = await fetchTeamPagePreview("cantine-du-port");

    expect(html).toContain("aperçu");
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0]!;
    expect(String(url)).toBe("/api/enka/team-page-preview/cantine-du-port");
    expect(init?.method).toBe("GET");
    expect(init?.headers).toEqual({ Authorization: "test-token" });
  });

  it("401 : erreur typée et refus annoncé sur le canal auth-refusal", async () => {
    const listener = vi.fn();
    setAuthRefusalListener(listener);
    mockFetch(new Response("{}", { status: 401 }));

    const err = await fetchTeamPagePreview("cantine-du-port").catch((e) => e);

    expect(err).toBeInstanceOf(TeamPagePreviewError);
    expect((err as TeamPagePreviewError).status).toBe(401);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("403 / 404 / 500 : erreur typée avec le statut, sans refus d'auth", async () => {
    const listener = vi.fn();
    setAuthRefusalListener(listener);

    for (const status of [403, 404, 500]) {
      vi.restoreAllMocks();
      mockFetch(new Response("{}", { status }));
      const err = await fetchTeamPagePreview("cantine-du-port").catch((e) => e);
      expect(err).toBeInstanceOf(TeamPagePreviewError);
      expect((err as TeamPagePreviewError).status).toBe(status);
    }
    expect(listener).not.toHaveBeenCalled();
  });

  it("panne de transport : status 0", async () => {
    mockFetch(() => Promise.reject(new TypeError("Failed to fetch")));

    const err = await fetchTeamPagePreview("cantine-du-port").catch((e) => e);

    expect(err).toBeInstanceOf(TeamPagePreviewError);
    expect((err as TeamPagePreviewError).status).toBe(0);
  });
});
