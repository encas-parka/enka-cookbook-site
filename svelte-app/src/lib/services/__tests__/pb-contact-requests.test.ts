/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-contact-requests` — contrat de la couche d'accès aux demandes de
 * contact des pages publiques (hors sync).
 *
 * Faux client PocketBase : aucun réseau. Contrats : lecture filtrée par
 * équipe et triée par dernière activité, update partiel de statut, suppression
 * owners, envoi de réponse par `pb.send` avec corps normalisé et borné,
 * lecture défensive de `messages` (fil à deux voix).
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
  archiveContactRequest,
  ContactReplyValidationError,
  ContactRequestsAuthRequiredError,
  getContactRequest,
  listTeamContactRequests,
  markContactRequestRead,
  normalizeContactReplyBody,
  parseContactMessages,
  removeContactRequest,
  replyToContactRequest,
  sortContactRequests,
  type ContactRequest,
} from "$lib/services/pb-contact-requests";
import type { TeamContactRequestsRecord } from "$lib/types/pb-generated";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";
const REQUEST_ID = "t12req000000001";

function requestRecord(
  overrides: Partial<TeamContactRequestsRecord> = {},
): TeamContactRequestsRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: REQUEST_ID,
    collectionId: "pbc_team_contact_requests",
    collectionName: "team_contact_requests",
    created: now,
    updated: now,
    team: TEAM_ID,
    senderName: "Camille Dupont",
    senderEmail: "camille@example.test",
    message: "Bonjour, pouvez-vous cuisiner samedi ?",
    subject: "",
    status: "new",
    messages: [],
    ...overrides,
  } as TeamContactRequestsRecord;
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

function trackWrites(fake: FakePocketBase) {
  const calls: Array<
    | { op: "update"; id: string; data: Record<string, unknown> }
    | { op: "delete"; id: string }
  > = [];
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    if (name !== "team_contact_requests") return api;
    return {
      ...api,
      update: (id: string, data: Record<string, unknown>) => {
        calls.push({ op: "update", id, data });
        return api.update(id, data);
      },
      delete: (id: string) => {
        calls.push({ op: "delete", id });
        return api.delete(id);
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
  vi.restoreAllMocks();
});

describe("pb-contact-requests — lecture", () => {
  it("liste les demandes de l'équipe uniquement, de la dernière activité à la plus ancienne", async () => {
    const fake = currentFakePb();
    const old = pbDate(new Date(Date.UTC(2026, 10, 1, 8)));
    const recent = pbDate(new Date(Date.UTC(2026, 11, 23, 18)));
    fake.seed("team_contact_requests", [
      requestRecord({ id: "req-old", team: TEAM_ID, updated: old }),
      requestRecord({ id: "req-other", team: OTHER_TEAM_ID, updated: recent }),
      requestRecord({ id: "req-recent", team: TEAM_ID, updated: recent }),
    ]);

    const items = await listTeamContactRequests(TEAM_ID);

    expect(items.map((item) => item.id)).toEqual(["req-recent", "req-old"]);
  });

  it("getContactRequest lit la demande par identifiant, échoue si absente", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);

    const found = await getContactRequest(REQUEST_ID);
    expect(found.senderEmail).toBe("camille@example.test");

    await expect(getContactRequest("req-inconnue")).rejects.toThrow();
  });

  it("lectures : requestKey null, l'auto-annulation du SDK n'aborde pas deux équipes", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    const original = fake.collection.bind(fake);
    const keys: Array<string | null | undefined> = [];
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_contact_requests") return api;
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
        getOne: (id: string, options?: { requestKey?: string | null }) => {
          keys.push(options?.requestKey);
          return api.getOne(id);
        },
      };
    });

    await listTeamContactRequests(TEAM_ID);
    await listTeamContactRequests(OTHER_TEAM_ID);
    await getContactRequest(REQUEST_ID);

    expect(keys).toEqual([null, null, null]);
  });
});

describe("pb-contact-requests — écriture", () => {
  it("markContactRequestRead : update partiel { status: read } seulement", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    const tracked = trackWrites(fake);

    const saved = await markContactRequestRead(REQUEST_ID);

    expect(tracked.calls).toEqual([
      { op: "update", id: REQUEST_ID, data: { status: "read" } },
    ]);
    expect(saved.status).toBe("read");
    expect(fake.records("team_contact_requests")[0]?.status).toBe("read");
  });

  it("archiveContactRequest : update partiel { status: archived }", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    const tracked = trackWrites(fake);

    const saved = await archiveContactRequest(REQUEST_ID);

    expect(tracked.calls).toEqual([
      { op: "update", id: REQUEST_ID, data: { status: "archived" } },
    ]);
    expect(saved.status).toBe("archived");
  });

  it("removeContactRequest : suppression réelle (aucun tombstone)", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    const tracked = trackWrites(fake);

    await removeContactRequest(REQUEST_ID);

    expect(tracked.calls).toEqual([{ op: "delete", id: REQUEST_ID }]);
    expect(fake.records("team_contact_requests")).toHaveLength(0);
  });

  it("écritures sans session : erreur typée, aucune écriture", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    signOut();

    await expect(markContactRequestRead(REQUEST_ID)).rejects.toBeInstanceOf(
      ContactRequestsAuthRequiredError,
    );
    await expect(archiveContactRequest(REQUEST_ID)).rejects.toBeInstanceOf(
      ContactRequestsAuthRequiredError,
    );
    await expect(removeContactRequest(REQUEST_ID)).rejects.toBeInstanceOf(
      ContactRequestsAuthRequiredError,
    );
    await expect(
      replyToContactRequest(REQUEST_ID, "Bonjour"),
    ).rejects.toBeInstanceOf(ContactRequestsAuthRequiredError);
    expect(fake.records("team_contact_requests")[0]?.status).toBe("new");
    expect(fake.sendCalls).toHaveLength(0);
  });
});

describe("pb-contact-requests — réponse", () => {
  it("envoie le corps normalisé à POST /api/enka/contact-reply", async () => {
    const fake = currentFakePb();

    await replyToContactRequest(
      REQUEST_ID,
      "  Merci !\r\n\r\nNous répondons samedi.  ",
    );

    expect(fake.sendCalls).toEqual([
      {
        path: "/api/enka/contact-reply",
        options: {
          method: "POST",
          body: {
            requestId: REQUEST_ID,
            body: "Merci !\n\nNous répondons samedi.",
          },
        },
      },
    ]);
  });

  it("refuse une réponse vide ou au-delà de 2000 caractères sans appel réseau", async () => {
    const fake = currentFakePb();

    await expect(
      replyToContactRequest(REQUEST_ID, "   \r\n "),
    ).rejects.toBeInstanceOf(ContactReplyValidationError);
    await expect(
      replyToContactRequest(REQUEST_ID, "x".repeat(2001)),
    ).rejects.toBeInstanceOf(ContactReplyValidationError);
    await expect(replyToContactRequest("", "Bonjour")).rejects.toBeInstanceOf(
      ContactReplyValidationError,
    );

    expect(fake.sendCalls).toHaveLength(0);

    await replyToContactRequest(REQUEST_ID, "x".repeat(2000));
    expect(fake.sendCalls).toHaveLength(1);
  });

  it("normalise les fins de ligne et les bords du corps", () => {
    expect(normalizeContactReplyBody(" a\r\nb\rc ")).toBe("a\nb\nc");
    expect(normalizeContactReplyBody("   ")).toBe("");
    expect(normalizeContactReplyBody(null)).toBe("");
  });
});

describe("pb-contact-requests — helpers purs", () => {
  it("parseContactMessages lit tableau, chaîne JSON et absence, sans exception", () => {
    const entries = [
      {
        at: "2026-12-24 09:00:00.000Z",
        author: "team",
        byName: "Owner",
        body: "Oui",
        emailOk: true,
      },
      {
        at: "2026-12-24 10:00:00.000Z",
        author: "visitor",
        byName: "",
        body: "Merci !",
        emailOk: true,
      },
    ];
    expect(parseContactMessages(entries)).toEqual([
      entries[0],
      { ...entries[1], emailOk: false },
    ]);
    expect(parseContactMessages(JSON.stringify(entries))).toEqual([
      entries[0],
      { ...entries[1], emailOk: false },
    ]);
    expect(parseContactMessages(null)).toEqual([]);
    expect(parseContactMessages("")).toEqual([]);
    expect(parseContactMessages("pas-du-json")).toEqual([]);
    expect(parseContactMessages({})).toEqual([]);
  });

  it("parseContactMessages : author absent ou inconnu vaut team, emailOk vrai seulement pour team", () => {
    expect(parseContactMessages([{ body: "seul" }])).toEqual([
      { at: "", author: "team", byName: "", body: "seul", emailOk: false },
    ]);
    expect(
      parseContactMessages([
        { author: "inconnu", body: "a", emailOk: true },
        { author: "team", body: "b", emailOk: true },
        { author: "team", body: "c", emailOk: false },
        { author: "visitor", body: "d", emailOk: false },
      ]),
    ).toEqual([
      { at: "", author: "team", byName: "", body: "a", emailOk: true },
      { at: "", author: "team", byName: "", body: "b", emailOk: true },
      { at: "", author: "team", byName: "", body: "c", emailOk: false },
      { at: "", author: "visitor", byName: "", body: "d", emailOk: false },
    ]);
  });

  it("sortContactRequests trie par updated desc puis created desc", () => {
    const oldest = pbDate(new Date(Date.UTC(2026, 9, 1, 8)));
    const old = pbDate(new Date(Date.UTC(2026, 11, 1, 8)));
    const recent = pbDate(new Date(Date.UTC(2026, 11, 23, 18)));
    const items = [
      requestRecord({ id: "a", updated: old, created: oldest }),
      requestRecord({ id: "b", updated: recent }),
      requestRecord({ id: "c", updated: old, created: old }),
    ] as ContactRequest[];

    expect(sortContactRequests(items).map((item) => item.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });
});
