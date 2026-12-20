/**
 * @vitest-environment happy-dom
 */

/**
 * App — câblage du contexte cutover vers AuthModal, et fin de connexion.
 *
 * Contrat : `App.svelte` transmet à la modale `cutover`, `initialView` et
 * `defaultEmail`. En cutover, l'email prérempli vient de la trace Appwrite
 * (`appwrite-user-email`) quand aucun email explicite n'est fourni ; hors
 * cutover, la trace est ignorée. Le boot n'ouvre jamais la modale cutover.
 * `handleLoginSuccess` remet le contexte à zéro, délègue toute la mécanique de
 * session à `completeLoginAfterAuth` et ne garde que ses effets d'interface
 * (fermeture, `preload`, navigation avec garde d'origine).
 *
 * Seam : App réelle + globalState mocké (état d'authModal pilotable) + sonde
 * AuthModal qui expose les props reçues dans le DOM. La logique de calcul du
 * cutover et de fin de connexion est couverte côté store
 * (`globalstate-cutover.test.ts`, `globalstate-login-completion.test.ts`).
 */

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

const appStateMock = vi.hoisted(() => ({
  isAuthenticated: false,
  userId: null as string | null,
  user: null as { name: string } | null,
  userTeams: [] as string[],
  hydration: Promise.resolve("complete"),
  sessionStatus: "anonymous" as "anonymous" | "active" | "expired",
  authModal: {
    isOpen: false,
    showLogin: true,
    initialView: null as string | null,
    pendingPath: null as string | null,
    prefillEmail: null as string | null,
    cutover: false,
  },
  initializeAuth: vi.fn(async () => {}),
  startBootSession: vi.fn(async () => "complete"),
  initializeScrollDirection: vi.fn(),
  loadLocalCache: vi.fn(async () => {}),
  completeLoginAfterAuth: vi.fn(async () => ({
    authenticated: true as const,
    target: "/dashboard",
    reauthenticated: false,
  })),
  openAuthModal: vi.fn(),
  closeAuthModal: vi.fn(),
  logout: vi.fn(async () => {}),
}));

