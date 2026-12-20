/**
 * @vitest-environment happy-dom
 */

/**
 * Pont présence ← état du transport : `wireRealtimePresence` (le câblage
 * réel de GlobalState) projette `up` / `down` / fin de session en
 * observations de présence. C'est la sortie de marche 3 côté app : la
 * présence reçoit la vivacité du transport du superviseur.
 */

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } =
    await import("../../db-sync/__tests__/harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  (globalThis as Record<string, unknown>).__pbSdk = sdk;
  return { pb: { realtime: sdk } };
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presence } from "$lib/db-sync/presence";
import {
  closeSessionRealtime,
  getSessionRealtime,
  openSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";
import { wireRealtimePresence } from "$lib/stores/realtime-presence";
import type { FakeRealtime } from "../../db-sync/__tests__/harness/fake-sdk-realtime";

const sdk = (globalThis as Record<string, unknown>).__pbSdk as FakeRealtime;

let off: (() => void) | null = null;

/** Ouvre la connexion : envoi de la map puis `PB_CONNECT` accepté. */
async function connect(): Promise<void> {
  sdk.connect();
  await vi.waitFor(() => expect(sdk.sends.length).toBe(1));
  sdk.respond(204);
  await vi.waitFor(() => expect(sdk.isConnected).toBe(true));
}

describe("présence ← signaux du superviseur (câblage réel)", () => {
  beforeEach(() => {
    closeSessionRealtime();
    presence.reset();
    sessionState.markAnonymous();
    sdk.wipe();
    sdk.sends.length = 0;
    sdk.isConnected = false;
    off = wireRealtimePresence();
    getSessionRealtime();
  });

  afterEach(() => {
    off?.();
    off = null;
    closeSessionRealtime();
    presence.reset();
    sessionState.markAnonymous();
    sdk.wipe();
    sdk.sends.length = 0;
    vi.useRealTimers();
  });

  it("une connexion prouve le transport haut et le serveur joignable", async () => {
    await openSessionRealtime();
    await connect();

    expect(presence.state.realtime).toBe("up");
    expect(presence.state.server).toBe("reachable");
    expect(presence.status).toBeNull();
  });

  it("une perte stable débouncée dégrade la présence ; une reconnexion la réfute", async () => {
    await openSessionRealtime();
    await connect();
    expect(presence.state.realtime).toBe("up");

    vi.useFakeTimers();
    sdk.drop();
    vi.advanceTimersByTime(2_999);
    expect(presence.state.realtime).toBe("up");
    vi.advanceTimersByTime(1);
    expect(presence.state.realtime).toBe("down");
    expect(presence.status).toBe("realtime-down");

    // Preuve positive suivante : la reconnexion réfute la dégradation.
    vi.useRealTimers();
    sdk.connect();
    await vi.waitFor(() => expect(sdk.sends.length).toBe(1));
    sdk.respond(204);
    await vi.waitFor(() => expect(presence.state.realtime).toBe("up"));
    expect(presence.status).toBeNull();
  });

  it("la fermeture de session remet la présence à l'état neutre sans toucher l'état de session", async () => {
    await openSessionRealtime();
    await connect();
    expect(presence.state.realtime).toBe("up");
    sessionState.markActive();

    closeSessionRealtime();

    expect(presence.state.realtime).toBe("unknown");
    expect(presence.state.server).toBe("unknown");
    expect(presence.state.observedAt).toBeNull();
    expect(sessionState.status).toBe("active");
  });
});
