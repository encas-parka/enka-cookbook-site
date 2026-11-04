/**
 * @vitest-environment jsdom
 */

/**
 * pb-collection — contrat de souscription realtime (ADR 0007 § 4).
 *
 * Deux états distincts : « enregistrée » (`isRegistered()`, l'entrée vit dans
 * la map et sera soumise au prochain PB_CONNECT) et « vivante » (`isLive()`,
 * enregistrée + socket haute). Une soumission **en attente** est vivante : le
 * verdict de statut qui tombe pendant l'établissement ne dégrade pas
 * l'affichage. Une perte réseau ne désenregistre jamais ; un rejet
 * d'établissement, si — il retire l'entrée et rend la souscription morte.
 *
 * Seam : vraie `createSyncCollection` + vrai Dexie (fake-indexeddb) +
 * transport factice dont le `subscribe` est pilotable. Aucun `pb.realtime`
 * simulé à l'échelle du harnais : la seule surface lue est `isConnected`.
 *
 * Contrats épinglés :
 *  - rejet d'établissement → entrée retirée (`isRegistered()` faux),
 *    `ref.established === false`, erreur exposée, aucune promesse non gérée ;
 *  - soumission en attente → `isLive()` vraie (en attente n'est pas morte) ;
 *  - succès → `established === true`, `isLive()` suit la socket ;
 *  - `unsubscribeAll` neutralise le handler AVANT le désabonnement : un
 *    événement déjà délivré n'écrit pas dans Dexie ;
 *  - une purge d'identité survenue PENDANT le handler invalide sa livraison
 *    (barrière de génération, ADR 0008 §2) ;
 *  - l'idempotence de ré-armement se lit sur `isRegistered()`.
 */

import type PocketBase from "pocketbase";
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  createSyncCollection,
  db,
  RealtimeAuthMismatchError,
} from "$lib/db-sync/pb-sync";
import { setRealtimeAuthMismatchListener } from "$lib/db-sync/realtime-auth-mismatch";
import type { Main } from "$lib/types/pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeEvent } from "../../stores/__tests__/harness/fixtures";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";

interface FakeSubscription {
  topic: string;
  handler: (event: { action: string; record: unknown }) => void | Promise<void>;
  options?: Record<string, unknown>;
}

/** Transport minimal : seule la surface consommée par subscribe est réelle. */
function makeFakePb() {
  const fake = {
    realtime: { isConnected: true },
    filter: (template: string, vars: Record<string, unknown>) =>
      template.replace(/\{:\w+\}/g, (token) => {
        const key = token.slice(2, -1);
        return `'${String(vars[key])}'`;
      }),
    collection: (_name: string) => ({
      subscribe: vi.fn(
        (
          topic: string,
          handler: FakeSubscription["handler"],
          options?: Record<string, unknown>,
        ): Promise<() => Promise<void>> => {
          fake.subscriptions.push({ topic, handler, options });
          return Promise.resolve(async () => {
            fake.handleCalls.count++;
          });
        },
      ),
    }),
    subscriptions: [] as FakeSubscription[],
    /** Handles SDK réellement appelés (late-close inclus). */
    handleCalls: { count: 0 },
  };
  return fake;
}

function eventsCollection(fake: ReturnType<typeof makeFakePb>) {
  return createSyncCollection<Main>(
    fake as unknown as PocketBase,
    db.events,
    "events",
  );
}

