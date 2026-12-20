/**
 * @vitest-environment happy-dom
 */

/**
 * GlobalState — fin de connexion commune (`completeLoginAfterAuth`).
 *
 * Cause racine : la modale et l'auto-login après reset reconstruisaient chacun
 * l'orchestration post-authentification, avec des périmètres différents (le
 * reset n'armait ni la sûreté de ré-authentification, ni le toast
 * d'hydratation). Un seul point d'entrée possède désormais cette mécanique ; il
 * rend une issue typée (authentifié ou non, cible, drapeau de
 * ré-authentification) aux composants qui ne gardent que leurs effets
 * d'interface.
 *
 * Seam : vraie façade GlobalState (composition) + SessionCoordinator + AuthUI
 * + vrais stores + vrai pb-sync + transport PB factice (FakePocketBase) +
 * fake-indexeddb. `pb-auth` pilote l'identité,
 * `openSessionRealtime` est doublé (aucun transport réel), `toastService` est
 * remplacé par le stub partagé, et le statut de session (`sessionState`) /
 * `notifyAuthSafety` sont observés pour prouver les transitions et effets de
 * session.
 *
 * Contrats épinglés :
 *  - la méthode attend `refreshAuthAfterLogin` (cache local prêt) puis rend la
 *    cible par défaut ou l'intention mémorisée, qu'elle consomme ;
 *  - `refreshAuthAfterLogin` résout toujours au cache local et rend `true`
 *    quand une hydratation neuve est lancée, `false` sinon ;
 *  - sans session, elle rend `authenticated: false` et laisse le statut
 *    anonyme ;
 *  - une session expirée rouverte sur le même compte : une hydratation neuve
 *    porte le resync (aucun `notifyAuthSafety` en double) ; si une hydratation
 *    était déjà en vol, `notifyAuthSafety` la couvre seul ;
 *  - une session expirée rouverte sur un autre compte suit le chemin normal ;
 *  - le toast d'hydratation porte les mêmes messages qu'avant l'extraction.
 */

