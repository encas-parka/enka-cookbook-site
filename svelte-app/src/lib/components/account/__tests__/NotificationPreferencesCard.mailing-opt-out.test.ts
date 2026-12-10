/**
 * @vitest-environment happy-dom
 */

/**
 * Opt-out des campagnes dans « Mon compte » — le composant réel, le service
 * `pb-auth` sur le transport PocketBase factice, seuls `globalState` et les
 * toasts sont doublés (même seam que le test de la préférence d'avis).
 *
 * Contrats : valeur initiale, écriture immédiate de `users.mailingOptOut`,
 * rollback visuel en échec, refus hors ligne sans écriture.
 */

const { refreshAuthAfterLogin } = vi.hoisted(() => ({
  refreshAuthAfterLogin: vi.fn(),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { refreshAuthAfterLogin },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import { toastStub } from "$lib/test/toast-stub";
import NotificationPreferencesCard from "../NotificationPreferencesCard.svelte";

const USER_ID = "t13user00000001";

function seedUser(mailingOptOut: boolean): void {
  currentFakePb().seed("users", [
    {
      id: USER_ID,
      email: "camille@dev.local",
      name: "Camille",
      mailingOptOut,
    },
  ]);
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = {
    id: USER_ID,
    email: "camille@dev.local",
    created: pbDate(),
    updated: pbDate(),
  };
}

function mountCard(mailingOptOut = false): HTMLElement {
  return mountSvelte(NotificationPreferencesCard, { mailingOptOut });
}

function toggle(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    "[data-role='mailing-opt-out']",
  );
  if (!input) throw new Error("Toggle d'opt-out introuvable");
  return input;
}

function userRecord(): Record<string, unknown> {
  return currentFakePb().records("users")[0] as Record<string, unknown>;
}

beforeEach(() => {
  currentFakePb().reset();
  presence.reset();
  toastStub.reset();
  refreshAuthAfterLogin.mockReset();
  refreshAuthAfterLogin.mockImplementation(async () => {});
});

afterEach(() => {
  cleanupSvelte();
  vi.restoreAllMocks();
});

describe("NotificationPreferencesCard — opt-out campagnes", () => {
  it("affiche la valeur portée par le record de session", () => {
    expect(toggle(mountCard(true)).checked).toBe(true);
    cleanupSvelte();
    expect(toggle(mountCard(false)).checked).toBe(false);
  });

  it("sauvegarde immédiatement l'opt-out et rafraîchit la session", async () => {
    seedUser(false);
    signIn();
    const target = mountCard(false);

    toggle(target).click();
    flushSync();

    await waitForCondition(
      () =>
        userRecord()?.mailingOptOut === true &&
        toggle(target).disabled === false,
      "l'écriture users est appliquée et le contrôle réactivé",
      100,
      flushSync,
    );

    expect(toggle(target).checked).toBe(true);
    expect(toastStub.track).toHaveBeenCalledTimes(1);
    await waitForCondition(
      () => refreshAuthAfterLogin.mock.calls.length > 0,
      "l'état global est rafraîchi",
      100,
      flushSync,
    );
  });

  it("un échec d'écriture revient à la valeur précédente", async () => {
    seedUser(false);
    signIn();
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "users") return api;
      return {
        ...api,
        update: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    const target = mountCard(false);
    toggle(target).click();
    flushSync();

    expect(toggle(target).checked).toBe(true);
    await waitForCondition(
      () =>
        toggle(target).checked === false && toggle(target).disabled === false,
      "rollback visuel après l'échec",
      100,
      flushSync,
    );

    expect(userRecord().mailingOptOut).toBe(false);
    expect(refreshAuthAfterLogin).not.toHaveBeenCalled();
  });

  it("hors ligne : le geste est refusé, aucune écriture", () => {
    seedUser(false);
    signIn();
    presence.recordNetwork(false);

    const target = mountCard(false);
    toggle(target).click();
    flushSync();

    expect(toggle(target).checked).toBe(false);
    expect(userRecord().mailingOptOut).toBe(false);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(toastStub.track).not.toHaveBeenCalled();
  });
});
