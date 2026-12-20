/**
 * @vitest-environment happy-dom
 */

/**
 * App — canaux d'erreur (ADR 0009 — canaux d'erreur et messages app-side).
 *
 * Contrat : une erreur de store de page n'est jamais promue en alerte globale
 * authentifiée. Seul le boot fatal garde un écran d'erreur. La régression
 * visée est l'ancien `displayError = initError || productsStore.error`, rendu
 * au-dessus de toutes les routes.
 *
 * Seam : la racine est montée avec ses frontières doublées (routeur, chrome,
 * orchestrateur, transports) ; le store produits reste fautif pour prouver
 * qu'il n'est plus consulté.
 */

vi.mock("$lib/router", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return {
    Router: Stub,
    navigateTo: vi.fn(),
    preload: vi.fn(),
    route: { pathname: "/" },
  };
});

vi.mock("$lib/db-sync/pb-sync", () => ({
  cleanupLegacyCaches: vi.fn(async () => {}),
  ensureDbReady: vi.fn(async () => {}),
}));

vi.mock("../lib/components/HeaderNav.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

vi.mock("../lib/components/ui/Toast.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

// Le panneau d'accès aux documents est monté par App mais hors du périmètre
// de ce test : le doubler évite d'instancier TeamdocsStore (collection pb-sync
// non mockée ici).
vi.mock("../lib/components/documents/DocumentsAccessShell.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

vi.mock("$lib/documents/documents-access.svelte", () => ({
  documentsAccess: {
    active: false,
    docCount: 0,
    config: null,
    selectedDocId: null,
    hasUnread: false,
    open: vi.fn(),
    close: vi.fn(),
    select: vi.fn(),
  },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { toastStub } from "$lib/test/toast-stub";
import { globalState } from "$lib/stores/GlobalState.svelte";
import App from "../App.svelte";

/** Le store fautif est doublé : la racine ne doit plus le consulter. */
vi.mock("$lib/stores/ProductsStore.svelte", () => ({
  productsStore: {
    error: "PocketBase respondit 500: internal database failure",
  },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => {
  const globalState = {
    isAuthenticated: true,
    sessionStatus: "active",
    userId: "apptestuser00001",
    user: { name: "Test" },
    hydration: Promise.resolve("complete"),
    authModal: {
      isOpen: false,
      showLogin: true,
      prefillEmail: null,
      pendingPath: null,
    },
    initializeAuth: vi.fn(async () => {}),
    startBootSession: vi.fn(async () => "complete"),
    initializeScrollDirection: vi.fn(),
    loadLocalCache: vi.fn(async () => {}),
    consumePendingPath: vi.fn(() => null),
    refreshAuthAfterLogin: vi.fn(async () => {}),
    openAuthModal: vi.fn(),
    closeAuthModal: vi.fn(),
    logout: vi.fn(async () => {}),
  };
  return {
    globalState,
    sessionOrchestrator: {
      startSession: vi.fn(async () => "complete"),
      notifyAuthSafety: vi.fn(),
      suspend: vi.fn(),
    },
  };
});

describe("App — canaux d'erreur", () => {
  beforeEach(() => {
    vi.mocked(globalState.initializeAuth).mockReset();
    vi.mocked(globalState.initializeAuth).mockResolvedValue(undefined);
    vi.mocked(globalState.startBootSession).mockReset();
    vi.mocked(globalState.startBootSession).mockResolvedValue("complete");
    toastStub.reset();
  });

  afterEach(() => cleanupSvelte());

  it("ne promeut plus une erreur de store en alerte globale", async () => {
    const target = mountSvelte(App);

    // Laisse le boot (onMount) et les imports dynamiques se résoudre.
    await waitForTick(5);

    expect(target.textContent).not.toContain("internal database failure");
    expect(target.textContent).not.toContain("PocketBase respondit");
  });

  it("un refus de permission au boot n'est pas présenté comme une panne réseau", async () => {
    vi.mocked(globalState.startBootSession).mockResolvedValueOnce("forbidden");

    mountSvelte(App);
    await waitForCondition(
      () =>
        toastStub.update.mock.calls.some(
          ([, updates]) =>
            (updates as { message?: string }).message ===
            "Accès refusé : données mises en cache",
        ),
      "toast permission rendu",
      100,
      flushSync,
    );

    const messages = toastStub.update.mock.calls.map(
      ([, updates]) => (updates as { message?: string }).message,
    );
    expect(messages).toContain("Accès refusé : données mises en cache");
    expect(messages).not.toContain("Mode hors ligne : données mises en cache");
  });

  it("le boot fatal parle du démarrage, jamais d'un cache absent", async () => {
    vi.mocked(globalState.initializeAuth).mockRejectedValueOnce(
      new TypeError("fetch failed"),
    );

    const target = mountSvelte(App);
    await waitForCondition(
      () => target.textContent?.includes("n'a pas pu démarrer") === true,
      "écran ERROR rendu",
      100,
      flushSync,
    );

    expect(target.textContent).toContain("serveur injoignable");
    expect(target.textContent).toContain("rechargez la page");
    expect(target.textContent).not.toContain("données du cache");
    expect(target.textContent).not.toContain("Reconnectez-vous");
  });
});