vi.mock("$lib/router", async () => {
  const { default: Stub } = await import("$lib/test/Stub.svelte");
  return {
    Router: Stub,
    navigateTo: vi.fn(),
    preload: vi.fn(),
    route: { pathname: "/" },
  };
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

vi.mock("../lib/components/AuthModal.svelte", async () => {
  const { default: Probe } = await import("./harness/AuthModalProbe.svelte");
  return { default: Probe };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: appStateMock,
  sessionOrchestrator: {
    startSession: vi.fn(async () => "complete"),
    notifyAuthSafety: vi.fn(),
    suspend: vi.fn(),
  },
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { navigateTo, preload, route } from "$lib/router";
import App from "../App.svelte";

const LEGACY_EMAIL_KEY = "appwrite-user-email";

function resetAuthModal(): void {
  Object.assign(appStateMock.authModal, {
    isOpen: false,
    showLogin: true,
    initialView: null,
    pendingPath: null,
    prefillEmail: null,
    cutover: false,
  });
}

async function mountAndReadProbe(): Promise<HTMLElement> {
  const target = mountSvelte(App);
  await waitForCondition(
    () => target.querySelector("[data-auth-probe]") !== null,
    "sonde AuthModal montée",
    100,
    flushSync,
  );
  return target.querySelector<HTMLElement>("[data-auth-probe]")!;
}

describe("App — câblage AuthModal / cutover", () => {
  beforeEach(() => {
    appStateMock.isAuthenticated = false;
    appStateMock.userId = null;
    appStateMock.user = null;
    appStateMock.sessionStatus = "anonymous";
    vi.clearAllMocks();
    appStateMock.closeAuthModal.mockImplementation(() => {
      Object.assign(appStateMock.authModal, {
        isOpen: false,
        cutover: false,
        initialView: null,
      });
    });
    route.pathname = "/";
    localStorage.clear();
    resetAuthModal();
  });

  afterEach(() => cleanupSvelte());

  it("le boot n'ouvre aucune modale cutover", async () => {
    localStorage.setItem(LEGACY_EMAIL_KEY, "legacy@example.org");

    const probe = await mountAndReadProbe();

    expect(probe.dataset.open).toBe("false");
    expect(appStateMock.openAuthModal).not.toHaveBeenCalled();
  });

  it("en cutover, defaultEmail vient de l'email Appwrite legacy", async () => {
    appStateMock.authModal.cutover = true;
    localStorage.setItem(LEGACY_EMAIL_KEY, "legacy@example.org");

    const probe = await mountAndReadProbe();

    expect(probe.dataset.cutover).toBe("true");
    expect(probe.dataset.defaultEmail).toBe("legacy@example.org");
    expect(probe.dataset.initialView).toBe("none");
  });

  it("en cutover, l'email explicite prime sur la trace legacy", async () => {
    appStateMock.authModal.cutover = true;
    appStateMock.authModal.prefillEmail = "typed@example.org";
    localStorage.setItem(LEGACY_EMAIL_KEY, "legacy@example.org");

    const probe = await mountAndReadProbe();

    expect(probe.dataset.defaultEmail).toBe("typed@example.org");
  });

  it("hors cutover, la trace legacy est ignorée", async () => {
    localStorage.setItem(LEGACY_EMAIL_KEY, "legacy@example.org");

    const probe = await mountAndReadProbe();

    expect(probe.dataset.cutover).toBe("false");
    expect(probe.dataset.defaultEmail).toBe("");
  });

  it("initialView et prefillEmail sont transmis (repli « mot de passe oublié »)", async () => {
    appStateMock.authModal.initialView = "forgot";
    appStateMock.authModal.prefillEmail = "reset@example.org";

    const probe = await mountAndReadProbe();

    expect(probe.dataset.initialView).toBe("forgot");
    expect(probe.dataset.defaultEmail).toBe("reset@example.org");
  });

  it("la modale cutover reste fermable, le mode expiré reste bloquant", async () => {
    appStateMock.authModal.cutover = true;
    const cutoverProbe = await mountAndReadProbe();
    expect(cutoverProbe.dataset.dismissible).toBe("true");
    cleanupSvelte();

    resetAuthModal();
    appStateMock.authModal.cutover = false;
    appStateMock.sessionStatus = "expired";
    appStateMock.authModal.isOpen = true;
    const expiredProbe = await mountAndReadProbe();
    expect(expiredProbe.dataset.dismissible).toBe("false");
  });

  it("handleLoginSuccess remet cutover et initialView à zéro", async () => {
    appStateMock.authModal.isOpen = true;
    appStateMock.authModal.cutover = true;
    appStateMock.authModal.initialView = "forgot";

    const target = mountSvelte(App);
    await waitForCondition(
      () => target.querySelector("[data-probe-success]") !== null,
      "bouton succès monté",
      100,
      flushSync,
    );

    target.querySelector<HTMLButtonElement>("[data-probe-success]")!.click();
    flushSync();

    await waitForCondition(
      () => vi.mocked(navigateTo).mock.calls.length > 0,
      "navigation post-login",
      100,
      flushSync,
    );

    expect(appStateMock.authModal.isOpen).toBe(false);
    expect(appStateMock.authModal.cutover).toBe(false);
    expect(appStateMock.authModal.initialView).toBeNull();
    // Toute la mécanique de session vit dans le store ; App ne fournit que
    // l'effet d'interface et navigue vers la cible rendue.
    expect(appStateMock.completeLoginAfterAuth).toHaveBeenCalledTimes(1);
    expect(preload).toHaveBeenCalledWith("/dashboard");
    expect(navigateTo).toHaveBeenCalledWith("/dashboard");
  });

  it("ne redirige pas après une ré-authentification du même compte", async () => {
    appStateMock.completeLoginAfterAuth.mockResolvedValueOnce({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: true,
    });

    const target = mountSvelte(App);
    await waitForCondition(
      () => target.querySelector("[data-probe-success]") !== null,
      "bouton succès monté",
      100,
      flushSync,
    );

    target.querySelector<HTMLButtonElement>("[data-probe-success]")!.click();
    flushSync();
    await waitForTick(2);

    expect(appStateMock.completeLoginAfterAuth).toHaveBeenCalledTimes(1);
    expect(preload).not.toHaveBeenCalled();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("la garde d'origine empêche la redirection si l'utilisateur a navigué pendant l'hydratation", async () => {
    let resolveOutcome!: (value: {
      authenticated: true;
      target: string;
      reauthenticated: boolean;
    }) => void;
    appStateMock.completeLoginAfterAuth.mockImplementationOnce(
      () =>
        new Promise<{
          authenticated: true;
          target: string;
          reauthenticated: boolean;
        }>((resolve) => {
          resolveOutcome = resolve;
        }),
    );

    const target = mountSvelte(App);
    await waitForCondition(
      () => target.querySelector("[data-probe-success]") !== null,
      "bouton succès monté",
      100,
      flushSync,
    );

    target.querySelector<HTMLButtonElement>("[data-probe-success]")!.click();
    flushSync();

    // L'utilisateur reprend la main pendant l'hydratation locale.
    route.pathname = "/recipe";
    resolveOutcome({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: false,
    });
    await waitForTick(2);

    expect(navigateTo).not.toHaveBeenCalled();
  });
});
