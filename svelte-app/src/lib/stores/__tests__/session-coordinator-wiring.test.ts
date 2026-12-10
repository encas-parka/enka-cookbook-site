/**
 * @vitest-environment jsdom
 */

/**
 * SessionCoordinator — câblage de l'orchestrateur avant la façade.
 *
 * Le coordinateur est construit avec AuthIdentity et AuthUI injectés : ses
 * callbacks ne referment pas sur `globalState`, qui n'existe pas encore au
 * moment de la construction. Ce test charge le module sans importer la façade
 * et déclenche directement le callback d'erreur d'authentification.
 */

const captured = vi.hoisted(() => ({
  handlers: null as Record<string, unknown> | null,
}));

vi.hoisted(() => {
  if (typeof window !== "undefined" && !window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

vi.mock("$lib/db-sync/pb-sync", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/db-sync/pb-sync")>();
  return {
    ...actual,
    SessionOrchestrator: class {
      constructor(handlers: Record<string, unknown>) {
        captured.handlers = handlers;
      }
      notifyAuthSafety = vi.fn();
      startSession = vi.fn(async () => "complete");
      endSession = vi.fn(async () => ({ failed: [] }));
      purgeIdentity = vi.fn(async () => ({ failed: [] }));
      resync = vi.fn(async () => {});
      suspend = vi.fn();
    },
  };
});

import { describe, it, expect, vi } from "vitest";
import { presence } from "$lib/db-sync/pb-sync";
import { authUI } from "$lib/stores/globalstate/auth-ui.svelte";
import { sessionOrchestrator } from "$lib/stores/globalstate/session-coordinator.svelte";

describe("SessionCoordinator — callbacks sans fermeture sur la façade", () => {
  it("onAuthError avant le boot de la façade : pas de TDZ", () => {
    const handlers = captured.handlers as {
      onAuthError: (err: unknown) => void;
    };
    expect(handlers).not.toBeNull();
    const expired = vi.spyOn(presence, "recordAuthExpired");

    expect(() => handlers.onAuthError(new Error("401"))).not.toThrow();

    expect(expired).toHaveBeenCalledTimes(1);
    expect(authUI.authModal.expired).toBe(true);
    expect(authUI.authModal.cutover).toBe(false);
    expect(sessionOrchestrator).toBeDefined();
    expired.mockRestore();
    authUI.closeAuthModal();
  });
});