const authMock = vi.hoisted(() => {
  type FakeUser = {
    id: string;
    name: string;
    email: string;
    emailVerification: boolean;
  };
  let current: FakeUser | null = null;
  const listeners = new Set<(user: FakeUser | null) => void>();
  const emit = (user: FakeUser | null) => {
    for (const cb of [...listeners]) cb(user);
  };
  return {
    USER_A: {
      id: "userghald00001",
      name: "ghald",
      email: "ghald@dev.local",
      emailVerification: true,
    },
    USER_B: {
      id: "userold00000001",
      name: "olduser",
      email: "old@dev.local",
      emailVerification: true,
    },
    set(user: FakeUser | null) {
      current = user;
    },
    reset() {
      current = null;
    },
    getCurrentUser: (): FakeUser | null => current,
    loginWithPassword: vi.fn(async (): Promise<FakeUser> => {
      if (!current) throw new Error("[authMock] no current user");
      return current;
    }),
    logout: vi.fn(() => {
      current = null;
      emit(null);
    }),
    onAuthChange: (cb: (user: FakeUser | null) => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
});

vi.mock("$lib/services/pb-auth", () => ({
  getCurrentUser: authMock.getCurrentUser,
  loginWithPassword: authMock.loginWithPassword,
  logout: authMock.logout,
  onAuthChange: authMock.onAuthChange,
  PB_AUTH_STORAGE_KEY: "pocketbase_auth",
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/db-sync/session-realtime", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/db-sync/session-realtime")>();
  return { ...actual, openSessionRealtime: vi.fn(async () => {}) };
});

vi.mock("$lib/router", () => ({
  route: { pathname: "/", params: {}, search: {} },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { MockInstance } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { toastStub } from "$lib/test/toast-stub";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";
import { db } from "$lib/db-sync/pb-sync";

function resetAuthModal(): void {
  globalState.authModal.isOpen = false;
  globalState.authModal.showLogin = true;
  globalState.authModal.initialView = null;
  globalState.authModal.pendingPath = null;
  globalState.authModal.prefillEmail = null;
  globalState.authModal.cutover = false;
}

describe("GlobalState — fin de connexion commune", () => {
  let safetySpy: MockInstance;

  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    sessionState.markAnonymous();
    // Surface de fermeture du transport absente du fake : stub local, pour
    // que le teardown de session l'appelle.
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    resetAuthModal();
    toastStub.reset();
    // La sûreté programme un resync débouncé : on n'observe que l'appel.
    safetySpy = vi
      .spyOn(sessionOrchestrator, "notifyAuthSafety")
      .mockImplementation(() => {});
    await waitForTick(1);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await globalState.logout().catch(() => {});
    await globalState.hydration.catch(() => {});
    sessionState.markAnonymous();
  });

  it("ouvre la session, passe le statut actif et rend la cible par défaut", async () => {
    authMock.set(authMock.USER_A);

    const outcome = await globalState.completeLoginAfterAuth();

    expect(outcome).toEqual({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: false,
    });
    expect(globalState.isAuthenticated).toBe(true);
    expect(globalState.sessionStatus).toBe("active");
    expect(safetySpy).not.toHaveBeenCalled();
  });

  it("consomme l'intention mémorisée et la rend comme cible", async () => {
    authMock.set(authMock.USER_A);
    globalState.authModal.pendingPath = "/event/abc123";

    const outcome = await globalState.completeLoginAfterAuth();

    expect(outcome).toMatchObject({
      authenticated: true,
      target: "/event/abc123",
    });
    // Usage unique : un login ultérieur ne doit pas renvoyer sur la même page.
    expect(globalState.authModal.pendingPath).toBeNull();
  });

  it("sans session ouverte, rend une issue non authentifiée et laisse le statut anonyme", async () => {
    authMock.reset();

    const outcome = await globalState.completeLoginAfterAuth();

    expect(outcome).toEqual({ authenticated: false });
    expect(globalState.sessionStatus).toBe("anonymous");
    expect(safetySpy).not.toHaveBeenCalled();
  });

  it("ré-authentifie le même compte avec hydratation neuve : pas de notifyAuthSafety, aucun toast d'hydratation", async () => {
    authMock.set(authMock.USER_A);
    // Une hydratation terminée laisse retomber le cache local posé : la
    // ré-authentification en relance une neuve, qui porte le resync.
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    sessionState.markExpired();

    const outcome = await globalState.completeLoginAfterAuth();
    await globalState.hydration;

    expect(outcome).toEqual({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: true,
    });
    expect(globalState.sessionStatus).toBe("active");
    expect(safetySpy).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("ré-authentifie le même compte avec hydratation déjà en vol : notifyAuthSafety seul", async () => {
    authMock.set(authMock.USER_A);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(sessionOrchestrator, "startSession").mockImplementation(
      async () => {
        await gate;
        return "complete";
      },
    );

    // Hydratation commencée et laissée en vol (phase réseau gatée).
    await globalState.refreshAuthAfterLogin();
    sessionState.markExpired();

    const outcome = await globalState.completeLoginAfterAuth();

    expect(outcome).toEqual({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: true,
    });
    expect(globalState.sessionStatus).toBe("active");
    expect(safetySpy).toHaveBeenCalledTimes(1);
    expect(toastStub.success).not.toHaveBeenCalled();

    release();
    await globalState.hydration;
  });

  it("refreshAuthAfterLogin résout au cache local et rend true/false", async () => {
    authMock.set(authMock.USER_A);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const startSpy = vi
      .spyOn(sessionOrchestrator, "startSession")
      .mockImplementation(async () => {
        await gate;
        return "complete";
      });

    // Hydratation neuve : la promesse résout au cache local alors que la
    // phase réseau est encore bloquée.
    const started = await globalState.refreshAuthAfterLogin();
    expect(started).toBe(true);

    // Même compte et hydratation déjà en vol : rien de neuf n'est lancé.
    const shared = await globalState.refreshAuthAfterLogin();
    expect(shared).toBe(false);

    release();
    await globalState.hydration;

    // Hydratation terminée : une nouvelle demande repart d'une hydratation neuve.
    const restarted = await globalState.refreshAuthAfterLogin();
    expect(restarted).toBe(true);
    await globalState.hydration;

    expect(startSpy).toHaveBeenCalledTimes(2);
  });

  it("session expirée puis un autre compte : chemin normal, sans sûreté", async () => {
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    sessionState.markExpired();
    authMock.set(authMock.USER_B);

    const outcome = await globalState.completeLoginAfterAuth();

    expect(outcome).toEqual({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: false,
    });
    expect(globalState.sessionStatus).toBe("active");
    expect(globalState.userId).toBe(authMock.USER_B.id);
    expect(safetySpy).not.toHaveBeenCalled();
  });

  it("arme le toast d'hydratation aux mêmes messages qu'avant l'extraction", async () => {
    authMock.set(authMock.USER_A);

    await globalState.completeLoginAfterAuth();
    await globalState.hydration;

    expect(toastStub.success).toHaveBeenCalledWith("Vos données sont à jour");
  });
});
