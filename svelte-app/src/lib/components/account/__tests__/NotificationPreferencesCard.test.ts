/**
 * @vitest-environment happy-dom
 */

/**
 * NotificationPreferencesCard — préférence de résumé quotidien (docs/svelte-app-testing.md).
 *
 * Seam : vrai service `pb-auth` sur le transport PocketBase factice ; seuls
 * `globalState` (rafraîchissement de session) et le service de toasts sont
 * doublés. Le composant ne lit la préférence qu'à l'initialisation : les
 * changements passent tous par la sauvegarde immédiate.
 *
 * Contrats : valeur initiale affichée, sauvegarde immédiate (préférence +
 * curseur remis à maintenant), rollback visuel en échec, contrôle désactivé
 * pendant l'écriture, refus hors ligne sans écriture.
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

function seedUser(notifyRecipeReviews: boolean): void {
  currentFakePb().seed("users", [
    {
      id: USER_ID,
      email: "camille@dev.local",
      name: "Camille",
      notifyRecipeReviews,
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

function mountCard(enabled = false): HTMLElement {
  return mountSvelte(NotificationPreferencesCard, { enabled });
}

function toggle(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    "[data-role='notify-recipe-reviews']",
  );
  if (!input) throw new Error("Toggle de notifications introuvable");
  return input;
}

function userRecord(): Record<string, unknown> {
  return currentFakePb().records("users")[0] as Record<string, unknown>;
}

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  presence.reset();
  toastStub.reset();
  refreshAuthAfterLogin.mockReset();
  refreshAuthAfterLogin.mockImplementation(async () => {});
});

afterEach(() => {
  cleanupSvelte();
  vi.restoreAllMocks();
});

describe("NotificationPreferencesCard — affichage", () => {
  it("affiche la valeur portée par le record de session", () => {
    const enabled = mountCard(true);
    expect(toggle(enabled).checked).toBe(true);
    expect((enabled.textContent ?? "").replace(/\s+/g, " ").trim()).toContain(
      "Recevoir un résumé quotidien quand quelqu'un laisse un avis sur mes recettes",
    );

    cleanupSvelte();

    const disabled = mountCard(false);
    expect(toggle(disabled).checked).toBe(false);
  });
});

describe("NotificationPreferencesCard — sauvegarde", () => {
  it("sauvegarde immédiatement la préférence et remet le curseur à maintenant", async () => {
    seedUser(false);
    signIn();
    const target = mountCard(false);
    const before = Date.now();

    toggle(target).click();
    flushSync();

    await waitForCondition(
      () =>
        userRecord()?.notifyRecipeReviews === true &&
        toggle(target).disabled === false,
      "l'écriture users est appliquée et le contrôle réactivé",
      100,
      flushSync,
    );

    const record = userRecord();
    expect(record.recipeReviewsNotifiedAt).toEqual(expect.any(String));
    const notifiedAt = Date.parse(record.recipeReviewsNotifiedAt as string);
    expect(notifiedAt).toBeGreaterThanOrEqual(before);
    expect(notifiedAt).toBeLessThanOrEqual(Date.now());

    expect(toggle(target).checked).toBe(true);
    expect(toggle(target).disabled).toBe(false);
    expect(toastStub.track).toHaveBeenCalledWith(
      expect.any(Promise),
      expect.objectContaining({
        loading: "Enregistrement de la préférence...",
        success: "Résumé quotidien activé",
      }),
    );

    await waitForCondition(
      () => refreshAuthAfterLogin.mock.calls.length > 0,
      "l'état global est rafraîchi",
      100,
      flushSync,
    );
  });

  it("un échec d'écriture revient à la valeur précédente et n'écrit rien", async () => {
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

    // Optimiste : le contrôle suit le geste avant la réponse.
    expect(toggle(target).checked).toBe(true);

    await waitForCondition(
      () =>
        toggle(target).checked === false && toggle(target).disabled === false,
      "rollback visuel après l'échec",
      100,
      flushSync,
    );

    expect(userRecord().notifyRecipeReviews).toBe(false);
    expect(toastStub.track).toHaveBeenCalledTimes(1);
    expect(refreshAuthAfterLogin).not.toHaveBeenCalled();
  });

  it("désactive le contrôle pendant l'écriture", async () => {
    seedUser(false);
    signIn();
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "users") return api;
      return {
        ...api,
        update: async (id: string, data: Record<string, unknown>) => {
          await gate;
          return api.update(id, data);
        },
      };
    });

    const target = mountCard(false);
    toggle(target).click();
    flushSync();

    expect(toggle(target).checked).toBe(true);
    expect(toggle(target).disabled).toBe(true);

    release();
    await waitForCondition(
      () => toggle(target).disabled === false,
      "le contrôle est réactivé après l'écriture",
      100,
      flushSync,
    );

    expect(userRecord().notifyRecipeReviews).toBe(true);
  });

  it("hors ligne : le geste est refusé, aucune écriture", () => {
    seedUser(false);
    signIn();
    presence.recordNetwork(false);

    const target = mountCard(false);
    toggle(target).click();
    flushSync();

    expect(toggle(target).checked).toBe(false);
    expect(userRecord().notifyRecipeReviews).toBe(false);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(toastStub.track).not.toHaveBeenCalled();
  });
});
