/**
 * @vitest-environment happy-dom
 */

/**
 * EventMaterielStore.syncRevalidate — révalidation scoppée au resync (C2).
 *
 * Pins the contract: while an event page is open, a network return catches
 * up the active event's rows WITHOUT reload (scoped delta honoring the
 * scoped cursor — rows added by other participants during the outage land
 * in the reactive items the page renders from); with no active event the
 * method is a SILENT no-op (no request, no warning) — the resync fires
 * app-wide and "no event open" is the normal state, not an error.
 *
 * Exercises the real chain: FakePocketBase transport → runFetch delta →
 * Dexie upsert → bridgeToMapFiltered liveQuery → SvelteMap.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import type { FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeEventMaterielRecord,
  makeLoanRecord,
  makeMaterielRecord,
  TEST_EM_ALLOC_ID,
  TEST_EM_ALLOC2_ID,
  TEST_EM_LOANITEM_ID,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
} from "./harness/fixtures";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import {
  armIdentityBarrier,
  db,
  pb,
  resetIdentityBarrier,
} from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
  reconcileSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { derivePbId } from "$lib/utils/pb-id";

/** Déclarations de session du scope `event_materiel` (topic préfixé). */
function materielDeclarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) =>
        declaration.topic.startsWith("event_materiel/"),
      ) ?? []
  );
}

function materielLive(): boolean {
  const keys = materielDeclarations().map((declaration) => declaration.key);
  if (keys.length === 0) return false;
  return peekSessionRealtime()?.supervisor.liveFor(keys) ?? false;
}

/** Second event — scope-leak probe (never opened by the store). */
const OTHER_EVENT_ID = "t07event0000002";
const OTHER_ROW_ID = "t07evem00000003";

/**
 * Capture les `subscribe()` réellement passés au transport, filtre serveur
 * inclus — l'état « enregistrée » se lit là avant que le stub n'évalue.
 */
function recordSubscriptions(fakePb: FakePocketBase): {
  calls: Array<{ topic: string; filter?: string }>;
  restore(): void;
} {
  const originalCollection = fakePb.collection;
  const calls: Array<{ topic: string; filter?: string }> = [];
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== "event_materiel") return collection;
    const originalSubscribe = collection.subscribe.bind(collection);
    collection.subscribe = (topic, cb, options) => {
      calls.push({ topic, filter: options?.filter });
      return originalSubscribe(topic, cb, options);
    };
    return collection;
  } as typeof fakePb.collection;
  return {
    calls,
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

// Fixed PB datetimes — the delta cursor is the whole contract.
const T0 = pbDate(new Date("2026-06-08T10:00:00.000Z"));
const T1 = pbDate(new Date("2026-06-08T11:30:00.000Z"));

/**
 * Fait rejeter la PREMIÈRE souscription SSE d'une collection, puis laisse
 * passer les suivantes — simule un login/init hors-ligne dont le submit
 * initial a échoué (le SDK ne retente jamais tout seul).
 */
function failFirstSubscription(
  fakePb: FakePocketBase,
  collectionName: string,
): { restore(): void } {
  const originalCollection = fakePb.collection;
  let failed = false;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== collectionName) return collection;
    const originalSubscribe = collection.subscribe.bind(collection);
    collection.subscribe = (topic, cb, options) => {
      if (!failed) {
        failed = true;
        return Promise.reject(
          Object.assign(new Error("subscribe refused"), { status: 400 }),
        );
      }
      return originalSubscribe(topic, cb, options);
    };
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

/**
 * `vi.spyOn(console, …)` ne capture pas les appels émis depuis les modules
 * transformés (vite-node) — wrap manuel, lui, voit tout.
 */
function captureConsole(method: "log" | "warn"): {
  lines: string[];
  restore(): void;
} {
  const lines: string[] = [];
  const orig = console[method].bind(console);
  console[method] = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
    orig(...args);
  };
  return {
    lines,
    restore: () => {
      console[method] = orig;
    },
  };
}

