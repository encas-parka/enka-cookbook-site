/**
 * @vitest-environment happy-dom
 */

/**
 * ContactRequestsStore — SSE de session comme signal de refetch.
 *
 * Seam : vrai store + FakePocketBase (hors sync, hors registre). Contrats
 * épinglés :
 *  - déclaration `team_contact_requests/*` posée au superviseur de session
 *    via `declare` (aucun `pb.collection().subscribe()` direct), accusée ;
 *  - `create` et `update` déclenchent `load(teamId, { force: true })` ;
 *  - le payload n'est jamais lu ni appliqué : seul `action` et
 *    `record.team` sont parcourus, le cache reflète la relecture serveur ;
 *  - une équipe sans entrée en cache ne déclenche rien (TTL/chargement
 *    initial font foi) ;
 *  - reset de session retire la déclaration et neutralise une livraison
 *    tardive ; un mandat périmé (identité changée) est ignoré.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import {
  contactRequestsStore,
  contactRequestEventTeamId,
} from "$lib/stores/ContactRequestsStore.svelte";
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { armIdentityBarrier } from "$lib/db-sync/identity-barrier";
import type { TeamContactRequestsRecord } from "$lib/types/pb-generated";

const KEY = "team_contact_requests";
const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";

function requestRecord(
  overrides: Partial<TeamContactRequestsRecord> = {},
): TeamContactRequestsRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: "t12req000000001",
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

function declarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) => declaration.key === KEY) ?? []
  );
}

function declared(): boolean {
  return peekSessionRealtime()?.has(KEY) ?? false;
}

async function waitForDeclared(): Promise<void> {
  await waitForCondition(
    () => declared() && declarations().some((d) => d.state === "acked"),
    "la déclaration team_contact_requests est accusée",
  );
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

describe("ContactRequestsStore — déclaration SSE de session", () => {
  it("create puis update déclenchent un load forcé, le cache reflète le serveur", async () => {
    const fake = currentFakePb();
    const first = requestRecord({ id: "req-first" });
    fake.seed("team_contact_requests", [first]);
    await contactRequestsStore.load(TEAM_ID);
    await waitForDeclared();

    expect(declarations().map((d) => d.topic)).toEqual([
      "team_contact_requests/*",
    ]);

    // Cache frais (< TTL) : seul `force` relance un fetch.
    const loadSpy = vi.spyOn(contactRequestsStore, "load");

    // create : le serveur porte une nouvelle demande, l'événement aussi —
    // seul le refetch décide du contenu du cache.
    const created = requestRecord({
      id: "req-created",
      senderName: "Visiteur B",
    });
    fake.seed("team_contact_requests", [first, created]);
    fake.emit("team_contact_requests", "create", {
      ...created,
      senderName: "Payload create ignoré",
    });
    await waitForCondition(
      () =>
        contactRequestsStore.findRequest(TEAM_ID, "req-created")?.senderName ===
        "Visiteur B",
      "le create déclenche un refetch",
    );

    expect(
      contactRequestsStore.findRequest(TEAM_ID, "req-created")?.senderName,
    ).toBe("Visiteur B");

    // update : la conversation ajoute un message ; le payload ne l'écrit pas.
    const updated = requestRecord({
      id: "req-created",
      senderName: "Visiteur B v2",
      status: "answered",
      messages: [
        {
          at: pbDate(new Date()),
          author: "team",
          byName: "Owner",
          body: "Réponse serveur",
          emailOk: true,
        },
      ],
    });
    fake.seed("team_contact_requests", [first, updated]);
    fake.emit("team_contact_requests", "update", {
      ...updated,
      senderName: "Payload update ignoré",
    });
    await waitForCondition(
      () =>
        contactRequestsStore.findRequest(TEAM_ID, "req-created")?.status ===
        "answered",
      "l'update déclenche un refetch",
    );

    expect(loadSpy).toHaveBeenNthCalledWith(1, TEAM_ID, { force: true });
    expect(loadSpy).toHaveBeenNthCalledWith(2, TEAM_ID, { force: true });
    expect(
      contactRequestsStore.findRequest(TEAM_ID, "req-created")?.senderName,
    ).toBe("Visiteur B v2");
    expect(
      contactRequestsStore.findRequest(TEAM_ID, "req-created")?.status,
    ).toBe("answered");
  });

  it("une équipe sans entrée en cache ne déclenche rien", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);
    await contactRequestsStore.load(TEAM_ID);
    await waitForDeclared();

    const loadSpy = vi.spyOn(contactRequestsStore, "load");
    const fetchesBefore = fake.fetchCalls("team_contact_requests").length;

    fake.emit("team_contact_requests", "create", {
      id: "req-other",
      team: OTHER_TEAM_ID,
    });
    // Observation bornée : une équipe jamais consultée n'a pas de cache à
    // rafraîchir (son premier `load` fera foi).
    await waitForTick(5);

    expect(loadSpy).not.toHaveBeenCalled();
    expect(fake.fetchCalls("team_contact_requests")).toHaveLength(
      fetchesBefore,
    );
    expect(contactRequestsStore.isLoaded(OTHER_TEAM_ID)).toBe(false);
  });

  it("le payload n'est pas lu : seuls action et record.team sont parcourus", () => {
    const reads: string[] = [];
    const record = new Proxy<{ team: string }>(
      { team: TEAM_ID },
      {
        get(target, prop, receiver) {
          reads.push(String(prop));
          if (prop === "team") return target.team;
          throw new Error(`champ de payload lu : ${String(prop)}`);
        },
      },
    );

    expect(contactRequestEventTeamId({ action: "create", record })).toBe(
      TEAM_ID,
    );
    expect(contactRequestEventTeamId({ action: "update", record })).toBe(
      TEAM_ID,
    );
    expect(reads).toEqual(["team", "team"]);

    // Actions non utiles et enveloppes invalides : aucun signal.
    expect(contactRequestEventTeamId({ action: "delete", record })).toBeNull();
    expect(reads).toEqual(["team", "team"]);
    expect(contactRequestEventTeamId({ action: "create" })).toBeNull();
    expect(
      contactRequestEventTeamId({ action: "update", record: {} }),
    ).toBeNull();
    expect(contactRequestEventTeamId(null)).toBeNull();
  });

  it("le reset de session retire la déclaration ; une livraison tardive n'agit plus", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);

    // Capture l'écouteur réellement branché : la livraison déjà en file que
    // le SDK peut encore remettre au handler après le reset.
    const originalCollection = fake.collection;
    let lateListener: ((event: unknown) => void) | null = null;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "team_contact_requests") return collection;
      const originalSubscribe = collection.subscribe;
      collection.subscribe = (topic, cb, options) => {
        lateListener = cb as (event: unknown) => void;
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      await contactRequestsStore.load(TEAM_ID);
      await waitForDeclared();
      expect(lateListener).not.toBeNull();

      const inFlight = lateListener!;
      const fetchesBefore = fake.fetchCalls("team_contact_requests").length;

      await resetSessionRealtime("logout");
      await waitForTick(3);

      expect(declared()).toBe(false);
      expect(declarations()).toEqual([]);

      inFlight({ action: "create", record: { team: TEAM_ID } });
      await waitForTick(5);

      expect(fake.fetchCalls("team_contact_requests")).toHaveLength(
        fetchesBefore,
      );
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("une livraison dont le mandat est périmé (identité changée) est ignorée", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord()]);

    const originalCollection = fake.collection;
    let listener: ((event: unknown) => void) | null = null;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "team_contact_requests") return collection;
      const originalSubscribe = collection.subscribe;
      collection.subscribe = (topic, cb, options) => {
        listener = cb as (event: unknown) => void;
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      await contactRequestsStore.load(TEAM_ID);
      await waitForDeclared();
      expect(listener).not.toBeNull();

      const fetchesBefore = fake.fetchCalls("team_contact_requests").length;

      // La déclaration existe encore (fenêtre avant le reset du superviseur),
      // mais la barrière a été armée par le changement d'identité : le mandat
      // capturé à la déclaration est périmé. Le cache a toujours son entrée,
      // donc seule la garde de mandat empêche le refetch.
      armIdentityBarrier();
      expect(declared()).toBe(true);
      expect(contactRequestsStore.isLoaded(TEAM_ID)).toBe(true);

      listener!({ action: "update", record: { team: TEAM_ID } });
      await waitForTick(5);

      expect(fake.fetchCalls("team_contact_requests")).toHaveLength(
        fetchesBefore,
      );
    } finally {
      fake.collection = originalCollection;
    }
  });
});
