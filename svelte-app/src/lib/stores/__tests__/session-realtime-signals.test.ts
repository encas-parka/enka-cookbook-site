/**
 * @vitest-environment happy-dom
 */

/**
 * session-realtime — observation de la connexion SSE et cycle de vie de
 * session.
 *
 * L'adaptateur possède le signal et le hook ; le foyer les projette vers le
 * câblage app. Contrats épinglés :
 *  - `"up"` à CHAQUE `PB_CONNECT`, la première comprise (preuve : le serveur
 *    émet sur le flux) ;
 *  - seule la connexion SUIVANT la première notifie une reconnexion
 *    (déclencheur de resync) ;
 *  - `onDisconnect` avec abonnés actifs → `"down"` APRÈS le debounce de 3 s ;
 *    une reconnexion dans la fenêtre annule le `down` et notifie quand même ;
 *  - un débranchement propre (aucun abonné) n'émet jamais `"down"` ;
 *  - `closeSessionRealtime` : statut `null`, `PB_CONNECT` rangé, première
 *    connexion re-consommée à la session suivante ;
 *  - un échec d'abonnement au login est résilient (aucun throw, aucun statut).
 */

const { sdkRef } = vi.hoisted(() => ({
  sdkRef: { current: null as unknown },
}));

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } =
    await import("../../db-sync/__tests__/harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  sdkRef.current = sdk;
  return { pb: { realtime: sdk } };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { FakeRealtime } from "../../db-sync/__tests__/harness/fake-sdk-realtime";
import {
  closeSessionRealtime,
  getSessionRealtime,
  onSessionRealtimeReconnect,
  onSessionRealtimeStatus,
  openSessionRealtime,
  type SessionRealtimeStatus,
} from "$lib/db-sync/session-realtime";

const sdk = () => sdkRef.current as FakeRealtime;

let statuses: SessionRealtimeStatus[] = [];
let reconnects = 0;
let offStatus: (() => void) | null = null;
let offReconnect: (() => void) | null = null;

/** Ouvre la connexion : envoi de la map puis `PB_CONNECT` si accepté. */
async function connectSdk(): Promise<void> {
  sdk().connect();
  await vi.waitFor(() => expect(sdk().sends.length).toBe(1));
  sdk().respond(204);
  await vi.waitFor(() => expect(sdk().isConnected).toBe(true));
}

function lastStatus(): SessionRealtimeStatus {
  return statuses.length > 0 ? statuses[statuses.length - 1]! : null;
}

describe("session-realtime — signaux de connexion", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    statuses = [];
    reconnects = 0;
    closeSessionRealtime();
    sdk().wipe();
    sdk().sends.length = 0;
    offStatus = onSessionRealtimeStatus((status) => statuses.push(status));
    offReconnect = onSessionRealtimeReconnect(() => {
      reconnects++;
    });
    await openSessionRealtime();
  });

  afterEach(() => {
    closeSessionRealtime();
    offStatus?.();
    offReconnect?.();
    offStatus = null;
    offReconnect = null;
    sdk().wipe();
    sdk().sends.length = 0;
    vi.useRealTimers();
  });

  it("consomme la première connexion puis notifie les reconnexions", async () => {
    await connectSdk();
    expect(reconnects).toBe(0);
    // La première connexion est déjà une preuve de transport.
    expect(lastStatus()).toBe("up");

    sdk().reconnect();
    await vi.waitFor(() => expect(sdk().sends.length).toBe(1));
    sdk().respond(204);
    await vi.waitFor(() => expect(sdk().isConnected).toBe(true));
    expect(reconnects).toBe(1);
    expect(lastStatus()).toBe("up");
  });

  it("émet « down » seulement après le debounce de 3 s", async () => {
    await connectSdk();

    sdk().drop();
    vi.advanceTimersByTime(2_999);
    expect(statuses).not.toContain("down");
    vi.advanceTimersByTime(1);
    expect(lastStatus()).toBe("down");
  });

  it("annule le « down » si une reconnexion survient dans la fenêtre", async () => {
    await connectSdk();

    sdk().drop();
    // Reconnexion avant l'échéance : micro-coupure guérie.
    sdk().connect();
    await vi.waitFor(() => expect(sdk().sends.length).toBe(1));
    sdk().respond(204);
    vi.advanceTimersByTime(5_000);

    expect(statuses).not.toContain("down");
    expect(reconnects).toBe(1);
  });

  it("ignore un débranchement propre (aucun abonné actif)", async () => {
    await connectSdk();

    sdk().onDisconnect?.([]);
    vi.advanceTimersByTime(10_000);

    expect(statuses).not.toContain("down");
  });

  it("closeSessionRealtime : statut null, PB_CONNECT rangé, première connexion re-consommée", async () => {
    await connectSdk();
    expect(sdk().listenerCount("PB_CONNECT")).toBe(1);

    closeSessionRealtime();
    expect(lastStatus()).toBe(null);
    expect(sdk().listenerCount("PB_CONNECT")).toBe(0);

    // Plus aucun effet de l'ancienne session : pas de down rétroactif.
    sdk().onDisconnect?.(["events"]);
    vi.advanceTimersByTime(5_000);
    expect(statuses.filter((status) => status === "down")).toEqual([]);
    expect(reconnects).toBe(0);

    // Session suivante : la première connexion est de nouveau consommée.
    // Le SDK ferme la socket quand la map est vide (on le simule ici).
    sdk().drop();
    await openSessionRealtime();
    await connectSdk();
    expect(reconnects).toBe(0);
    sdk().reconnect();
    await vi.waitFor(() => expect(sdk().sends.length).toBe(1));
    sdk().respond(204);
    await vi.waitFor(() => expect(sdk().isConnected).toBe(true));
    expect(reconnects).toBe(1);
  });

  it("échec d'abonnement au login : résilient, sans throw ni statut", async () => {
    closeSessionRealtime();
    statuses = [];
    const original = sdk().subscribe.bind(sdk());
    sdk().subscribe = () => {
      throw new Error("connect failed");
    };

    try {
      await expect(openSessionRealtime()).resolves.toBeUndefined();
      expect(statuses).toEqual([]);
      expect(sdk().listenerCount("PB_CONNECT")).toBe(0);
    } finally {
      sdk().subscribe = original;
    }
  });
});