// Les déclarations realtime vivent pour la session : le singleton du foyer
// doit être vidé entre deux cas, sinon les scopes des cas précédents sont
// resoumis au premier `reconcile()` du cas suivant.
beforeEach(async () => {
  await resetSessionRealtime("logout");
});

describe("EventMaterielStore.syncRevalidate — sans event actif", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("no-op silencieux : aucune requête émise, aucun avertissement", async () => {
    // Singleton vierge : aucun initializeForEvent n'a posé de scope.
    const fakePb = currentFakePb();
    const collectionSpy = vi.spyOn(fakePb, "collection");
    const warns = captureConsole("warn");

    await eventMaterielStore.syncRevalidate();

    expect(collectionSpy).not.toHaveBeenCalled();
    expect(warns.lines).toEqual([]);

    collectionSpy.mockRestore();
    warns.restore();
  });
});

describe("EventMaterielStore.syncRevalidate — event actif", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("rattrape sans reload les rows manquées de l'event actif, sans toucher aux autres events", async () => {
    const fakePb = currentFakePb();

    // État de départ : un header de l'event actif, vu à l'ouverture de la
    // page (initialFetch pose le curseur scoppé à T0).
    fakePb.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForCondition(
      () => eventMaterielStore.items.length === 1,
      "le header du scope est propagé",
    );
    expect(eventMaterielStore.items.length).toBe(1);

    // Pendant la coupure (SSE mort, pas de push) : un autre participant
    // apporte une row sur l'event actif ; un tiers en apporte une sur un
    // AUTRE event — le fetch scoppé ne doit ramener que la première.
    fakePb.putRecord(
      "event_materiel",
      makeEventMaterielRecord({
        id: "t07evem00000002",
        eventId: TEST_EVENT_ID,
        updated: T1,
        name: "Apport autre participant",
      }),
    );
    fakePb.putRecord(
      "event_materiel",
      makeEventMaterielRecord({
        id: "t07evem00000003",
        eventId: OTHER_EVENT_ID,
        updated: T1,
        name: "Row d'un autre event",
      }),
    );

    const logs = captureConsole("log");
    await eventMaterielStore.syncRevalidate();
    await waitForCondition(
      () => eventMaterielStore.items.length === 2,
      "la row manquée entre dans les items",
    );
    logs.restore();

    // La row manquée est visible dans les items que rend la page…
    const names = eventMaterielStore.items.map((i) => i.name).sort();
    expect(names).toEqual(["Apport autre participant", "Tables pliantes"]);
    // …et le scope ne fuit pas : la row de l'autre event n'est jamais venue.
    expect(await db.eventMateriels.get("t07evem00000003")).toBeUndefined();
    expect(await db.eventMateriels.get("t07evem00000002")).toBeDefined();

    // Le fetch delta scoppé est passé par runFetch (format du log d'acceptance).
    expect(logs.lines).toContainEqual(
      expect.stringMatching(
        new RegExp(
          `^\\[pb-sync\\] event_materiel:${TEST_EVENT_ID}: fetching with filter=`,
        ),
      ),
    );
  });
});

