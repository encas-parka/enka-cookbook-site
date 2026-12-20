/**
 * @vitest-environment happy-dom
 */

/**
 * Boot sur l'accueil — vrai routeur sv-router, vrai `App.svelte`.
 *
 * Contrat : une session valide qui boot sur `/` atterrit sur `/dashboard`
 * avant le montage de `HomePage`. Le test pilote `window.location` (oracle)
 * plutôt qu'un mock de `navigateTo` : un mock masquerait la course entre le
 * `navigate()` de l'app et l'`onNavigate(undefined)` du montage de `<Router>`,
 * qui annulait la redirection en vol (cause du bug).
 */

const authMock = vi.hoisted(() => ({ isAuthenticated: true }));

// happy-dom n'a pas EventSource : les lazy imports de pages ouvrent un realtime PB.
vi.hoisted(() => {
  class EventSourceStub {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    readyState = 0;
    addEventListener(): void {}
    removeEventListener(): void {}
    close(): void {}
  }
  Object.defineProperty(globalThis, "EventSource", {
    value: EventSourceStub,
    writable: true,
    configurable: true,
  });
});

vi.mock(import("$lib/db-sync/pb-sync"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    cleanupLegacyCaches: vi.fn(async () => {}),
    ensureDbReady: vi.fn(async () => {}),
  };
});

vi.mock("../lib/components/HeaderNav.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

vi.mock("../lib/components/ui/Toast.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

vi.mock("../lib/components/ui/SyncFreshnessBanner.svelte", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return { default: Stub };
});

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

// Le boot chargé par les lazy imports ne doit pas appeler PocketBase ici.
vi.mock(import("$lib/services/pb-auth"), async (importOriginal) => ({
  ...(await importOriginal()),
  refreshAuthToken: vi.fn(async () => {}),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    get isAuthenticated() {
      return authMock.isAuthenticated;
    },
    sessionStatus: "active",
    userId: "apptestuser00001",
    user: { name: "Test" },
    userTeams: [],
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
    logout: vi.fn(async () => {}),
  },
  sessionOrchestrator: {
    startSession: vi.fn(async () => "complete"),
    notifyAuthSafety: vi.fn(),
    suspend: vi.fn(),
  },
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import App from "../App.svelte";

async function waitForUrl(expected: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (window.location.pathname !== expected) {
    if (Date.now() > deadline) {
      throw new Error(`URL ${window.location.pathname}, attendu ${expected}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("Boot sur l'accueil", () => {
  beforeEach(() => {
    authMock.isAuthenticated = true;
    window.history.replaceState({ _routerIndex: 0 }, "", "/");
  });

  afterEach(() => cleanupSvelte());

  it("authentifié : redirection réelle vers /dashboard", async () => {
    mountSvelte(App);

    await waitForUrl("/dashboard");

    expect(window.location.pathname).toBe("/dashboard");
  });

  it("visiteur : aucun changement d'URL", async () => {
    authMock.isAuthenticated = false;

    mountSvelte(App);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(window.location.pathname).toBe("/");
  });
});
