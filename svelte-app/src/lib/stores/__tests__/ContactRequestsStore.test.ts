/**
 * @vitest-environment happy-dom
 */

/**
 * ContactRequestsStore — cache mémoire par équipe, TTL court, hors Dexie et
 * hors registre de sync (patron TeamPageStore).
 *
 * Contrats épinglés : TTL (pas de refetch dans la fenêtre, refetch après,
 * `force`), compteur `new` exact, erreurs lecture/écriture distinctes,
 * mutations qui mettent le cache à jour sans refetch, réponse relue côté
 * serveur, vidage au changement d'identité, résultat caduc ignoré si
 * l'identité change pendant un `await`, aucune table Dexie.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { db } from "$lib/db-sync/pb-sync";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import {
  contactRequestsStore,
  CONTACT_REQUESTS_CACHE_TTL_MS,
} from "$lib/stores/ContactRequestsStore.svelte";
import type {
  TeamContactRequestsRecord,
  TeamContactRequestsStatusOptions,
} from "$lib/types/pb-generated";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";
const OTHER_USER_ID = "t12user00000002";
const REQUEST_ID = "t12req000000001";
const NOW_MS = Date.parse("2026-12-24T09:00:00.000Z");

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
    message: "Bonjour !",
    subject: "",
    status: "new",
    messages: [],
    ...overrides,
  } as TeamContactRequestsRecord;
}

function signIn(userId = USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId } as never;
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetSessionRealtime("logout");
  const fake = currentFakePb();
  fake.reset();
  signIn();
  contactRequestsStore.softReset();
  contactRequestsStore.setIdentity(USER_ID);
});

afterEach(async () => {
  await resetSessionRealtime("logout");
  vi.restoreAllMocks();
});

describe("ContactRequestsStore — lecture et TTL", () => {
  it("load : met les demandes de l'équipe en cache et compte les new", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({ id: "req-new-1", status: "new" }),
      requestRecord({
        id: "req-read",
        status: "read",
        updated: pbDate(new Date(Date.UTC(2026, 11, 23, 9))),
      }),
      requestRecord({
        id: "req-new-2",
        status: "new",
        updated: pbDate(new Date(Date.UTC(2026, 11, 22, 9))),
      }),
      requestRecord({ id: "req-other-team", team: OTHER_TEAM_ID }),
    ]);

    await contactRequestsStore.load(TEAM_ID);

    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(true);
    expect(contactRequestsStore.items(TEAM_ID).map((r) => r.id)).toEqual([
      "req-new-1",
      "req-read",
      "req-new-2",
    ]);
    expect(contactRequestsStore.newCount(TEAM_ID)).toBe(2);
    expect(contactRequestsStore.findRequest(TEAM_ID, "req-read")?.status).toBe(
      "read",
    );
    expect(
      contactRequestsStore.findRequest(TEAM_ID, "req-other-team"),
    ).toBeNull();
    expect(contactRequestsStore.readError(TEAM_ID)).toBeNull();
  });

  it("dans le TTL, ne refetch pas ; après le TTL, refetch ; `force` contourne", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({ senderName: "Avant" }),
    ]);
    const now = vi.spyOn(Date, "now").mockReturnValue(NOW_MS);

    await contactRequestsStore.load(TEAM_ID);
    expect(contactRequestsStore.items(TEAM_ID)[0]?.senderName).toBe("Avant");

    fake.seed("team_contact_requests", [
      requestRecord({ senderName: "Après" }),
    ]);
    await contactRequestsStore.load(TEAM_ID);
    expect(contactRequestsStore.items(TEAM_ID)[0]?.senderName).toBe("Avant");

    now.mockReturnValue(NOW_MS + CONTACT_REQUESTS_CACHE_TTL_MS + 1);
    await contactRequestsStore.load(TEAM_ID);
    expect(contactRequestsStore.items(TEAM_ID)[0]?.senderName).toBe("Après");

    fake.seed("team_contact_requests", [
      requestRecord({ senderName: "Forcée" }),
    ]);
    await contactRequestsStore.load(TEAM_ID, { force: true });
    expect(contactRequestsStore.items(TEAM_ID)[0]?.senderName).toBe("Forcée");
  });

  it("échec de lecture : readError affichable, pas d'exception, writeError intact", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_contact_requests") return api;
      return {
        ...api,
        getFullList: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    await expect(contactRequestsStore.load(TEAM_ID)).resolves.toBeUndefined();

    expect(contactRequestsStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(contactRequestsStore.writeError).toBeNull();
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("l'erreur de lecture est portée par l'équipe : aucune fuite entre équipes", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({ team: OTHER_TEAM_ID }),
    ]);
    fake.failNextFetch("team_contact_requests", new TypeError("réseau"));

    await contactRequestsStore.load(TEAM_ID);

    expect(contactRequestsStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(contactRequestsStore.readError(OTHER_TEAM_ID)).toBeNull();

    await contactRequestsStore.load(OTHER_TEAM_ID);

    expect(contactRequestsStore.isLoaded(OTHER_TEAM_ID)).toBe(true);
    expect(contactRequestsStore.readError(OTHER_TEAM_ID)).toBeNull();
    // Relancer une autre équipe n'efface pas l'erreur de la première.
    expect(contactRequestsStore.readError(TEAM_ID)).toBe(
      "Serveur injoignable — données du cache",
    );
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("deux lectures concurrentes de deux équipes restent saines", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord(),
      requestRecord({ id: "req-other", team: OTHER_TEAM_ID }),
    ]);
    const gate = fake.deferFetch("team_contact_requests");

    expect(contactRequestsStore.isLoading(TEAM_ID)).toBe(false);
    const first = contactRequestsStore.load(TEAM_ID);
    const second = contactRequestsStore.load(OTHER_TEAM_ID);

    expect(contactRequestsStore.isLoading(TEAM_ID)).toBe(true);
    expect(contactRequestsStore.isLoading(OTHER_TEAM_ID)).toBe(true);

    gate.release();
    await Promise.all([first, second]);

    expect(contactRequestsStore.isLoading(TEAM_ID)).toBe(false);
    expect(contactRequestsStore.isLoading(OTHER_TEAM_ID)).toBe(false);
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(true);
    expect(contactRequestsStore.isLoaded(OTHER_TEAM_ID)).toBe(true);
    expect(contactRequestsStore.readError(TEAM_ID)).toBeNull();
    expect(contactRequestsStore.readError(OTHER_TEAM_ID)).toBeNull();
  });
});

describe("ContactRequestsStore — écriture et cache", () => {
  it("markRead : update partiel appliqué au cache sans refetch", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "new" })]);
    await contactRequestsStore.load(TEAM_ID);
    const fetchesBefore = fake.fetchCalls("team_contact_requests").length;

    await contactRequestsStore.markRead(TEAM_ID, REQUEST_ID);

    expect(contactRequestsStore.findRequest(TEAM_ID, REQUEST_ID)?.status).toBe(
      "read",
    );
    expect(contactRequestsStore.newCount(TEAM_ID)).toBe(0);
    expect(fake.fetchCalls("team_contact_requests").length).toBe(fetchesBefore);
    expect(fake.records("team_contact_requests")[0]?.status).toBe("read");
  });

  it("archive met le statut à jour et remove retire l'entrée du cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({ id: "req-1", status: "read" }),
      requestRecord({ id: "req-2", status: "new" }),
    ]);
    await contactRequestsStore.load(TEAM_ID);

    await contactRequestsStore.archive(TEAM_ID, "req-1");
    expect(contactRequestsStore.findRequest(TEAM_ID, "req-1")?.status).toBe(
      "archived",
    );

    await contactRequestsStore.remove(TEAM_ID, "req-1");
    expect(contactRequestsStore.findRequest(TEAM_ID, "req-1")).toBeNull();
    expect(contactRequestsStore.items(TEAM_ID).map((r) => r.id)).toEqual([
      "req-2",
    ]);
    expect(fake.records("team_contact_requests").map((r) => r.id)).toEqual([
      "req-2",
    ]);
  });

  it("échec d'écriture : writeError posé, exception relancée, cache inchangé", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "new" })]);
    await contactRequestsStore.load(TEAM_ID);
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_contact_requests") return api;
      return {
        ...api,
        update: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    await expect(
      contactRequestsStore.markRead(TEAM_ID, REQUEST_ID),
    ).rejects.toThrow("réseau indisponible");

    expect(contactRequestsStore.writeError).toContain("réseau indisponible");
    expect(contactRequestsStore.readError(TEAM_ID)).toBeNull();
    expect(contactRequestsStore.findRequest(TEAM_ID, REQUEST_ID)?.status).toBe(
      "new",
    );
  });

  it("reply : envoie la réponse puis relit la demande fraîche (messages + answered)", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    await contactRequestsStore.load(TEAM_ID);
    const sent: Array<{ path: string; body?: unknown }> = [];
    vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
      sent.push({ path, body: options?.body });
      const requestId = (options?.body as { requestId?: string } | undefined)
        ?.requestId;
      const reply = {
        at: pbDate(new Date()),
        author: "team",
        byName: "Owner",
        body: "Oui, samedi !",
        emailOk: true,
      };
      await fake.collection("team_contact_requests").update(requestId!, {
        status: "answered",
        messages: [reply],
      });
      return { ok: true } as never;
    });

    const fresh = await contactRequestsStore.reply(
      TEAM_ID,
      REQUEST_ID,
      "Oui, samedi !",
    );

    expect(sent).toEqual([
      {
        path: "/api/enka/contact-reply",
        body: { requestId: REQUEST_ID, body: "Oui, samedi !" },
      },
    ]);
    expect(fresh?.status).toBe("answered");
    const cached = contactRequestsStore.findRequest(TEAM_ID, REQUEST_ID);
    expect(cached?.status).toBe("answered");
    expect(Array.isArray(cached?.messages)).toBe(true);
    expect((cached?.messages as unknown[]).length).toBe(1);
  });

  it("reply en échec : writeError posé, exception relancée, aucune relecture", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    await contactRequestsStore.load(TEAM_ID);
    vi.spyOn(fake, "send").mockRejectedValue(
      new Error("L'envoi de la réponse a échoué."),
    );

    await expect(
      contactRequestsStore.reply(TEAM_ID, REQUEST_ID, "Oui"),
    ).rejects.toThrow("L'envoi de la réponse a échoué.");

    expect(contactRequestsStore.writeError).toContain("envoi");
    expect(contactRequestsStore.findRequest(TEAM_ID, REQUEST_ID)?.status).toBe(
      "read",
    );
  });

  it("reply : relecture en échec après réponse acceptée vide l'entrée de cache et rend null", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    await contactRequestsStore.load(TEAM_ID);
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(true);
    vi.spyOn(fake, "send").mockResolvedValue({ ok: true } as never);
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_contact_requests") return api;
      return {
        ...api,
        getOne: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const fresh = await contactRequestsStore.reply(TEAM_ID, REQUEST_ID, "Oui");

    expect(fresh).toBeNull();
    expect(contactRequestsStore.writeError).toBeNull();
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
    expect(contactRequestsStore.items(TEAM_ID)).toEqual([]);
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("ContactRequestsStore — identité et absence de Dexie", () => {
  it("changement d'identité : vide tout le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    await contactRequestsStore.load(TEAM_ID);
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(true);

    contactRequestsStore.setIdentity(OTHER_USER_ID);

    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
    expect(contactRequestsStore.items(TEAM_ID)).toEqual([]);
    expect(contactRequestsStore.newCount(TEAM_ID)).toBe(0);

    contactRequestsStore.clearIdentity();
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("une lecture en vol d'une identité quittée n'écrit pas le cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    const original = fake.collection.bind(fake);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_contact_requests") return api;
      return {
        ...api,
        async getFullList(options?: { filter?: string }) {
          await gate;
          return api.getFullList(options);
        },
      };
    });

    const pending = contactRequestsStore.load(TEAM_ID);
    contactRequestsStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
    expect(contactRequestsStore.items(TEAM_ID)).toEqual([]);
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
      if (name !== "team_contact_requests") return api;
      return {
        ...api,
        async getFullList() {
          await gate;
          throw new TypeError("réseau indisponible");
        },
      };
    });

    const pending = contactRequestsStore.load(TEAM_ID);
    contactRequestsStore.setIdentity(OTHER_USER_ID);
    release();
    await pending;

    expect(contactRequestsStore.readError(TEAM_ID)).toBeNull();
    expect(contactRequestsStore.isLoading(TEAM_ID)).toBe(false);
    expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(false);
  });

  it("aucune table Dexie créée", async () => {
    const fake = currentFakePb();
    const tablesBefore = db.tables.map((table) => table.name).sort();
    fake.seed("team_contact_requests", [requestRecord()]);

    await contactRequestsStore.load(TEAM_ID);
    await contactRequestsStore.markRead(TEAM_ID, REQUEST_ID);

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect("teamContactRequests" in db).toBe(false);
  });
});
