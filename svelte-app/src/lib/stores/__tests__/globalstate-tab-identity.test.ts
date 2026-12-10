/**
 * @vitest-environment jsdom
 */

/**
 * GlobalState — transitions d'identité inter-onglets (ADR 0011 — superviseur unique).
 *
 * Un seul profil navigateur, une seule identité à la fois : le SDK PocketBase
 * réécrit son authStore sur l'événement `storage` (délivré aux seuls autres
 * onglets) et notifie `onAuthChange`. La vue d'identité en est une projection :
 *  - même identité → aucun armement, aucune purge, aucun avis ;
 *  - session effacée ailleurs → sortie locale, sans modal ;
 *  - autre identité → adoption immédiate du nouveau record, cache aligné,
 *    session rouverte, avis non bloquant — ni gel, ni modale impérative.
 *
 * Seam : vrai GlobalState + vrais stores + vrai pb-sync + transport PB factice
 * + fake-indexeddb ; `pb-auth` est mocké (source d'identité pilotable).
 * L'émission SDK qui accompagne la transition en production est simulée par
 * un `StorageEvent` + `authMock.emit` — le transport factice n'écoute pas
 * `storage`.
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
import {
  captureIdentityMandate,
  isMandateCurrent,
} from "$lib/db-sync/identity-barrier";
import { toastService } from "$lib/services/toast.service.svelte";
import { pbDate } from "./harness/stub-pb";

const AUTH_STORAGE_KEY = "pocketbase_auth";
const EV_A = "eventtab00000a1";
const EV_B = "eventtab00000b1";

function dispatchAuthStorage(newValue: string | null): void {
  window.dispatchEvent(
    new StorageEvent("storage", { key: AUTH_STORAGE_KEY, newValue }),
  );
}

function externalSession(user: { id: string; email: string }): string {
  return JSON.stringify({ token: "token-externe", record: user });
}

function seedServerEvent(id: string, ownerId: string): void {
  currentFakePb().seed("events", [
    makeEvent({
      id,
      createdBy: ownerId,
      updated: pbDate(T1),
    }),
  ]);
}

/**
 * Transition complète : le listener SDK (enregistré avant celui de
 * GlobalState) notifie `onAuthChange` pendant la même event `storage`, puis
 * le listener applicatif marque l'origine externe.
 */
async function externalChange(
  user: typeof authMock.USER_A | null,
  raw: string | null,
): Promise<void> {
  authMock.set(user);
  authMock.emit(user);
  dispatchAuthStorage(raw);
}

async function loginAs(user: typeof authMock.USER_A): Promise<void> {
  authMock.set(user);
  await globalState.refreshAuthAfterLogin();
  await globalState.hydration;
  await waitForTick(2);
}

describe("GlobalState — transition d'identité venue d'un autre onglet", () => {
  let notice: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    await Promise.all(db.tables.map((t) => t.clear()));
    notice = vi.spyOn(toastService, "info").mockImplementation(() => "notice");
    await waitForTick(1);
  });

  afterEach(async () => {
    notice.mockRestore();
    await globalState.logout().catch(() => {});
  });

  it("même identité : aucun armement, aucune purge, aucun avis", async () => {
    seedServerEvent(EV_A, authMock.USER_A.id);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);
    const mandate = captureIdentityMandate();
    const purge = vi.spyOn(eventsStore, "purgeLocal");

    await externalChange(authMock.USER_A, externalSession(authMock.USER_A));
    await waitForTick(2);

    expect(isMandateCurrent(mandate)).toBe(true);
    expect(purge).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
    expect(sessionOrchestrator.isSuspended).toBe(false);
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(await db.events.count()).toBe(1);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    purge.mockRestore();
  });

  it("autre identité : mandat armé avant publication, adoption et avis non bloquant", async () => {
    seedServerEvent(EV_A, authMock.USER_A.id);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);
    const mandate = captureIdentityMandate();
    // L'autre onglet a changé de compte et repeuplé la base partagée.
    seedServerEvent(EV_B, authMock.USER_B.id);

    await externalChange(authMock.USER_B, externalSession(authMock.USER_B));
    await waitForCondition(
      () => globalState.user?.id === authMock.USER_B.id,
      "le nouveau record est adopté",
    );
    await waitForCondition(
      async () => (await db.events.get(EV_B)) !== undefined,
      "le cache est repeuplé pour la nouvelle identité",
    );

    // Armement synchrone, AVANT que la vue ne bascule : la passe sortante est
    // périmée immédiatement.
    expect(isMandateCurrent(mandate)).toBe(false);
    expect(globalState.user?.id).toBe(authMock.USER_B.id);
    expect(await db.events.get(EV_A)).toBeUndefined();
    // Aucun gel, aucune modale impérative : un avis non bloquant suffit.
    expect(sessionOrchestrator.isSuspended).toBe(false);
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(notice).toHaveBeenCalledWith(
      expect.stringContaining("Compte changé dans un autre onglet"),
    );
  });

  it("une valeur illisible n'est pas une transition", async () => {
    seedServerEvent(EV_A, authMock.USER_A.id);
    await loginAs(authMock.USER_A);

    dispatchAuthStorage("{pas du json");
    await waitForTick(2);

    expect(sessionOrchestrator.isSuspended).toBe(false);
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(globalState.user?.id).toBe(authMock.USER_A.id);
    expect(notice).not.toHaveBeenCalled();
  });

  it("déconnexion externe : sortie locale, sans modal", async () => {
    seedServerEvent(EV_A, authMock.USER_A.id);
    await loginAs(authMock.USER_A);
    expect(await db.events.count()).toBe(1);

    await externalChange(null, null);
    await waitForCondition(
      async () => globalState.user === null && (await db.events.count()) === 0,
      "le logout local se termine et purge le cache",
    );

    expect(globalState.user).toBeNull();
    expect(globalState.sessionConflict.isOpen).toBe(false);
    expect(sessionOrchestrator.isSuspended).toBe(false);
    // Le cache privé de l'identité sortante est purgé, comme un logout local.
    expect(await db.events.count()).toBe(0);
    expect(notice).not.toHaveBeenCalled();
  });
});