describe("EventMaterielStore — périmètre realtime (ADR 0007 — filtrage serveur des souscriptions event-scoped)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await eventMaterielStore.destroy();
  });

  it("une modification d'un autre event n'entre pas dans le cache", async () => {
    const fake = currentFakePb();
    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
      }),
      makeEventMaterielRecord({
        id: OTHER_ROW_ID,
        eventId: OTHER_EVENT_ID,
        name: "Row d'un autre event",
      }),
    ]);

    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForCondition(
      () => eventMaterielStore.isRealtimeActive,
      "la souscription du scope est vivante",
    );
    expect(eventMaterielStore.isRealtimeActive).toBe(true);
    // Le fetch est scoppé : la row de l'autre event n'est pas dans le cache.
    expect(await db.eventMateriels.get(OTHER_ROW_ID)).toBeUndefined();

    // Mutation SSE de l'autre event : le filtre serveur la rejette.
    fake.emit(
      "event_materiel",
      "update",
      makeEventMaterielRecord({
        id: OTHER_ROW_ID,
        eventId: OTHER_EVENT_ID,
        name: "Row d'un autre event modifiée",
        updated: T1,
      }),
    );
    // Contrôle positif : une mutation du même event est bien livrée.
    fake.emit(
      "event_materiel",
      "create",
      makeEventMaterielRecord({
        id: "t07evem00000004",
        eventId: TEST_EVENT_ID,
        name: "Row du même event",
        updated: T1,
      }),
    );
    await waitForCondition(
      async () =>
        (await db.eventMateriels.get("t07evem00000004")) !== undefined,
      "la row du scope est miroitée",
    );

    expect(await db.eventMateriels.get(OTHER_ROW_ID)).toBeUndefined();
    expect(await db.eventMateriels.get("t07evem00000004")).toBeDefined();
  });

  it("une souscription rejetée reste déclarée et la réconciliation la rejoue", async () => {
    const fake = currentFakePb();
    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
      }),
    ]);

    const first = failFirstSubscription(fake, "event_materiel");
    try {
      await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      await waitForCondition(
        () =>
          materielDeclarations().some(
            (declaration) => declaration.state === "unacked",
          ),
        "la souscription rejetée est enregistrée (unacked)",
      );
      // Rejet de protocole : enregistrée mais non vivante.
      expect(materielDeclarations().length).toBeGreaterThan(0);
      expect(materielLive()).toBe(false);
    } finally {
      first.restore();
    }

    // Le superviseur rejoue la déclaration à la réconciliation suivante.
    await reconcileSessionRealtime();
    await waitForCondition(
      () => materielLive(),
      "le participant redevient vivant",
    );
    expect(materielDeclarations().length).toBeGreaterThan(0);
    expect(materielLive()).toBe(true);

    // Preuve de bout en bout : le serveur (stub) délivre le scope courant.
    fake.emit(
      "event_materiel",
      "create",
      makeEventMaterielRecord({
        id: "t07evem00000007",
        eventId: TEST_EVENT_ID,
        updated: T1,
      }),
    );
    await waitForCondition(
      async () =>
        (await db.eventMateriels.get("t07evem00000007")) !== undefined,
      "la row émise par le serveur est miroitée",
    );
    expect(await db.eventMateriels.get("t07evem00000007")).toBeDefined();

    // Un reset de session invalide la déclaration ; le ré-armement la
    // restaure.
    await resetSessionRealtime("logout");
    expect(eventMaterielStore.isRealtimeActive).toBe(false);
    await eventMaterielStore.purgeLocal();
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    expect(eventMaterielStore.isRealtimeActive).toBe(true);
  });

  it("changer d'event ferme l'ancien filtre et enregistre le nouveau, sans doublon", async () => {
    const fake = currentFakePb();
    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
      }),
      makeEventMaterielRecord({
        id: OTHER_ROW_ID,
        eventId: OTHER_EVENT_ID,
        name: "Row B",
      }),
    ]);
    const subs = recordSubscriptions(fake);

    try {
      await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      await waitForCondition(
        () => subs.calls.length === 1,
        "la souscription du scope est posée",
      );
      expect(subs.calls).toHaveLength(1);
      expect(subs.calls[0].filter).toBe(
        pb.filter("eventId = {:eventId}", { eventId: TEST_EVENT_ID }),
      );

      // Ré-initialiser le même event ne ré-abonne pas.
      await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      expect(subs.calls).toHaveLength(1);

      // Changement d'event : une seule nouvelle inscription, au filtre de B.
      await eventMaterielStore.initializeForEvent(OTHER_EVENT_ID);
      await waitForCondition(
        () => subs.calls.length === 2,
        "le réabonnement au nouveau scope est posé",
      );
      expect(subs.calls).toHaveLength(2);
      expect(subs.calls[1].filter).toBe(
        pb.filter("eventId = {:eventId}", { eventId: OTHER_EVENT_ID }),
      );
    } finally {
      subs.restore();
    }

    // L'ancien filtre ne délivre plus ; celui du nouvel event, si.
    fake.emit(
      "event_materiel",
      "create",
      makeEventMaterielRecord({
        id: "t07evem00000005",
        eventId: TEST_EVENT_ID,
        name: "Mutation A",
        updated: T1,
      }),
    );
    fake.emit(
      "event_materiel",
      "create",
      makeEventMaterielRecord({
        id: "t07evem00000006",
        eventId: OTHER_EVENT_ID,
        name: "Mutation B",
        updated: T1,
      }),
    );
    await waitForCondition(
      async () =>
        (await db.eventMateriels.get("t07evem00000006")) !== undefined,
      "la row du nouveau scope est miroitée",
    );

    expect(await db.eventMateriels.get("t07evem00000005")).toBeUndefined();
    expect(await db.eventMateriels.get("t07evem00000006")).toBeDefined();
  });

  it("deux initializeForEvent entrelacés : seule la dernière abonne son filtre", async () => {
    const fake = currentFakePb();
    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
      }),
      makeEventMaterielRecord({
        id: OTHER_ROW_ID,
        eventId: OTHER_EVENT_ID,
      }),
    ]);

    const calls: Array<string | undefined> = [];
    const originalCollection = fake.collection;
    let releaseFirst!: () => void;
    let deferred = true;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "event_materiel") return collection;
      const originalGetFullList = collection.getFullList.bind(collection);
      const originalSubscribe = collection.subscribe.bind(collection);
      collection.getFullList = (options) => {
        if (deferred && options?.filter?.includes(TEST_EVENT_ID)) {
          deferred = false;
          return new Promise((resolve) => {
            releaseFirst = () => resolve(originalGetFullList(options));
          });
        }
        return originalGetFullList(options);
      };
      collection.subscribe = (topic, cb, options) => {
        calls.push(options?.filter);
        return originalSubscribe(topic, cb, options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      const first = eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      await waitForTick(1); // laisse la première init atteindre son fetch différé
      const second = eventMaterielStore.initializeForEvent(OTHER_EVENT_ID);
      await second;
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: OTHER_EVENT_ID }),
      ]);

      // L'init dépassée se réveille : elle abandonne au lieu de ré-armer
      // l'ancien event (la garde reste tenue jusqu'à sa sortie).
      releaseFirst();
      await first;
      expect(calls).toEqual([
        pb.filter("eventId = {:eventId}", { eventId: OTHER_EVENT_ID }),
      ]);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("une purge pendant une init en vol ne ré-arme ni l'event ni sa souscription", async () => {
    const fake = currentFakePb();
    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    const subs = recordSubscriptions(fake);
    const originalCollection = fake.collection;
    let releaseFirst!: () => void;
    let deferred = true;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name !== "event_materiel") return collection;
      const originalGetFullList = collection.getFullList.bind(collection);
      collection.getFullList = (options) => {
        if (deferred && options?.filter?.includes(TEST_EVENT_ID)) {
          deferred = false;
          return new Promise((resolve) => {
            releaseFirst = () => resolve(originalGetFullList(options));
          });
        }
        return originalGetFullList(options);
      };
      return collection;
    } as typeof fake.collection;

    try {
      const first = eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      await waitForCondition(
        () => typeof releaseFirst === "function",
        "la première passe est bloquée dans son fetch",
      );
      await eventMaterielStore.purgeLocal();
      releaseFirst();

      await expect(first).resolves.toBe("stale");
      // Aucun abonnement de l'event purgé ne survit à la purge.
      expect(subs.calls).toEqual([]);
      expect(eventMaterielStore.error).toBeNull();
    } finally {
      fake.collection = originalCollection;
      subs.restore();
    }
  });

  it("un échec de transition libère la garde (try/finally)", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_materiel") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = (options) => {
          if (options?.filter?.includes(TEST_EVENT_ID)) {
            throw new Error("fetch boom");
          }
          return originalGetFullList(options);
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
      expect(eventMaterielStore.error).toContain("fetch boom");
    } finally {
      fake.collection = originalCollection;
    }

    // Garde libérée : une nouvelle initialisation du scope courant aboutit.
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    expect(eventMaterielStore.isRealtimeActive).toBe(true);
  });
});

