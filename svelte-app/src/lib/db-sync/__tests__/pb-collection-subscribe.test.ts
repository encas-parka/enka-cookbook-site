/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — contrat des déclarations realtime (ADR 0007 / 0011).
 *
 * La collection ne parle plus au SDK : chaque scope produit une déclaration
 * au superviseur de session (clé = `subId`, cible = topic + filtre + query).
 * Seam : vraie `createSyncCollection`, vrai adaptateur, vrai superviseur,
 * faux SDK scriptable — la seule chose feinte est le transport.
 *
 * Contrats épinglés :
 *  - une déclaration en vol (`submitted`) est vivante : un verdict de statut
 *    tombé pendant la soumission ne dégrade pas l'affichage ;
 *  - un refus `403` laisse la déclaration `unacked` : `established === false`,
 *    `lastError()` porte l'erreur classée, la récupération est signalée ;
 *  - `unsubscribeAll` neutralise le handler AVANT toute livraison tardive ;
 *  - l'idempotence de scope est portée par la map de la collection ;
 *  - le filtre résolu et la query font partie de la cible envoyée au SDK ;
 *  - une purge d'identité intercalée invalide la livraison (garde de
 *    génération, ADR 0008 — génération d'identité) ;
 *  - au reset de session, les déclarations quittent le transport.
 */

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } = await import("./harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  (globalThis as Record<string, unknown>).__pbSdk = sdk;
  return {
    pb: {
      realtime: sdk,
      filter: (template: string, vars: Record<string, unknown>) =>
        template.replace(/\{:\w+\}/g, (token) => {
          const key = token.slice(2, -1);
          return `'${String(vars[key])}'`;
        }),
    },
  };
});

