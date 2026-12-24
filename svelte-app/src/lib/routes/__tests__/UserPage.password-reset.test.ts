/**
 * @vitest-environment happy-dom
 */

/**
 * Page compte — marqueur `passwordResetRequired` (docs/svelte-app-testing.md).
 *
 * Le contrat testé est l'état dérivé porté par la session : marqueur vrai →
 * action optionnelle de définition, sans formulaire d'ancien mot de passe ;
 * marqueur faux → formulaire inchangé. Le clic ne fait qu'appeler le service
 * de reset avec l'email de session — aucune écriture de mot de passe.
 *
 * Les composants enfants (notifications, suppression) sont stubbés : le
 * contrat vit dans la section mot de passe, pas dans leur rendu.
 */

import { vi } from "vitest";

const { requestPasswordReset, changePassword, updateUserName } = vi.hoisted(
  () => ({
    requestPasswordReset: vi.fn(async () => {}),
    changePassword: vi.fn(async () => {}),
    updateUserName: vi.fn(async () => {}),
  }),
);

vi.mock("$lib/services/pb-auth", () => ({
  requestPasswordReset,
  changePassword,
  updateUserName,
}));

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { userPageSession } =
    await import("./harness/user-page-session.svelte");
  return {
    globalState: {
      get user() {
        return userPageSession.user;
      },
      get userName() {
        return userPageSession.user?.name ?? "";
      },
    },
  };
});

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn(), clearConfig: vi.fn(), reset: vi.fn() },
}));

vi.mock("$lib/router", () => ({
  route: { pathname: "/dashboard/user", params: {} },
  searchParams: new URLSearchParams(),
  navigate: vi.fn(),
  p: (path: string) => path,
}));

async function stubChild() {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/StubComponent.svelte");
  return { default: Stub };
}
vi.mock(
  "$lib/components/account/NotificationPreferencesCard.svelte",
  stubChild,
);
vi.mock("$lib/components/account/AccountDeletionModal.svelte", stubChild);

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { toastStub } from "$lib/test/toast-stub";
import { userPageSession } from "./harness/user-page-session.svelte";
import UserPage from "../UserPage.svelte";

const EMAIL = "camille@dev.local";

function signIn(passwordResetRequired: boolean): void {
  userPageSession.user = {
    id: "user-1",
    name: "Camille",
    email: EMAIL,
    emailVerification: true,
    notifyRecipeReviews: false,
    notifyContactRequests: false,
    mailingOptOut: false,
    passwordResetRequired,
  };
}

function resetAction(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    '[data-action="request-password-reset"]',
  );
}

function changeForm(target: HTMLElement): HTMLFormElement | null {
  return target.querySelector<HTMLFormElement>(
    '[data-section="password-change"]',
  );
}

function passwordInputs(target: HTMLElement): NodeListOf<HTMLInputElement> {
  return target.querySelectorAll<HTMLInputElement>('input[type="password"]');
}

beforeEach(() => {
  userPageSession.user = null;
  requestPasswordReset.mockReset();
  requestPasswordReset.mockImplementation(async () => {});
  changePassword.mockReset();
  changePassword.mockImplementation(async () => {});
  updateUserName.mockReset();
  updateUserName.mockImplementation(async () => {});
  toastStub.reset();
});

afterEach(() => {
  cleanupSvelte();
});

describe("UserPage — marqueur passwordResetRequired", () => {
  it("marqueur vrai : action optionnelle de définition, aucun champ d'ancien mot de passe", () => {
    signIn(true);
    const target = mountSvelte(UserPage);

    expect(resetAction(target)).not.toBeNull();
    expect(changeForm(target)).toBeNull();
    expect(passwordInputs(target).length).toBe(0);
  });

  it("marqueur faux : le formulaire de modification reste inchangé", () => {
    signIn(false);
    const target = mountSvelte(UserPage);

    expect(resetAction(target)).toBeNull();
    expect(changeForm(target)).not.toBeNull();
    expect(passwordInputs(target).length).toBe(3);
  });

  it("une session OTP (marqueur toujours vrai) garde l'action visible", () => {
    signIn(true);
    const target = mountSvelte(UserPage);

    // Connexion par code : nouveau record de session, même marqueur.
    signIn(true);
    flushSync();

    expect(resetAction(target)).not.toBeNull();
    expect(changeForm(target)).toBeNull();
    expect(passwordInputs(target).length).toBe(0);
  });

  it("le clic demande un reset pour l'email de session et affiche un toast, sans écriture de mot de passe", async () => {
    signIn(true);
    let release: () => void = () => {};
    requestPasswordReset.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    const target = mountSvelte(UserPage);
    const button = resetAction(target);
    if (!button) throw new Error("Action de définition introuvable");

    button.click();
    flushSync();

    expect(requestPasswordReset).toHaveBeenCalledWith(EMAIL);
    expect(toastStub.track).toHaveBeenCalledTimes(1);
    expect(changePassword).not.toHaveBeenCalled();
    expect(passwordInputs(target).length).toBe(0);
    expect(button.disabled).toBe(true);

    release();
    await waitForCondition(
      () => resetAction(target)?.disabled === false,
      "l'action est réactivée après la réponse du service",
      100,
      flushSync,
    );

    expect(changePassword).not.toHaveBeenCalled();
  });

  it("un reset confirmé (session rafraîchie, marqueur faux) fait disparaître l'action", () => {
    signIn(true);
    const target = mountSvelte(UserPage);
    expect(resetAction(target)).not.toBeNull();

    signIn(false);
    flushSync();

    expect(resetAction(target)).toBeNull();
    expect(changeForm(target)).not.toBeNull();
    expect(passwordInputs(target).length).toBe(3);
  });
});