describe("pb-collection — souscription realtime (enregistrée vs vivante)", () => {
  let fake: ReturnType<typeof makeFakePb>;

  beforeEach(async () => {
    fake = makeFakePb();
    await clearDexie();
  });

  it("rejet d'établissement : non enregistrée, erreur exposée, pas de rejet non géré", async () => {
    const error = new Error("realtime refused");
    const col = eventsCollection(fake);
    fake.collection = (_name: string) => ({
      subscribe: vi.fn(() => Promise.reject(error)),
    });

    const changes: boolean[] = [];
    const colWithHook = createSyncCollection<Main>(
      fake as unknown as PocketBase,
      db.events,
      "events",
      { onSubscriptionChange: (active) => changes.push(active) },
    );

    const ref = colWithHook.subscribe();
    // Enregistrement synchrone : l'entrée existe avant toute résolution.
    expect(colWithHook.isRegistered()).toBe(true);

    await expect(ref.established).resolves.toBe(false);
    // Rejet consommé : plus d'entrée, plus de promesse non gérée.
    await waitForTick(1);
    expect(colWithHook.isRegistered()).toBe(false);
    expect(colWithHook.isLive()).toBe(false);
    expect(colWithHook.lastError()).toBe(error);
    expect(changes).toEqual([true, false]);
    // `col` n'est jamais souscrit : garde-fou de construction.
    expect(col.isRegistered()).toBe(false);
  });

  it("soumission en attente : vivante ; un rejet la rend morte", async () => {
    let resolveSubscribe!: (unsub: () => Promise<void>) => void;
    let rejectSubscribe!: (err: unknown) => void;
    fake.collection = () => ({
      subscribe: vi.fn(
        () =>
          new Promise<() => Promise<void>>((resolve, reject) => {
            resolveSubscribe = resolve;
            rejectSubscribe = reject;
          }),
      ),
    });
    const col = eventsCollection(fake);

    const ref = col.subscribe();
    // Soumission non réglée, socket haute : la déclaration est en attente,
    // pas morte — un verdict de resync tombé ici ne dégrade pas le statut.
    expect(col.isRegistered()).toBe(true);
    expect(col.isLive()).toBe(true);

    rejectSubscribe(new Error("realtime refused"));
    await expect(ref.established).resolves.toBe(false);

    // Le rejet retire l'entrée : plus enregistrée, plus vivante, observable.
    expect(col.isRegistered()).toBe(false);
    expect(col.isLive()).toBe(false);
    expect(col.lastError()).toBeInstanceOf(Error);

    // La ré-inscription repart d'une entrée en attente, donc vivante.
    const again = col.subscribe();
    expect(col.isLive()).toBe(true);
    resolveSubscribe(async () => {});
    await expect(again.established).resolves.toBe(true);
    expect(col.isLive()).toBe(true);
  });

  it("établissement accepté : vivante seulement si la socket est haute", async () => {
    const col = eventsCollection(fake);

    const ref = col.subscribe();
    await expect(ref.established).resolves.toBe(true);
    expect(col.isRegistered()).toBe(true);
    expect(col.isLive()).toBe(true);
    expect(col.lastError()).toBeNull();

    // Une coupure réseau ne désenregistre pas : elle rend seulement non-live.
    fake.realtime.isConnected = false;
    expect(col.isRegistered()).toBe(true);
    expect(col.isLive()).toBe(false);
  });

  it("unsubscribeAll : handler neutralisé avant le désabonnement", async () => {
    const col = eventsCollection(fake);
    const ref = col.subscribe();
    await ref.established;
    const handler = fake.subscriptions[0].handler;

    await col.unsubscribeAll();
    expect(col.isRegistered()).toBe(false);

    // Événement déjà délivré pendant/après la séquence de teardown : il
    // n'atterrit pas dans le cache.
    await handler({ action: "create", record: makeEvent({}) });
    await waitForTick(2);
    expect(await db.events.count()).toBe(0);
  });

  it("ré-armement : une collection désenregistrée se ré-souscrit, pas une vivante", async () => {
    const col = eventsCollection(fake);

    const first = col.subscribe();
    await first.established;
    expect(fake.subscriptions).toHaveLength(1);

    // Garde de store : même collection enregistrée → aucun second subscribe.
    if (!col.isRegistered()) col.subscribe();
    expect(fake.subscriptions).toHaveLength(1);

    await col.unsubscribeAll();
    expect(col.isRegistered()).toBe(false);

    // Le resync suivant ré-arme.
    const second = col.subscribe();
    await second.established;
    expect(fake.subscriptions).toHaveLength(2);
    expect(col.isRegistered()).toBe(true);
  });

  it("403 à l'établissement : classé RealtimeAuthMismatchError et signalé une fois", async () => {
    const listener = vi.fn();
    setRealtimeAuthMismatchListener(listener);
    try {
      const forbidden = Object.assign(new Error("forbidden"), { status: 403 });
      const col = createSyncCollection<Main>(
        fake as unknown as PocketBase,
        db.events,
        "events",
      );
      fake.collection = (_name: string) => ({
        subscribe: vi.fn(() => Promise.reject(forbidden)),
      });

      const ref = col.subscribe();
      await expect(ref.established).resolves.toBe(false);
      await waitForTick(1);

      // Le refus `isSameAuth` est identifiable par l'appelant (diagnostic)
      // et signalé une seule fois au consommateur de la récupération bornée.
      expect(col.lastError()).toBeInstanceOf(RealtimeAuthMismatchError);
      expect(col.isRegistered()).toBe(false);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0]).toBeInstanceOf(
        RealtimeAuthMismatchError,
      );
    } finally {
      setRealtimeAuthMismatchListener(null);
    }
  });

  it("rejet tardif d'une entrée inactive : classé mais non signalé (session close)", async () => {
    const listener = vi.fn();
    setRealtimeAuthMismatchListener(listener);
    try {
      let reject!: (err: unknown) => void;
      fake.collection = () => ({
        subscribe: vi.fn(
          () =>
            new Promise<() => Promise<void>>((_resolve, r) => {
              reject = r;
            }),
        ),
      });
      const col = createSyncCollection<Main>(
        fake as unknown as PocketBase,
        db.events,
        "events",
      );

      const ref = col.subscribe();
      await col.unsubscribeAll();
      // L'entrée est oubliée quand le rejet arrive : il ne doit pas relancer
      // la récupération d'une session qui l'a déjà abandonnée.
      reject(Object.assign(new Error("forbidden"), { status: 403 }));
      await expect(ref.established).resolves.toBe(false);

      expect(col.lastError()).toBeInstanceOf(RealtimeAuthMismatchError);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      setRealtimeAuthMismatchListener(null);
    }
  });

  it("un rejet non-403 reste brut (aucune classification abusive)", async () => {
    const listener = vi.fn();
    setRealtimeAuthMismatchListener(listener);
    try {
      const error = Object.assign(new Error("server error"), { status: 500 });
      const col = createSyncCollection<Main>(
        fake as unknown as PocketBase,
        db.events,
        "events",
      );
      fake.collection = (_name: string) => ({
        subscribe: vi.fn(() => Promise.reject(error)),
      });

      const ref = col.subscribe();
      await expect(ref.established).resolves.toBe(false);
      await waitForTick(1);

      expect(col.lastError()).toBe(error);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      setRealtimeAuthMismatchListener(null);
    }
  });

  it("ensureSubscribed : idempotent par couple topic + filtre résolu", async () => {
    const col = eventsCollection(fake);

    const first = col.ensureSubscribed();
    expect(first).not.toBeNull();
    await first!.established;
    expect(fake.subscriptions).toHaveLength(1);

    // Même déclaration : aucune seconde inscription.
    expect(col.ensureSubscribed()).toBeNull();
    expect(fake.subscriptions).toHaveLength(1);

    // Même filtre, topic différent : ce n'est pas la même déclaration.
    const record = col.ensureSubscribed({ record: "t00event0000001" });
    expect(record).not.toBeNull();
    await record!.established;
    expect(fake.subscriptions).toHaveLength(2);

    // Topic `*`, filtre différent : non plus.
    const filtered = col.ensureSubscribed({
      filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
    });
    expect(filtered).not.toBeNull();
    await filtered!.established;
    expect(fake.subscriptions).toHaveLength(3);

    // Rejouer la même paire ne crée rien.
    expect(
      col.ensureSubscribed({
        filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
      }),
    ).toBeNull();
    expect(fake.subscriptions).toHaveLength(3);

    // Même topic + filtre mais `query` différente : déclaration distincte.
    const queried = col.ensureSubscribed({ query: { expand: "members" } });
    expect(queried).not.toBeNull();
    await queried!.established;
    expect(fake.subscriptions).toHaveLength(4);

    // Même query (ordre de clés indifférent) : aucune seconde inscription.
    expect(col.ensureSubscribed({ query: { expand: "members" } })).toBeNull();
    expect(fake.subscriptions).toHaveLength(4);
  });

  it("forgetSubscriptions invalide la map sans appeler les handles SDK", async () => {
    const col = eventsCollection(fake);
    const ref = col.subscribe();
    await ref.established;
    expect(col.isRegistered()).toBe(true);
    expect(fake.handleCalls.count).toBe(0);

    col.forgetSubscriptions();

    // Invalidation pure : le handle SDK est mort avec la map du transport
    // (wipe global) et ne doit pas être rappelé.
    expect(col.isRegistered()).toBe(false);
    expect(fake.handleCalls.count).toBe(0);

    // Le ré-armement suivant repart d'une map vide.
    const again = col.ensureSubscribed();
    expect(again).not.toBeNull();
    await again!.established;
    expect(col.isRegistered()).toBe(true);
    expect(fake.subscriptions).toHaveLength(2);
  });

  it("unsubscribe pendant l'établissement : late-close, sans bloquer", async () => {
    let resolveSubscribe!: (unsub: () => Promise<void>) => void;
    const handle = vi.fn(async () => {});
    fake.collection = () => ({
      subscribe: vi.fn(
        () =>
          new Promise<() => Promise<void>>((resolve) => {
            resolveSubscribe = resolve;
          }),
      ),
    });

    const col = eventsCollection(fake);
    const ref = col.subscribe();
    expect(col.isRegistered()).toBe(true);

    // Le handle n'est pas encore résolu : le teardown ne doit pas attendre
    // le timeout de connexion SDK.
    await col.unsubscribeAll();
    expect(col.isRegistered()).toBe(false);
    expect(handle).not.toHaveBeenCalled();

    resolveSubscribe(handle);
    await waitForTick(1);

    // Le `.then` a refermé le handle tardif une seule fois.
    expect(handle).toHaveBeenCalledTimes(1);
    // La souscription n'a pas été retenue : l'indice de setup dit faux.
    await expect(ref.established).resolves.toBe(false);
    expect(col.isLive()).toBe(false);
  });

  it("le filtre résolu et la query sont passés au transport", async () => {
    const col = eventsCollection(fake);

    const filtered = col.subscribe({
      filter: ["eventId = {:eventId}", { eventId: "t00event0000001" }],
      query: { expand: "members" },
    });
    await filtered.established;

    expect(fake.subscriptions[0].options?.filter).toBe(
      "eventId = 't00event0000001'",
    );
    expect(fake.subscriptions[0].options?.query).toEqual({
      expand: "members",
    });

    // Une souscription non filtrée n'envoie ni filtre ni query.
    const whole = col.subscribe();
    await whole.established;
    expect(fake.subscriptions[1].options?.filter).toBeUndefined();
    expect(fake.subscriptions[1].options?.query).toBeUndefined();
  });

  it("purge pendant le handler SSE : la livraison n'écrit plus", async () => {
    const col = eventsCollection(fake);
    const ref = col.subscribe();
    await ref.established;
    const handler = fake.subscriptions[0].handler;

    // La purge s'intercale entre la lecture locale du handler et son écriture
    // (la fenêtre qu'une livraison déjà planifiée peut rencontrer).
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
      await handler({
        action: "create",
        record: makeEvent({ id: "t99event00000001" }),
      });
    } finally {
      spy.mockRestore();
    }
    await waitForTick(2);

    expect(purged).toBe(true);
    expect(await db.events.count()).toBe(0);
  });
});