import type PocketBase from "pocketbase";
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  createSyncCollection,
  db,
  type PassOutcome,
} from "$lib/db-sync/pb-sync";
import { RealtimeAuthMismatchError } from "$lib/db-sync/realtime-auth-mismatch";
import { onSessionRealtimeAuthMismatch } from "$lib/db-sync/session-realtime";
import {
  getSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import type { Main } from "$lib/types/pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeEvent } from "../../stores/__tests__/harness/fixtures";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import { FakeRealtime, sdkKey } from "./harness/fake-sdk-realtime";

const sdk = (globalThis as Record<string, unknown>).__pbSdk as FakeRealtime;

/** Client factice : la collection ne lit que `filter` (le transport est feint). */
const fakePb = {
  realtime: sdk,
  filter: (template: string, vars: Record<string, unknown>) =>
    template.replace(/\{:\w+\}/g, (token) => {
      const key = token.slice(2, -1);
      return `'${String(vars[key])}'`;
    }),
} as unknown as PocketBase;

function eventsCollection(
  options?: Parameters<typeof createSyncCollection>[3],
) {
  return createSyncCollection<Main>(fakePb, db.events, "events", options);
}

async function waitForSends(count: number): Promise<void> {
  await vi.waitFor(
    () => {
      expect(sdk.sends.length).toBe(count);
    },
    { interval: 1, timeout: 1_000 },
  );
}

/** Soumet les déclarations et acquitte les lots émis. */
async function reconcileAccepted(): Promise<void> {
  const submission = getSessionRealtime().reconcile();
  await waitForTick(2);
  while (sdk.sends.length > 0) {
    sdk.respond(204);
    await waitForTick(1);
  }
  await submission;
}

describe("pb-collection — déclarations realtime", () => {
  beforeEach(async () => {
    await clearDexie();
    await resetSessionRealtime("logout");
    sdk.wipe();
    sdk.sends.length = 0;
    sdk.subscribeCalls.length = 0;
    sdk.isConnected = true;
    // Premier usage : l'adaptateur arme son signal PB_CONNECT ; on l'acquitte
    // pour que les lots de données soient les prochains envois observés.
    getSessionRealtime();
    await waitForTick(1);
    while (sdk.sends.length > 0) sdk.respond(204);
    await waitForTick(1);
  });

  it("une déclaration en vol est vivante ; l'accusé la confirme", async () => {
    const col = eventsCollection();
    const ref = col.subscribe();

    expect(col.isRegistered()).toBe(true);
    const submission = getSessionRealtime().reconcile();
    // Le lot est parti (état `submitted`) mais pas encore acquitté.
    expect(col.isLive()).toBe(true);

    await waitForSends(1);
    sdk.respond(204);
    await submission;
    await expect(ref.established).resolves.toBe(true);
    expect(col.isLive()).toBe(true);
    expect(col.lastError()).toBeNull();
  });

  it("un refus 403 : unacked, established faux, erreur classée et signalée une fois", async () => {
    const listener = vi.fn();
    onSessionRealtimeAuthMismatch(listener);
    try {
      const col = eventsCollection();
      const ref = col.subscribe();
      const submission = getSessionRealtime().reconcile();
      await waitForSends(1);
      sdk.respond(403);
      await submission;

      await expect(ref.established).resolves.toBe(false);
      // La déclaration reste enregistrée app-side (unacked) : son rejeu
      // appartient au superviseur, pas à `ensureRealtime`.
      expect(col.isRegistered()).toBe(true);
      expect(col.isLive()).toBe(false);
      expect(col.lastError()).toBeInstanceOf(RealtimeAuthMismatchError);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      onSessionRealtimeAuthMismatch(null);
    }
  });

  it("un refus non-403 reste brut (aucune classification abusive)", async () => {
    const listener = vi.fn();
    onSessionRealtimeAuthMismatch(listener);
    try {
      const col = eventsCollection();
      const ref = col.subscribe();
      const submission = getSessionRealtime().reconcile();
      await waitForSends(1);
      sdk.respond(400);
      await submission;

      await expect(ref.established).resolves.toBe(false);
      expect(col.lastError()).toMatchObject({ status: 400 });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      onSessionRealtimeAuthMismatch(null);
    }
  });

  it("unsubscribeAll neutralise le handler avant toute livraison tardive", async () => {
    const col = eventsCollection();
    const ref = col.subscribe();
    await reconcileAccepted();
    await ref.established;
    const key = sdkKey("events/*");

    await col.unsubscribeAll();
    expect(col.isRegistered()).toBe(false);

    // Événement déjà délivré pendant/après la séquence de teardown : il
    // n'atterrit pas dans le cache.
    sdk.deliver(key, { action: "create", record: makeEvent({}) });
    await waitForTick(2);
    expect(await db.events.count()).toBe(0);
  });

  it("ensureSubscribed : une déclaration par couple topic + filtre + query", async () => {
    const col = eventsCollection();

    const first = col.ensureSubscribed();
    expect(first).not.toBeNull();
    await reconcileAccepted();
    await first!.established;
    expect(getSessionRealtime().diagnostics()).toHaveLength(1);

    // Même scope : aucune seconde déclaration.
    expect(col.ensureSubscribed()).toBeNull();
    expect(getSessionRealtime().diagnostics()).toHaveLength(1);

    // Topic différent : seconde déclaration.
    const record = col.ensureSubscribed({ record: "t00event0000001" });
    expect(record).not.toBeNull();
    await reconcileAccepted();
    expect(getSessionRealtime().diagnostics()).toHaveLength(2);

    // Même topic `*`, filtre différent : troisième.
    const filtered = col.ensureSubscribed({
      filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
    });
    expect(filtered).not.toBeNull();
    await reconcileAccepted();
    expect(getSessionRealtime().diagnostics()).toHaveLength(3);

    // Rejouer la même paire ne crée rien.
    expect(
      col.ensureSubscribed({
        filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
      }),
    ).toBeNull();
    expect(getSessionRealtime().diagnostics()).toHaveLength(3);

    // Même topic + filtre, query différente : déclaration distincte.
    const queried = col.ensureSubscribed({ query: { expand: "members" } });
    expect(queried).not.toBeNull();
    await reconcileAccepted();
    expect(getSessionRealtime().diagnostics()).toHaveLength(4);

    // Même query (ordre de clés indifférent) : aucune seconde.
    expect(col.ensureSubscribed({ query: { expand: "members" } })).toBeNull();
    expect(getSessionRealtime().diagnostics()).toHaveLength(4);
  });

  it("le filtre résolu et la query sont portés par la cible déclarée", async () => {
    const filtered = eventsCollection().subscribe({
      filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
      query: { expand: "members" },
    });
    await reconcileAccepted();
    await filtered.established;

    const call = sdk.subscribeCalls.find((entry) => entry.topic === "events/*");
    expect(call?.options?.filter).toBe("eventId = 't00event0000001'");
    expect(call?.options?.query).toEqual({ expand: "members" });
  });

  it("une purge d'identité intercalée invalide la livraison", async () => {
    const outcomes: PassOutcome[] = [];
    const col = eventsCollection({
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });
    const ref = col.subscribe();
    await reconcileAccepted();
    await ref.established;

    // La purge s'intercale entre la lecture locale du handler et son écriture.
    const originalGet = db.events.get.bind(db.events);
    let purged = false;
    const spy = vi.spyOn(db.events, "get").mockImplementation(async (id) => {
      if (!purged) {
        purged = true;
        await col.clearLocal();
      }
      return originalGet(id);
    });

    try {
      sdk.deliver(sdkKey("events/*"), {
        action: "create",
        record: makeEvent({ id: "t99event00000001" }),
      });
      // La livraison est asynchrone et non attendue par le transport : attendre
      // l'issue observable, pas un nombre de ticks (la purge est elle-même
      // asynchrone et s'insère dans la lecture locale).
      await waitForCondition(
        () => outcomes.length > 0,
        "l'abandon de la livraison est observé",
      );
    } finally {
      spy.mockRestore();
    }

    expect(purged).toBe(true);
    expect(await db.events.count()).toBe(0);
    // L'issue locale porte l'abandon — la livraison n'est pas un échec réseau.
    expect(outcomes).toContain("abandoned");
  });

  it("un échec de transport résout `established` à false sans retirer la déclaration", async () => {
    // Le signal `PB_CONNECT` de l'adaptateur (ré-armé après le wipe du
    // beforeEach) n'est pas une souscription de données : seul le topic de
    // données échoue ici.
    const originalSubscribe = sdk.subscribe.bind(sdk);
    const spy = vi
      .spyOn(sdk, "subscribe")
      .mockImplementation((topic, listener, options) =>
        topic === "PB_CONNECT"
          ? originalSubscribe(topic, listener, options)
          : Promise.reject(new Error("socket closed")),
      );
    try {
      const col = eventsCollection();
      const ref = col.subscribe();
      await waitForTick(2);
      await expect(ref.established).resolves.toBe(false);
      // La déclaration reste en vol au superviseur : un prochain lot la rejoue.
      expect(col.isRegistered()).toBe(true);
      expect(getSessionRealtime().diagnostics()[0]!.state).toBe("submitted");
    } finally {
      spy.mockRestore();
    }
  });

  it("unsubscribeAll invalide la carte app-side sans retirer la déclaration", async () => {
    const col = eventsCollection();
    col.subscribe();
    await reconcileAccepted();
    expect(col.isRegistered()).toBe(true);

    await col.unsubscribeAll();

    expect(col.isRegistered()).toBe(false);
    expect(col.isLive()).toBe(false);
    // La déclaration vit au superviseur pour la session ; seul le reset la
    // retire du transport.
    expect(getSessionRealtime().diagnostics()).toHaveLength(1);
    expect(sdk.listenerCount("events/*")).toBe(1);

    await resetSessionRealtime("logout");
    expect(getSessionRealtime().diagnostics()).toEqual([]);
    expect(sdk.listenerCount("events/*")).toBe(0);
  });

  it("le reset de session retire les déclarations du transport et l'état app-side", async () => {
    const col = eventsCollection();
    col.subscribe();
    await reconcileAccepted();
    expect(sdk.listenerCount("events/*")).toBe(1);

    await resetSessionRealtime("logout");

    expect(sdk.listenerCount("events/*")).toBe(0);
    // La carte app-side suit les déclarations de session : une entrée dont la
    // déclaration a été retirée est morte (`isRegistered` la coupe), sinon le
    // prochain `setupRealtime` croirait le scope encore armé.
    expect(col.isRegistered()).toBe(false);

    // Le prochain chemin de données redéclare la portée.
    col.subscribe();
    expect(col.isRegistered()).toBe(true);
    expect(getSessionRealtime().diagnostics()).toHaveLength(1);
  });
});
