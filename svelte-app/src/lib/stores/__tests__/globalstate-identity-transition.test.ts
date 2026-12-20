/**
 * @vitest-environment happy-dom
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
    USER_B: {
      id: "usertransitionb1",
      name: "bob",
      email: "bob@dev.local",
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
import { waitForCondition } from "./harness/wait-for-condition";
import { makeEvent, makeTeamRow, T1 } from "./harness/fixtures";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { teamsStore } from "$lib/stores/TeamsStore.svelte";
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
    sessionState.markAnonymous();
  });

  it("boot avec session : le record est publié, la vue est lue seule", async () => {
    authMock.set(authMock.USER_A);
    const mandate = captureIdentityMandate();

    await globalState.initializeAuth();

    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    expect(globalState.isAuthenticated).toBe(true);
    expect(sessionState.status).toBe("active");
    // Boot avec identité : la barrière a été armée avant publication.
    expect(isMandateCurrent(mandate)).toBe(false);
  });

  it("boot : l'équipe chargée après la publication est visible sans republication", async () => {
    const teamId = "teamidentitylive1";
    const eventId = "eventidentitylive1";
    const otherUserId = "otherowner00001";
    // Cache déjà possédé par cette identité : le boot ne le purge pas, et
    // l'observation Dexie s'arme après la publication de l'identité.
    localStorage.setItem(CACHE_OWNER_KEY, authMock.USER_A.id);
    await db.teams.put(
      makeTeamRow({
        id: teamId,
        members: [authMock.USER_A.id],
        owners: [authMock.USER_A.id],
      }),
    );
    const event = makeEvent({
      id: eventId,
      createdBy: otherUserId,
      teams: [teamId],
      dateStart: pbDate(new Date("2099-06-08T00:00:00.000Z")),
      dateEnd: pbDate(new Date("2099-06-09T00:00:00.000Z")),
      updated: pbDate(T1),
    });
    await db.events.put(event);
    currentFakePb().seed("events", [event]);

    authMock.set(authMock.USER_A);
    await globalState.initializeAuth();
    // Aucune republication d'identité entre la publication et la fin du boot.
    await globalState.startBootSession();

    await waitForCondition(
      () => eventsStore.getRsvpStatus(eventId) === "invited",
      "l'invitation par équipe est visible une fois le cache d'équipes chargé",
    );
    expect(eventsStore.getUpcomingEventsForUser().map((e) => e.id)).toContain(
      eventId,
    );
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

  it("barrière armée avant la publication aux stores (login A → B)", async () => {
    await loginAs(authMock.USER_A);
    const mandate = captureIdentityMandate();

    // Le premier appel à `setIdentity` est la publication aux stores : la
    // barrière doit déjà être révoquée à cet instant, pas seulement à la fin
    // du login.
    let currentAtPublication: boolean | null = null;
    const originalSetIdentity = teamsStore.setIdentity.bind(teamsStore);
    const setIdentity = vi
      .spyOn(teamsStore, "setIdentity")
      .mockImplementation((userId) => {
        if (currentAtPublication === null) {
          currentAtPublication = isMandateCurrent(mandate);
        }
        originalSetIdentity(userId);
      });

    try {
      authMock.set(authMock.USER_B);
      await globalState.refreshAuthAfterLogin();

      expect(currentAtPublication).toBe(false);
    } finally {
      setIdentity.mockRestore();
    }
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
    sessionState.markAnonymous();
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
    expect(sessionState.status).toBe("anonymous");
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
