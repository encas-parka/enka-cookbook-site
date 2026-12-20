/**
 * @vitest-environment happy-dom
 */

/**
 * App — branchement de la barre d'actions mobile dans la coquille.
 *
 * Contrat : `PageActionDock` est montée à la racine de la coquille, donc sœur
 * du conteneur qui porte le header transformé (un descendant `fixed` y serait
 * positionné relativement). `App` pousse `route.pathname` en `$effect.pre` :
 * une navigation périme la config de la page précédente avant que la nouvelle
 * page ne pose la sienne, donc la barre ne montre jamais une action héritée.
 *
 * Seam : coquille réelle et `PageActionDock` réel ; frontières doublées
 * (routeur réactif stub, chrome, orchestrateur). Les stores de barre sont les
 * vrais singletons. La route doublée (`RouteActionsStub`) confie un snippet
 * `navActions` réel au store : le dernier cas va jusqu'au clic, qui doit
 * atteindre le handler de la page.
 */

const authMock = vi.hoisted(() => ({ isAuthenticated: true }));

vi.mock("$lib/router", async () => {
  const { default: Stub } = await import("$lib/test/RouteActionsStub.svelte");
  const { routeStub } = await import("$lib/test/route-stub.svelte");
  return {
    Router: Stub,
    navigateTo: vi.fn(),
    preload: vi.fn(),
    route: routeStub,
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

vi.mock("../lib/components/ui/SyncFreshnessBanner.svelte", async () => {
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
    closeAuthModal: vi.fn(),
    logout: vi.fn(async () => {}),
  },
  sessionOrchestrator: {
    startSession: vi.fn(async () => "complete"),
    notifyAuthSafety: vi.fn(),
    suspend: vi.fn(),
  },
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRawSnippet, flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
import { routeStub } from "$lib/test/route-stub.svelte";
import { routeActionsStub } from "$lib/test/RouteActionsStub.svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import App from "../App.svelte";

const saveAction = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" aria-label="Enregistrer">Enregistrer</button></div>',
}));

const exportActions = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" aria-label="Exporter">Exporter</button><button type="button" class="btn" aria-label="Imprimer">Imprimer</button></div>',
}));

function toolbar(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="toolbar"]');
}

beforeEach(() => {
  authMock.isAuthenticated = true;
  routeStub.pathname = "/page-a";
  routeActionsStub.onSave = vi.fn();
  // `reset()` ne touche pas au chemin : le chemin est poussé par la coquille.
  navBarStore.setCurrentPath(null);
  navBarStore.reset();
  panelTriggerStore.reset();
});

afterEach(() => cleanupSvelte());

describe("App — barre d'actions mobile", () => {
  it("monte la barre à la racine de la coquille et y rend les actions de la page", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({ actions: saveAction });
    flushSync();

    const bar = toolbar(target);
    expect(bar).not.toBeNull();
    // Sœur du conteneur de contenu : jamais descendante d'un ancêtre transformé.
    expect(bar!.parentElement).toBe(target);
    expect(bar!.querySelector('[aria-label="Enregistrer"]')).not.toBeNull();
  });

  it("navigation vers une page sans action : plus aucune action dans la barre", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({ actions: saveAction });
    flushSync();
    expect(toolbar(target)).not.toBeNull();

    routeStub.pathname = "/page-b";
    flushSync();

    expect(toolbar(target)).toBeNull();
  });

  it("navigation vers une page avec actions : la barre montre les nouvelles actions", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({ actions: saveAction });
    flushSync();

    routeStub.pathname = "/page-b";
    flushSync();
    // Ce que fait le `$effect` de la page d'arrivée.
    navBarStore.setConfig({ actions: exportActions });
    flushSync();

    const bar = toolbar(target);
    expect(bar).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Exporter"]')).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Imprimer"]')).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Enregistrer"]')).toBeNull();
  });

  it("une page de route confie son navActions : la barre le rend et le clic atteint le handler", async () => {
    const target = mountSvelte(App);

    // Le boot de la coquille est asynchrone : le `Router` doublé ne monte la
    // page qu'une fois `appState` passé à READY.
    await waitForCondition(
      () => target.querySelector('[data-testid="route-actions-stub"]') !== null,
      "page de route montée",
      100,
      flushSync,
    );

    const bar = toolbar(target);
    expect(bar).not.toBeNull();
    // Hors du conteneur transformé du header (même contrat qu'au montage).
    expect(bar!.parentElement).toBe(target);

    const button = bar!.querySelector<HTMLButtonElement>(
      '[aria-label="Enregistrer"]',
    );
    expect(button).not.toBeNull();

    button!.click();
    flushSync();

    expect(routeActionsStub.onSave).toHaveBeenCalledTimes(1);
  });

  it("dockActions n'alimente que la barre ; le header garde actions", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({
      actions: saveAction,
      dockActions: exportActions,
    });
    flushSync();

    const bar = toolbar(target);
    expect(bar).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Exporter"]')).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Imprimer"]')).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Enregistrer"]')).toBeNull();

    // `HeaderNav` lit `actions` ; la barre lit `dockActions`.
    expect(navBarStore.actions).toBe(saveAction);
    expect(navBarStore.dockActions).toBe(exportActions);
  });

  it("sans dockActions, la barre reprend actions (repli)", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({ actions: saveAction });
    flushSync();

    const bar = toolbar(target);
    expect(bar).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Enregistrer"]')).not.toBeNull();
    expect(navBarStore.dockActions).toBe(saveAction);
  });

  // La portée « routes d'événement » n'est pas vérifiée ici : la coquille ne
  // monte jamais le slot (seul EventLayout l'enregistre). La garde de route se
  // lit dans l'intégration EventLayout.share-journey.test.ts (non-éditeur /
  // hors branche) et dans PageActionDock.test.ts (store non enregistré).

  it("navigation : dockActions périmé ne rend rien, ni header ni barre", () => {
    const target = mountSvelte(App);

    navBarStore.setConfig({
      actions: saveAction,
      dockActions: exportActions,
    });
    flushSync();
    expect(toolbar(target)).not.toBeNull();

    routeStub.pathname = "/page-b";
    flushSync();

    expect(toolbar(target)).toBeNull();
    expect(navBarStore.actions).toBeUndefined();
    expect(navBarStore.dockActions).toBeUndefined();
  });
});
