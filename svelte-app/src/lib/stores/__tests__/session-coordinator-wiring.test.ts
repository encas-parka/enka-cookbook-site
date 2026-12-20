/**
 * @vitest-environment happy-dom
 */

/**
 * SessionCoordinator — câblage de l'orchestrateur avant la façade.
 *
 * Le coordinateur est construit avec AuthIdentity et AuthUI injectés : ses
 * callbacks ne referment pas sur `globalState`, qui n'existe pas encore au
 * moment de la construction. Ce test charge le module sans importer la façade
 * et déclenche directement le canal de refus d'authentification (callback
 * `onAuthError` et listener `auth-refusal`) ainsi que la preuve de session.
 */

const captured = vi.hoisted(() => ({
  handlers: null as Record<string, unknown> | null,
}));
const favoritesRefresh = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("$lib/stores/FavoritesStore.svelte", () => ({
  favoritesStore: { refreshAfterDrain: favoritesRefresh },
}));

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

import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  afterAll,
} from "vitest";
import { presence } from "$lib/db-sync/pb-sync";
import {
  notifyAuthRefusal,
  setAuthRefusalListener,
} from "$lib/db-sync/auth-refusal";
import {
  setSessionProof,
  verifySessionProof,
} from "$lib/db-sync/session-proof";
import { authUI } from "$lib/stores/globalstate/auth-ui.svelte";
import { sessionOrchestrator } from "$lib/stores/globalstate/session-coordinator.svelte";

function resetAuthUi(): void {
  authUI.closeAuthModal();
  authUI.authModal.showLogin = true;
  authUI.authModal.prefillEmail = null;
  authUI.authModal.initialView = null;
}

describe("SessionCoordinator — convergence des refus et preuve de session", () => {
  beforeEach(() => {
    presence.reset();
    resetAuthUi();
    favoritesRefresh.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    presence.reset();
    resetAuthUi();
  });

  afterAll(() => {
    setAuthRefusalListener(null);
    setSessionProof(null);
  });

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
  });

  it("le listener auth-refusal déclenche présence + modale expired", () => {
    const expired = vi.spyOn(presence, "recordAuthExpired");
    const openModal = vi.spyOn(authUI, "openAuthModal");

    notifyAuthRefusal(new Error("401"));

    expect(expired).toHaveBeenCalledTimes(1);
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(authUI.authModal.isOpen).toBe(true);
    expect(authUI.authModal.expired).toBe(true);
    expect(authUI.authModal.cutover).toBe(false);
  });

  it("modale déjà ouverte expired : le second refus ne la ré-ouvre pas", () => {
    notifyAuthRefusal(new Error("401 premier"));
    const openModal = vi.spyOn(authUI, "openAuthModal");
    authUI.authModal.prefillEmail = "alice@example.test";
    authUI.authModal.showLogin = false;

    notifyAuthRefusal(new Error("401 second"));

    expect(openModal).not.toHaveBeenCalled();
    expect(authUI.authModal.prefillEmail).toBe("alice@example.test");
    expect(authUI.authModal.showLogin).toBe(false);
    expect(authUI.authModal.isOpen).toBe(true);
    expect(authUI.authModal.expired).toBe(true);
  });

  it("la preuve de session enregistrée rejoue le drain des favoris (même callback que refreshAuthToken)", async () => {
    const handlers = captured.handlers as {
      refreshAuthToken: () => Promise<void>;
    };

    await expect(verifySessionProof("token-1")).resolves.toBe("verified");
    expect(favoritesRefresh).toHaveBeenCalledTimes(1);

    await handlers.refreshAuthToken();
    expect(favoritesRefresh).toHaveBeenCalledTimes(2);
  });
});