/** Réseau coupé sur `event_materiel` : chaque `getFullList` rejette. */
function rejectMaterielFetches(fakePb: FakePocketBase): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === "event_materiel") {
      collection.getFullList = () =>
        Promise.reject(new TypeError("réseau indisponible"));
    }
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

/**
 * Verdict d'initialisation (ADR 0009 — init d'une page event) : le pont est ouvert avant le fetch,
 * donc du cache rend `stale` malgré l'échec ; `failed` exige l'absence des
 * deux, et `retry` rétablit sans navigation.
 */
describe("EventMaterielStore — verdict d'initialisation (ADR 0009 — init d'une page event)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  afterEach(async () => {
    await eventMaterielStore.destroy();
  });

  it("ready : le fetch réussi marque le périmètre", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);

    await expect(
      eventMaterielStore.initializeForEvent(TEST_EVENT_ID),
    ).resolves.toBe("ready");
    await waitForCondition(
      () => eventMaterielStore.items.length === 1,
      "le périmètre ready est propagé",
    );
    expect(eventMaterielStore.items).toHaveLength(1);
    expect(eventMaterielStore.isInitialized).toBe(true);
  });

  it("stale : le cache reste rendu quand le réseau échoue", async () => {
    await db.eventMateriels.bulkPut([
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    const offline = rejectMaterielFetches(currentFakePb());
    try {
      await expect(
        eventMaterielStore.initializeForEvent(TEST_EVENT_ID),
      ).resolves.toBe("stale");
      await waitForCondition(
        () => eventMaterielStore.items.length === 1,
        "cache event_materiel rendu sans réseau",
      );
      expect(eventMaterielStore.isInitialized).toBe(false);
    } finally {
      offline.restore();
    }
  });

  it("une passe abandonnée rend stale sans erreur ni abonnement", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    fake.collection = function (name: string) {
      const collection = originalCollection.call(fake, name);
      if (name === "event_materiel") {
        const originalGetFullList = collection.getFullList.bind(collection);
        collection.getFullList = async (options) => {
          const rows = await originalGetFullList(options);
          // Purge intercalée entre la réponse réseau et l'écriture locale.
          armIdentityBarrier();
          return rows;
        };
      }
      return collection;
    } as typeof fake.collection;

    try {
      await expect(
        eventMaterielStore.initializeForEvent(TEST_EVENT_ID),
      ).resolves.toBe("stale");
      expect(eventMaterielStore.error).toBeNull();
      expect(eventMaterielStore.isInitialized).toBe(false);
    } finally {
      fake.collection = originalCollection;
      resetIdentityBarrier();
    }
  });

  it("failed : ni cache ni réseau, puis retry rétablit sans navigation", async () => {
    const fake = currentFakePb();
    const offline = rejectMaterielFetches(fake);
    try {
      await expect(
        eventMaterielStore.initializeForEvent(TEST_EVENT_ID),
      ).resolves.toBe("failed");
      expect(eventMaterielStore.items).toHaveLength(0);
      expect(eventMaterielStore.error).toBeTruthy();
    } finally {
      offline.restore();
    }

    fake.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    await expect(eventMaterielStore.retry(TEST_EVENT_ID)).resolves.toBe(
      "ready",
    );
    await waitForCondition(
      () => eventMaterielStore.items.length === 1,
      "row arrivée au retry",
    );
    expect(eventMaterielStore.isInitialized).toBe(true);
  });
});

