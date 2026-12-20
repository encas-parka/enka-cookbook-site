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
import { pb, presence } from "$lib/db-sync/pb-sync";
import {
  notifyAuthRefusal,
  setAuthRefusalListener,
} from "$lib/db-sync/auth-refusal";
import {
  setSessionProof,
  verifySessionProof,
} from "$lib/db-sync/session-proof";
import { authUI } from "$lib/stores/globalstate/auth-ui.svelte";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";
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
    sessionState.markAnonymous();
    pb.authStore.clear();
    localStorage.clear();
    resetAuthUi();
    favoritesRefresh.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    presence.reset();
    sessionState.markAnonymous();
    pb.authStore.clear();
    localStorage.clear();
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
    const openModal = vi.spyOn(authUI, "openAuthModal");
    sessionState.markActive();

    expect(() => handlers.onAuthError(new Error("401"))).not.toThrow();

    expect(sessionState.status).toBe("expired");
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal).toHaveBeenCalledWith({ cutover: false });
    expect(authUI.authModal.isOpen).toBe(true);
    expect(authUI.authModal.cutover).toBe(false);
    expect(sessionOrchestrator).toBeDefined();
  });

  it("le listener auth-refusal déclenche l'état expiré et la modale", () => {
    const openModal = vi.spyOn(authUI, "openAuthModal");
    sessionState.markActive();

    notifyAuthRefusal(new Error("401"));

    expect(sessionState.status).toBe("expired");
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal).toHaveBeenCalledWith({ cutover: false });
    expect(authUI.authModal.isOpen).toBe(true);
    expect(authUI.authModal.cutover).toBe(false);
  });

  it("modale déjà ouverte expirée : le second refus ne la ré-ouvre pas", () => {
    sessionState.markActive();
    notifyAuthRefusal(new Error("401 premier"));
    const openModal = vi.spyOn(authUI, "openAuthModal");
    authUI.authModal.prefillEmail = "alice@example.test";
    authUI.authModal.showLogin = false;

    notifyAuthRefusal(new Error("401 second"));

    expect(openModal).not.toHaveBeenCalled();
    expect(authUI.authModal.prefillEmail).toBe("alice@example.test");
    expect(authUI.authModal.showLogin).toBe(false);
    expect(authUI.authModal.isOpen).toBe(true);
    expect(sessionState.status).toBe("expired");
  });

  it("refus sans identité : reste anonyme, la modale ne s'ouvre pas", () => {
    const openModal = vi.spyOn(authUI, "openAuthModal");

    notifyAuthRefusal(new Error("401"));

    expect(sessionState.status).toBe("anonymous");
    expect(openModal).not.toHaveBeenCalled();
    expect(authUI.authModal.isOpen).toBe(false);
  });

  it("trace legacy au refus : la modale s'ouvre avec cutover forcé à faux", () => {
    localStorage.setItem("appwrite-user-id", "user-legacy-000001");
    localStorage.setItem("appwrite-user-email", "legacy@example.org");
    const openModal = vi.spyOn(authUI, "openAuthModal");
    sessionState.markActive();

    notifyAuthRefusal(new Error("401"));

    expect(openModal).toHaveBeenCalledWith({ cutover: false });
    expect(authUI.authModal.isOpen).toBe(true);
    expect(authUI.authModal.cutover).toBe(false);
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
