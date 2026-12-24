/**
 * @vitest-environment happy-dom
 */

/**
 * Opt-in des demandes de contact dans « Mon compte » — le composant réel, le
 * service `pb-auth` sur le transport PocketBase factice, seul le service de
 * toasts est doublé (même seam que les deux autres préférences).
 *
 * Contrats : valeur initiale, écriture immédiate de
 * `users.notifyContactRequests` (pose puis retire), rollback visuel en échec,
 * refus hors ligne sans écriture.
 */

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

function seedUser(notifyContactRequests: boolean): void {
  currentFakePb().seed("users", [
    {
      id: USER_ID,
      email: "camille@dev.local",
      name: "Camille",
      notifyContactRequests,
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

function mountCard(contactRequestsEnabled = false): HTMLElement {
  return mountSvelte(NotificationPreferencesCard, { contactRequestsEnabled });
}

function toggle(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    "[data-role='notify-contact-requests']",
  );
  if (!input) throw new Error("Toggle de demandes de contact introuvable");
  return input;
}

function userRecord(): Record<string, unknown> {
  return currentFakePb().records("users")[0] as Record<string, unknown>;
}

beforeEach(() => {
  currentFakePb().reset();
  presence.reset();
  toastStub.reset();
});

afterEach(() => {
  cleanupSvelte();
  vi.restoreAllMocks();
});

describe("NotificationPreferencesCard — demandes de contact", () => {
  it("affiche la valeur portée par le record de session", () => {
    expect(toggle(mountCard(true)).checked).toBe(true);
    cleanupSvelte();
    expect(toggle(mountCard(false)).checked).toBe(false);
  });

  it("pose puis retire la préférence, chaque geste persiste immédiatement", async () => {
    seedUser(false);
    signIn();
    const target = mountCard(false);

    toggle(target).click();
    flushSync();

    await waitForCondition(
      () =>
        userRecord()?.notifyContactRequests === true &&
        toggle(target).disabled === false &&
        toggle(target).checked === true,
      "l'écriture users est appliquée et le contrôle réactivé",
      100,
      flushSync,
    );

    toggle(target).click();
    flushSync();

    await waitForCondition(
      () =>
        userRecord()?.notifyContactRequests === false &&
        toggle(target).disabled === false &&
        toggle(target).checked === false,
      "le retrait est persisté",
      100,
      flushSync,
    );

    expect(toastStub.track).toHaveBeenCalledTimes(2);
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

    expect(userRecord().notifyContactRequests).toBe(false);
  });

  it("hors ligne : le geste est refusé, aucune écriture", () => {
    seedUser(false);
    signIn();
    presence.recordNetwork(false);

    const target = mountCard(false);
    toggle(target).click();
    flushSync();

    expect(toggle(target).checked).toBe(false);
    expect(userRecord().notifyContactRequests).toBe(false);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(toastStub.track).not.toHaveBeenCalled();
  });
});
