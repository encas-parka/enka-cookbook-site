/**
 * @vitest-environment jsdom
 */

/**
 * GlobalState — transitions d'identité inter-onglets (ADR 0007 §8).
 *
 * Un seul profil navigateur, une seule identité à la fois : le SDK PocketBase
 * réécrit son authStore sur l'événement `storage` (délivré aux seuls autres
 * onglets). Cet onglet-ci doit alors :
 *  - même identité → ne rien faire ;
 *  - session effacée ailleurs → se déconnecter localement, sans modal ;
 *  - autre identité → suspendre l'orchestrateur (aucun fetch avec le token
 *    externe, aucune donnée externe dans le cache) et ouvrir le modal
 *    impératif à deux issues, sans purger.
 *
 * Seam : vrai GlobalState + vrais stores + vrai pb-sync + transport PB factice
 * + fake-indexeddb ; `pb-auth` est mocké (source d'identité pilotable).
 * L'émission SDK qui accompagne la transition en production est simulée par
 * un `StorageEvent` — le transport factice n'écoute pas `storage`.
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
      id: "usertab000000a",
      name: "alice",
      email: "alice@dev.local",
      emailVerification: true,
    },
    USER_B: {
      id: "usertab000000b",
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
}));

vi.mock("$lib/db-sync/pb-realtime", () => ({
  initRealtimeSignals: vi.fn(async () => {}),
  teardownRealtimeSignals: vi.fn(async () => {}),
  onRealtimeReconnect: vi.fn(() => () => {}),
}));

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
import { makeEvent, T1 } from "./harness/fixtures";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";
import { pbDate } from "./harness/stub-pb";

const AUTH_STORAGE_KEY = "pocketbase_auth";
const EV_A = "eventtab00000a1";

function dispatchAuthStorage(newValue: string | null): void {
  window.dispatchEvent(
    new StorageEvent("storage", { key: AUTH_STORAGE_KEY, newValue }),
  );
}

function externalSession(user: { id: string; email: string }): string {
  return JSON.stringify({ token: "token-externe", record: user });
}

async function loginAs(user: typeof authMock.USER_A): Promise<void> {
  authMock.set(user);
  await globalState.refreshAuthAfterLogin();
  await globalState.hydration;
  await waitForTick(2);
}

describe("GlobalState — transition d'identité venue d'un autre onglet", () => {
  let transportUnsubscribe: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    transportUnsubscribe = vi.fn(async () => {});
    Object.assign(currentFakePb().realtime, {
      unsubscribe: transportUnsubscribe,
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    await waitForTick(1);
  });

  afterEach(async () => {
    await globalState.logout().catch(() => {});
  });

  it("même identité : aucun effet — pas de suspension, pas de modal", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV_A,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);

    dispatchAuthStorage(externalSession(authMock.USER_A));
    await waitForTick(2);

    expect(sessionOrchestrator.isSuspended).toBe(false);
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(await db.events.count()).toBe(1);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
  });

  it("autre identité : session suspendue, cache conservé, modal ouvert", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV_A,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);

    dispatchAuthStorage(externalSession(authMock.USER_B));
    await waitForTick(2);

    expect(sessionOrchestrator.isSuspended).toBe(true);
    expect(globalState.sessionConflict.isOpen).toBe(true);
    expect(globalState.sessionConflict.externalEmail).toBe(
      authMock.USER_B.email,
    );
    // Pas de purge : l'utilisateur garde les données de sa session affichée.
    expect(await db.events.count()).toBe(1);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    // La connexion SSE est fermée (sinon la livraison continuerait).
    expect(transportUnsubscribe).toHaveBeenCalledTimes(1);
  });

  it("pendant la suspension, aucun fetch ne part avec l'identité externe", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV_A,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);

    dispatchAuthStorage(externalSession(authMock.USER_B));
    await waitForTick(2);

    const revalidate = vi.spyOn(eventsStore, "syncRevalidate");
    const initial = vi.spyOn(eventsStore, "syncInitial");
    await sessionOrchestrator.performResync(false, "online");
    const outcome = await sessionOrchestrator.startSession(
      { userId: authMock.USER_B.id },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
    expect(initial).not.toHaveBeenCalled();
    expect(await db.events.count()).toBe(1);
  });

  it("l'émission SDK qui accompagne la transition ne purge pas le cache", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV_A,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);

    dispatchAuthStorage(externalSession(authMock.USER_B));
    // Le SDK réécrit son authStore dans cet onglet sur le même événement.
    authMock.set(authMock.USER_B);
    authMock.emit(authMock.USER_B);
    await waitForTick(3);

    expect(await db.events.count()).toBe(1);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
  });

  it("déconnexion externe : logout local, sans modal", async () => {
    currentFakePb().seed("events", [
      makeEvent({
        id: EV_A,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);

    dispatchAuthStorage(null);
    await waitForCondition(
      () => globalState.user === null,
      "le logout local se termine",
    );
    await waitForTick(2);

    expect(globalState.user).toBeNull();
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(sessionOrchestrator.isSuspended).toBe(false);
    // Le cache privé de l'identité sortante est purgé, comme un logout local.
    expect(await db.events.count()).toBe(0);
  });

  it("une valeur illisible n'est pas une transition", async () => {
    await loginAs(authMock.USER_A);

    dispatchAuthStorage("{pas du json");
    await waitForTick(2);

    expect(sessionOrchestrator.isSuspended).toBe(false);
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
  });
});
