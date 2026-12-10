/**
 * @vitest-environment happy-dom
 */

/**
 * presence-runtime — sonde de santé et écoute réseau.
 *
 * Contrats épinglés :
 *  - aucun trafic quand l'état est sain (`ok`/silencieux, ou dégradation
 *    seulement realtime) ;
 *  - `unreachable` lance une sonde toutes les 15 s ; un succès repasse l'état
 *    à sain et arrête la sonde ; un échec la conserve et elle retente ;
 *  - jamais de sonde hors ligne ni sans session ;
 *  - `online`/`offline` du navigateur alimentent la présence, et le retour
 *    `online` ne réaffiche pas l'ancien statut.
 *
 * Seam : horloge factice de vitest + `checkHealth` injecté — aucun appel
 * réseau, aucun timer réel.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { presence } from "$lib/db-sync/presence";
import { startPresenceRuntime } from "$lib/db-sync/presence-runtime";

const INTERVAL = 15_000;

let stopRuntime: (() => void) | null = null;

function start(options: {
  isSessionActive?: () => boolean;
  checkHealth?: () => Promise<unknown>;
}): void {
  stopRuntime = startPresenceRuntime({
    isSessionActive: options.isSessionActive ?? (() => true),
    checkHealth: options.checkHealth ?? (async () => ({})),
    probeIntervalMs: INTERVAL,
  });
}

describe("presence-runtime — sonde de santé", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    presence.reset();
  });

  afterEach(() => {
    stopRuntime?.();
    stopRuntime = null;
    presence.reset();
    vi.useRealTimers();
  });

  it("aucun trafic quand l'état est sain", async () => {
    const checkHealth = vi.fn(async () => ({}));
    start({ checkHealth });

    await vi.advanceTimersByTimeAsync(INTERVAL * 6);

    expect(checkHealth).not.toHaveBeenCalled();
  });

  it("une dégradation serveur sonde toutes les 15 s ; un succès l'arrête", async () => {
    const checkHealth = vi.fn(async () => ({}));
    start({ checkHealth });

    presence.recordPass("incomplete");
    expect(presence.status).toBe("unreachable");

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(checkHealth).toHaveBeenCalledTimes(1);
    expect(presence.status).toBeNull();

    await vi.advanceTimersByTimeAsync(INTERVAL * 4);
    expect(checkHealth).toHaveBeenCalledTimes(1);
  });

  it("une sonde en échec conserve la dégradation et retente", async () => {
    const checkHealth = vi.fn(async () => {
      throw new Error("still down");
    });
    start({ checkHealth });

    presence.recordPass("incomplete");

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(presence.status).toBe("unreachable");

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(checkHealth).toHaveBeenCalledTimes(2);
    expect(presence.status).toBe("unreachable");
  });

  it("jamais de sonde hors ligne", async () => {
    const checkHealth = vi.fn(async () => ({}));
    start({ checkHealth });

    presence.recordPass("incomplete");
    presence.recordNetwork(false);

    await vi.advanceTimersByTimeAsync(INTERVAL * 3);

    expect(checkHealth).not.toHaveBeenCalled();
    expect(presence.status).toBe("offline");
  });

  it("jamais de sonde sans session", async () => {
    const checkHealth = vi.fn(async () => ({}));
    start({ checkHealth, isSessionActive: () => false });

    presence.recordPass("incomplete");
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);

    expect(checkHealth).not.toHaveBeenCalled();
  });

  it("aucune sonde pour un direct dégradé seul (la reconnexion est au SDK)", async () => {
    const checkHealth = vi.fn(async () => ({}));
    start({ checkHealth });

    presence.recordSseDown();
    expect(presence.status).toBe("realtime-down");

    await vi.advanceTimersByTimeAsync(INTERVAL * 3);

    expect(checkHealth).not.toHaveBeenCalled();
    expect(presence.status).toBe("realtime-down");
  });
});

describe("presence-runtime — réseau du navigateur", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    presence.reset();
  });

  afterEach(() => {
    stopRuntime?.();
    stopRuntime = null;
    presence.reset();
    vi.useRealTimers();
  });

  it("online/offline alimentent la présence", () => {
    start({});

    window.dispatchEvent(new Event("offline"));
    expect(presence.status).toBe("offline");

    window.dispatchEvent(new Event("online"));
    expect(presence.status).toBeNull();
  });

  it("le retour online n'affiche pas la dégradation d'avant-coupure", () => {
    start({});

    presence.recordPass("incomplete");
    expect(presence.status).toBe("unreachable");

    window.dispatchEvent(new Event("offline"));
    expect(presence.status).toBe("offline");

    window.dispatchEvent(new Event("online"));
    // Grâce silencieuse : rien tant qu'aucune observation n'est arrivée.
    expect(presence.status).toBeNull();

    presence.recordPass("incomplete");
    expect(presence.status).toBe("unreachable");
  });

  it("l'arrêt retire les écouteurs", () => {
    start({});
    stopRuntime?.();
    stopRuntime = null;

    window.dispatchEvent(new Event("offline"));

    expect(presence.status).toBeNull();
  });
});
