/**
 * @vitest-environment jsdom
 */

/**
 * GlobalState — orchestration du contexte cutover Appwrite → PocketBase.
 *
 * Cause racine : au cutover, chaque navigateur qui porte encore une identité
 * Appwrite (`appwrite-user-*`, `cookieFallback`) est déconnecté de PocketBase.
 * L'app doit lui expliquer la situation dans la modale d'auth — mais seulement
 * quand la modale s'ouvre, jamais au boot, et seulement tant qu'une
 * authentification PocketBase n'a pas réussi (`enka-cutover-resolved`).
 *
 * Seam : vraie façade GlobalState + vrai AuthUI (propriétaire de la modale et
 * du cutover) + vrais stores + vrai pb-sync + transport PB factice
 * (FakePocketBase) + fake-indexeddb. `pb-auth` est mocké (identité pilotable),
 * `openSessionRealtime` est doublé (aucun transport réel).
 *
 * Contrats épinglés :
 *  - `cutover = trace legacy && aucune session PB && marqueur absent` ;
 *  - aucun boot n'ouvre la modale cutover ;
 *  - une auth réussie (boot avec session, login) pose `enka-cutover-resolved` ;
 *  - après logout, le bandeau ne revient pas et les clés legacy restent intactes ;
 *  - fermer le bandeau ne fait ni logout ni purge ;
 *  - `expired` force `cutover = false` ;
 *  - `initialView` / `prefillEmail` sont conservés pour le repli de la
 *    récupération.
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
    set(user: FakeUser | null) {
      current = user;
    },
    reset() {
      current = null;
    },
    getCurrentUser: (): FakeUser | null => current,
    loginWithPassword: vi.fn(async (): Promise<FakeUser> => {
      if (!current) throw new Error("[authMock] no current user");
      emit(current);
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

// Le navigateur de test n'implémente pas matchMedia — requis par les
// MediaQuery d'AuthUI, évaluées au chargement du module.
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

vi.mock("$lib/services/pb-auth", () => ({
  getCurrentUser: authMock.getCurrentUser,
  loginWithPassword: authMock.loginWithPassword,
  logout: authMock.logout,
  onAuthChange: authMock.onAuthChange,
  PB_AUTH_STORAGE_KEY: "pocketbase_auth",
}));

// Les signaux de session ne doivent pas armer un vrai transport dans ces
// scénarios d'orchestration.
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
import { currentFakePb } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { db } from "$lib/db-sync/pb-sync";

const CUTOVER_RESOLVED_KEY = "enka-cutover-resolved";
const LEGACY_USER_ID_KEY = "appwrite-user-id";
const LEGACY_USER_EMAIL_KEY = "appwrite-user-email";
const LEGACY_EMAIL = "legacy@example.org";

function seedLegacyIdentity(): void {
  localStorage.setItem(LEGACY_USER_ID_KEY, "user-legacy-000001");
  localStorage.setItem(LEGACY_USER_EMAIL_KEY, LEGACY_EMAIL);
}

function resetAuthModal(): void {
  globalState.authModal.isOpen = false;
  globalState.authModal.showLogin = true;
  globalState.authModal.initialView = null;
  globalState.authModal.pendingPath = null;
  globalState.authModal.prefillEmail = null;
  globalState.authModal.cutover = false;
  globalState.authModal.expired = false;
}

describe("GlobalState — contexte cutover dans la modale d'auth", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    // Surface de fermeture du transport absente du fake : stub local, pour
    // que le teardown de session l'appelle.
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    resetAuthModal();
    await waitForTick(1);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await globalState.logout().catch(() => {});
    await globalState.hydration.catch(() => {});
  });

  describe("calcul à l'ouverture (trace × session × marqueur)", () => {
    it("trace legacy seule : cutover vrai", () => {
      seedLegacyIdentity();

      globalState.openAuthModal();

      expect(globalState.authModal.cutover).toBe(true);
      expect(globalState.authModal.isOpen).toBe(true);
    });

    it("aucun signal legacy : cutover faux", () => {
      globalState.openAuthModal();

      expect(globalState.authModal.cutover).toBe(false);
    });

    it("EnkaDB / cache local seul : cutover faux", () => {
      localStorage.setItem("enka-cache-owner", "user-0000000001");

      globalState.openAuthModal();

      expect(globalState.authModal.cutover).toBe(false);
    });

    it("trace + identité PocketBase : cutover faux", () => {
      seedLegacyIdentity();
      authMock.set(authMock.USER_A);

      globalState.openAuthModal();

      expect(globalState.authModal.cutover).toBe(false);
    });

    it("trace + marqueur résolu : cutover faux", () => {
      seedLegacyIdentity();
      localStorage.setItem(CUTOVER_RESOLVED_KEY, "1");

      globalState.openAuthModal();

      expect(globalState.authModal.cutover).toBe(false);
    });

    it("une surcharge explicite prime sur le calcul", () => {
      seedLegacyIdentity();
      globalState.openAuthModal({ cutover: false });
      expect(globalState.authModal.cutover).toBe(false);

      localStorage.clear();
      globalState.openAuthModal({ cutover: true });
      expect(globalState.authModal.cutover).toBe(true);
    });

    it("requestAuth calcule le cutover et revient à la connexion", () => {
      seedLegacyIdentity();
      globalState.openAuthModal({ initialView: "forgot" });

      globalState.requestAuth("/dashboard/teams");

      expect(globalState.authModal.isOpen).toBe(true);
      expect(globalState.authModal.cutover).toBe(true);
      expect(globalState.authModal.showLogin).toBe(true);
      // Une vue explicite laissée par une demande précédente ne ressurgit pas.
      expect(globalState.authModal.initialView).toBeNull();
      expect(globalState.authModal.pendingPath).toBe("/dashboard/teams");
      expect(globalState.authModal.prefillEmail).toBeNull();
    });

    it("expired force cutover = false, même avec une trace legacy", () => {
      seedLegacyIdentity();

      globalState.openAuthModal({ expired: true });

      expect(globalState.authModal.expired).toBe(true);
      expect(globalState.authModal.cutover).toBe(false);
    });
  });

  describe("vue d'ouverture explicite", () => {
    it("initialView et prefillEmail sont conservés jusqu'à la modale", () => {
      globalState.openAuthModal({
        initialView: "forgot",
        prefillEmail: LEGACY_EMAIL,
      });

      expect(globalState.authModal.initialView).toBe("forgot");
      expect(globalState.authModal.prefillEmail).toBe(LEGACY_EMAIL);
      expect(globalState.authModal.cutover).toBe(false);
    });

    it("sans option, initialView revient au défaut", () => {
      globalState.openAuthModal({ initialView: "forgot" });

      globalState.openAuthModal();

      expect(globalState.authModal.initialView).toBeNull();
    });
  });

  describe("marqueur enka-cutover-resolved", () => {
    it("le boot avec session pose le marqueur", async () => {
      seedLegacyIdentity();
      authMock.set(authMock.USER_A);

      await globalState.initializeAuth();

      expect(localStorage.getItem(CUTOVER_RESOLVED_KEY)).toBe("1");
    });

    it("le login pose le marqueur", async () => {
      authMock.set(authMock.USER_A);

      await globalState.refreshAuthAfterLogin();
      await globalState.hydration;

      expect(localStorage.getItem(CUTOVER_RESOLVED_KEY)).toBe("1");
    });

    it("après logout, le bandeau ne revient pas et les clés legacy restent", async () => {
      seedLegacyIdentity();
      authMock.set(authMock.USER_A);
      await globalState.refreshAuthAfterLogin();
      await globalState.hydration;

      await globalState.logout();

      expect(localStorage.getItem(CUTOVER_RESOLVED_KEY)).toBe("1");
      expect(localStorage.getItem(LEGACY_USER_ID_KEY)).toBe(
        "user-legacy-000001",
      );
      expect(localStorage.getItem(LEGACY_USER_EMAIL_KEY)).toBe(LEGACY_EMAIL);

      globalState.openAuthModal();
      expect(globalState.authModal.cutover).toBe(false);
    });
  });

  describe("fermeture du bandeau cutover", () => {
    it("ne fait ni logout ni purge et ne pose pas le marqueur", async () => {
      seedLegacyIdentity();
      authMock.logout.mockClear();

      globalState.openAuthModal();
      expect(globalState.authModal.cutover).toBe(true);

      // Ce que fait le bouton « Plus tard » de la modale : fermer, rien d'autre.
      globalState.authModal.isOpen = false;
      await waitForTick(1);

      expect(authMock.logout).not.toHaveBeenCalled();
      expect(localStorage.getItem(CUTOVER_RESOLVED_KEY)).toBeNull();
      expect(localStorage.getItem(LEGACY_USER_ID_KEY)).toBe(
        "user-legacy-000001",
      );
      expect(localStorage.getItem(LEGACY_USER_EMAIL_KEY)).toBe(LEGACY_EMAIL);
    });
  });
});