/**
 * Projection d'un prêt : `syncFromLoan` et `addHeaderWithAllocation`
 * écrivent en UN lot transactionnel. Un rejeu ne duplique rien (appariement
 * stable + ids dérivés) ; un échec de la seconde ligne n'en laisse aucune.
 */
describe("EventMaterielStore — projections de prêt atomiques", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  afterEach(async () => {
    await eventMaterielStore.destroy();
  });

  const loanItem = (quantity: number) => ({
    materielId: TEST_MATERIEL_ID,
    materielName: "Gastro 1/1",
    quantity,
  });

  function seedProjection(quantity = 1): void {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        name: "Gastro 1/1",
        quantity,
        updated: T0,
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC_ID,
        eventId: TEST_EVENT_ID,
        name: "Gastro 1/1",
        quantity,
        status: "confirmed",
        groupId: TEST_EM_HEADER_ID,
        sourceMaterielId: TEST_MATERIEL_ID,
        loanId: TEST_LOAN_ID,
        updated: T0,
      }),
    ]);
  }

  it("syncFromLoan met à jour les quantités et ne duplique pas au rejeu", async () => {
    seedProjection(1);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);

    await eventMaterielStore.syncFromLoan(
      TEST_LOAN_ID,
      TEST_EVENT_ID,
      [loanItem(3)],
      "test-user",
      "Team One",
      "test-user",
    );

    let items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(2);
    const allocation = items.find((i) => i.groupId);
    expect(allocation?.quantity).toBe(3);

    // Même rejeu : appariement stable, aucune ligne ajoutée.
    await eventMaterielStore.syncFromLoan(
      TEST_LOAN_ID,
      TEST_EVENT_ID,
      [loanItem(3)],
      "test-user",
      "Team One",
      "test-user",
    );
    items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(2);

    // Nouveau matériel sans header : besoin + apport créés ensemble.
    await eventMaterielStore.syncFromLoan(
      TEST_LOAN_ID,
      TEST_EVENT_ID,
      [
        loanItem(3),
        { materielId: "t12mater0000002", materielName: "Table", quantity: 2 },
      ],
      "test-user",
      "Team One",
      "test-user",
    );
    items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(4);

    await eventMaterielStore.syncFromLoan(
      TEST_LOAN_ID,
      TEST_EVENT_ID,
      [
        loanItem(3),
        { materielId: "t12mater0000002", materielName: "Table", quantity: 2 },
      ],
      "test-user",
      "Team One",
      "test-user",
    );
    items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(4);
  });

  it("syncFromLoan : échec de la seconde ligne → rien n'est committé", async () => {
    currentFakePb().seed("event_materiel", []);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    // Index 0 = header auto-créé, index 1 = allocation.
    currentFakePb().failBatchAt("event_materiel", 1);

    await expect(
      eventMaterielStore.syncFromLoan(
        TEST_LOAN_ID,
        TEST_EVENT_ID,
        [loanItem(2)],
        "test-user",
        "Team One",
        "test-user",
      ),
    ).rejects.toThrow(/Batch transaction failed/);

    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);
  });

  it("addHeaderWithAllocation : les deux créations committent ou échouent ensemble", async () => {
    currentFakePb().seed("event_materiel", []);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);

    const created = await eventMaterielStore.addHeaderWithAllocation(
      {
        eventId: TEST_EVENT_ID,
        name: "Table",
        quantity: 2,
        type: "other",
      },
      { status: "confirmed", who: "test-user" },
      "test-user",
    );
    expect(created.allocation.groupId).toBe(created.header.id);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(2);

    // Une création suivante échoue à l'apport : le besoin ne survit pas.
    currentFakePb().failBatchAt("event_materiel", 1);
    await expect(
      eventMaterielStore.addHeaderWithAllocation(
        {
          eventId: TEST_EVENT_ID,
          name: "Chaise",
          quantity: 4,
          type: "other",
        },
        { status: "confirmed", who: "test-user" },
        "test-user",
      ),
    ).rejects.toThrow(/Batch transaction failed/);

    const items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(2);
    expect(items.some((i) => i.name === "Chaise")).toBe(false);
  });
});

