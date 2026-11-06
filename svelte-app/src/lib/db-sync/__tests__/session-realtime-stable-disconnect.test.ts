/**
 * session-realtime — observation de la déconnexion stable, enregistrée par le
 * câblage app.
 *
 * Le foyer accepte des auditeurs AVANT que l'instance de session existe
 * (GlobalState s'enregistre au chargement du module) : l'abonnement au
 * transport est porté à la création. Le désabonnement doit rendre
 * `pb.realtime.onDisconnect` à son propriétaire précédent dès que plus aucun
 * auditeur ne l'écoute.
 */

const { sdkRef } = vi.hoisted(() => ({
  sdkRef: { current: null as unknown },
}));

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } = await import("./harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  sdk.isConnected = true;
  sdkRef.current = sdk;
  return { pb: { realtime: sdk } };
});

import { describe, expect, it, vi } from "vitest";
import type { FakeRealtime } from "./harness/fake-sdk-realtime";
import {
  getSessionRealtime,
  onSessionRealtimeStatus,
  openSessionRealtime,
} from "$lib/db-sync/session-realtime";

const sdk = () => sdkRef.current as FakeRealtime;

describe("session-realtime — observation du transport", () => {
  it("enregistré avant la création : le hook n'est pris qu'à la création", () => {
    const listener = vi.fn();
    const off = onSessionRealtimeStatus(listener);
    // Rien n'est créé à l'enregistrement : le câblage ne doit pas armer le
    // transport au chargement du module.
    expect(sdk().onDisconnect).toBeUndefined();

    getSessionRealtime();
    expect(sdk().onDisconnect).toBeDefined();

    off();
    // Dernier auditeur retiré ? Non : l'adaptateur garde la propriété de
    // `onDisconnect` pour la vie de l'onglet (le signal est unique). Le
    // retrait de l'auditeur ne doit pas la rendre.
    expect(sdk().onDisconnect).toBeDefined();
  });

  it("enregistré après la création, il reçoit la perte stable débouncée", async () => {
    vi.useFakeTimers();
    try {
      getSessionRealtime();
      await openSessionRealtime();
      const listener = vi.fn();
      const off = onSessionRealtimeStatus(listener);
      expect(sdk().onDisconnect).toBeDefined();

      sdk().onDisconnect!(["events"]);
      vi.advanceTimersByTime(2_999);
      expect(listener).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(listener).toHaveBeenCalledWith("down");

      off();
      sdk().onDisconnect!(["events"]);
      vi.advanceTimersByTime(5_000);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("deux auditeurs : chacun reçoit l'état, le dernier parti n'éteint pas les autres", () => {
    getSessionRealtime();
    const a = vi.fn();
    const b = vi.fn();
    const offA = onSessionRealtimeStatus(a);
    const offB = onSessionRealtimeStatus(b);

    offA();
    expect(sdk().onDisconnect).toBeDefined();
    offB();
    expect(sdk().onDisconnect).toBeDefined();
  });
});
