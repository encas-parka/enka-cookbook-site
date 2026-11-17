/**
 * write-guard — règle unique d'écriture hors ligne (ADR 0009 — hors ligne en lecture seule).
 *
 * Contrat : la connectivité vient de `presence` (propriétaire unique de
 * l'évidence réseau) ; hors ligne, le geste est refusé avec un toast explicite,
 * sans rien écrire. Seul le réseau local refuse : un serveur injoignable laisse
 * tenter l'écriture. La lecture n'est pas concernée.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { toastStub } from "$lib/test/toast-stub";
import { presence } from "$lib/db-sync/presence";
import {
  OFFLINE_WRITE_MESSAGE,
  allowWrite,
  isOnline,
} from "../write-guard.svelte";

describe("write-guard — écritures désactivées hors ligne", () => {
  beforeEach(() => {
    presence.reset();
    toastStub.reset();
  });

  it("en ligne : le geste passe, aucun message", () => {
    expect(isOnline()).toBe(true);
    expect(allowWrite()).toBe(true);
    expect(toastStub.warning).not.toHaveBeenCalled();
  });

  it("hors ligne : le geste est refusé avec le message unique", () => {
    presence.recordNetwork(false);

    expect(isOnline()).toBe(false);
    expect(allowWrite()).toBe(false);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
  });

  it("serveur injoignable : le geste est tenté, seul le réseau local refuse", () => {
    presence.recordPass("incomplete");

    expect(presence.status).toBe("unreachable");
    expect(isOnline()).toBe(true);
    expect(allowWrite()).toBe(true);
    expect(toastStub.warning).not.toHaveBeenCalled();
  });

  it("session expirée et réseau coupé : la coupure prime sur le statut affiché", () => {
    presence.recordNetwork(false);
    presence.recordAuthExpired();

    // Le statut affichable priorise `expired` — la garde ne le lit pas.
    expect(presence.status).toBe("expired");
    expect(isOnline()).toBe(false);
    expect(allowWrite()).toBe(false);
  });

  it("retour du réseau : le geste repasse sans message", () => {
    presence.recordNetwork(false);
    expect(allowWrite()).toBe(false);

    presence.recordNetwork(true);

    expect(isOnline()).toBe(true);
    expect(allowWrite()).toBe(true);
  });
});