/**
 * Cache froid : la projection d'un prêt n'est pas dans Dexie (événement jamais
 * ouvert) et une version antérieure a créé ses lignes avec des ids aléatoires.
 * La lecture serveur ciblée par `loanId` doit les apparier avant de planifier,
 * sinon la mise à jour créerait un doublon.
 */
describe("EventMaterielStore — projection de prêt à cache froid", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  afterEach(async () => {
    await materielStore.destroy();
    await eventMaterielStore.destroy();
  });

  it("apparie la projection legacy par relecture serveur, sans doublon", async () => {
    const legacyAllocationId = "legacyalloc0001";
    const loanItem = {
      materielId: TEST_MATERIEL_ID,
      materielName: "Gastro 1/1",
      quantity: 1,
    };
    currentFakePb().seed("materiel", [makeMaterielRecord()]);
    currentFakePb().seed("materiel_loan", [
      makeLoanRecord({
        id: TEST_LOAN_ID,
        borrowerUser: "test-user",
        eventId: TEST_EVENT_ID,
        materiels: [loanItem],
      }),
    ]);
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        name: loanItem.materielName,
        quantity: 1,
      }),
      makeEventMaterielRecord({
        id: legacyAllocationId,
        eventId: TEST_EVENT_ID,
        name: loanItem.materielName,
        quantity: 1,
        status: "confirmed",
        groupId: TEST_EM_HEADER_ID,
        sourceMaterielId: TEST_MATERIEL_ID,
        loanId: TEST_LOAN_ID,
      }),
    ]);

    // Prêt + matériels chargés, mais aucune ligne event_materiel en cache.
    await materielStore.initialize();
    await waitForTick(5); // observation bornée : aucune ligne en cache
    expect(await db.eventMateriels.toArray()).toHaveLength(0);

    await materielStore.updateLoan(TEST_LOAN_ID, {
      materiels: [{ ...loanItem, quantity: 3 }],
    });
    await waitForCondition(
      async () => (await db.eventMateriels.toArray()).length === 2,
      "la projection est miroitée en Dexie",
    );

    const items = await pb.collection("event_materiel").getFullList();
    expect(items).toHaveLength(2);
    const allocation = items.find((i) => i.groupId);
    expect(allocation?.id).toBe(legacyAllocationId);
    expect(allocation?.quantity).toBe(3);

    const derivedId = derivePbId(
      `loan-allocation:${TEST_LOAN_ID}:${TEST_MATERIEL_ID}`,
    );
    expect(items.some((i) => i.id === derivedId)).toBe(false);
    expect(await db.eventMateriels.toArray()).toHaveLength(2);
  });
});

