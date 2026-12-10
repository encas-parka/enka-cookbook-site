/**
 * @vitest-environment jsdom
 */

/**
 * GlobalState — source d'identité unique, armement et sortie robuste.
 *
 * Contrats épinglés :
 *  - la vue est une projection du record de l'authStore : boot avec session,
 *    même identité sur refresh / `users.update`, aucune transition ni purge ;
 *  - la transition arme la barrière avant la publication ;
 *  - purge agrégée : un participant en échec n'empêche ni la fin de session ni
 *    l'effacement du token, et le marqueur n'est repositionné que si tout a
 *    réussi ;
 *  - le topic utilisateur ignore une livraison déjà en file après la clôture.
 *
 * Seam : vraie façade GlobalState + vrai AuthIdentity (pont d'identité) + vrais
 * stores + vrai pb-sync + transport PB factice (fake-indexeddb) ; `pb-auth` est
 * mocké (source d'identité pilotable).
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
      id: "usertransitiona1",
      name: "alice",
      email: "alice@dev.local",
      emailVerification: true,
    },
    set(user: FakeUser | null) {
      current = user;
    },
    reset() {
      current = null;
    },
    getCurrentUser: (): FakeUser | null => current,
    emit,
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

const { openSessionRealtimeMock, closeSessionRealtimeMock } = vi.hoisted(
  () => ({
    openSessionRealtimeMock: vi.fn(async () => {}),
    closeSessionRealtimeMock: vi.fn(() => {}),
  }),
);

vi.mock("$lib/db-sync/session-realtime", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/db-sync/session-realtime")>();
  return {
    ...actual,
    openSessionRealtime: openSessionRealtimeMock,
    closeSessionRealtime: closeSessionRealtimeMock,
  };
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
import { makeEvent, T1 } from "./harness/fixtures";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";
import { peekSessionRealtime } from "$lib/db-sync/session-realtime";
import {
  captureIdentityMandate,
  isMandateCurrent,
} from "$lib/db-sync/identity-barrier";
import { pbDate } from "./harness/stub-pb";

const CACHE_OWNER_KEY = "enka-cache-owner";
const EV = "eventtransition0001";

async function loginAs(user: typeof authMock.USER_A): Promise<void> {
  authMock.set(user);
  await authMock.loginWithPassword("alice@dev.local", "x");
  await globalState.refreshAuthAfterLogin();
  await globalState.hydration;
  await waitForTick(2);
}

describe("GlobalState — vue d'identité et armement", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    await waitForTick(1);
  });

  afterEach(async () => {
    await globalState.logout().catch(() => {});
  });

  it("boot avec session : le record est publié, la vue est lue seule", async () => {
    authMock.set(authMock.USER_A);
    const mandate = captureIdentityMandate();

    await globalState.initializeAuth();

    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    expect(globalState.isAuthenticated).toBe(true);
    // Boot avec identité : la barrière a été armée avant publication.
    expect(isMandateCurrent(mandate)).toBe(false);
  });

  it("refresh et mise à jour de son propre record : ni armement, ni purge", async () => {
    await loginAs(authMock.USER_A);
    const mandate = captureIdentityMandate();
    const purge = vi.spyOn(eventsStore, "purgeLocal");
    const hydrationBefore = await globalState.hydration;

    // Le SDK notifie le même record (rotation de token, `users.update`).
    authMock.emit(authMock.USER_A);
    await waitForTick(2);

    expect(isMandateCurrent(mandate)).toBe(true);
    expect(purge).not.toHaveBeenCalled();
    expect(await globalState.hydration).toBe(hydrationBefore);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    purge.mockRestore();
  });

  it("un login même identité n'arme pas la barrière", async () => {
    await loginAs(authMock.USER_A);
    const mandate = captureIdentityMandate();

    await globalState.refreshAuthAfterLogin();

    expect(isMandateCurrent(mandate)).toBe(true);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
  });
});

describe("GlobalState — sortie robuste", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    await waitForTick(1);
  });

  afterEach(async () => {
    await globalState.logout().catch(() => {});
  });

  it("purge en échec : le token est effacé, le marqueur de cache conservé", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);
    expect(localStorage.getItem(CACHE_OWNER_KEY)).toBe(authMock.USER_A.id);
    vi.spyOn(eventsStore, "purgeLocal").mockRejectedValueOnce(
      new Error("IndexedDB indisponible"),
    );

    await globalState.logout();

    // Échec isolé : la session se ferme, le token s'efface, mais le marqueur
    // reste pour que la prochaine transition retente la purge.
    expect(authMock.logout).toHaveBeenCalled();
    expect(globalState.user).toBeNull();
    expect(localStorage.getItem(CACHE_OWNER_KEY)).toBe(authMock.USER_A.id);
  });

  it("le topic utilisateur ignore une livraison après la fin de session", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);
    const key = `user_${authMock.USER_A.id}`;
    await waitForTick(2);
    expect(peekSessionRealtime()?.has(key)).toBe(true);

    await globalState.logout();
    const forceRefresh = vi.spyOn(eventsStore, "forceRefresh");
    currentFakePb().emitToTopic(key, { action: "team_updated" });
    await waitForTick(3);

    expect(forceRefresh).not.toHaveBeenCalled();
    forceRefresh.mockRestore();
  });
});