describe("EventMaterielStore.getAllocationSummary — quantités par statut résolu", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  afterEach(async () => {
    await eventMaterielStore.destroy();
  });

  it("somme confirmé/à vérifier du header, legacy sans statut compté confirmé via son lieu, autres headers ignorés", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        quantity: 10,
        updated: T0,
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC_ID,
        eventId: TEST_EVENT_ID,
        quantity: 2,
        status: "confirmed",
        groupId: TEST_EM_HEADER_ID,
        updated: T0,
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC2_ID,
        eventId: TEST_EVENT_ID,
        quantity: 3,
        status: "to_check",
        groupId: TEST_EM_HEADER_ID,
        updated: T0,
      }),
      // Legacy : pas de statut, mais un lieu → résolu confirmé.
      makeEventMaterielRecord({
        id: TEST_EM_LOANITEM_ID,
        eventId: TEST_EVENT_ID,
        quantity: 1,
        status: null,
        where: "Réserve",
        groupId: TEST_EM_HEADER_ID,
        updated: T0,
      }),
      makeEventMaterielRecord({
        id: "t12evem00000009",
        eventId: TEST_EVENT_ID,
        quantity: 7,
        status: "confirmed",
        groupId: "t12evem00000002",
        updated: T0,
      }),
    ]);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForCondition(
      () => eventMaterielStore.items.length === 5,
      "allocations chargées dans le store",
    );

    expect(eventMaterielStore.getAllocationSummary(TEST_EM_HEADER_ID)).toEqual({
      confirmedQty: 3,
      toCheckQty: 3,
    });
  });
});
