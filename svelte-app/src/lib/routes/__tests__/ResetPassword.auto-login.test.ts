/**
 * @vitest-environment jsdom
 */

/**
 * Page de réinitialisation — auto-login, lien mort, échec d'auto-login
 * (`docs/svelte-app-testing.md`).
 *
 * Contrat de données :
 * - un reset valide confirme le mot de passe, ouvre la session avec l'email
 *   du jeton et navigue vers la cible mémorisée ou le tableau de bord ;
 * - un lien mort lève un message explicite et propose de redemander un lien
 *   (vue « mot de passe oublié » préremplie) ;
 * - un reset réussi mais une connexion échouée affiche le message « mot de
 *   passe modifié » et ouvre la modale — jamais une erreur de reset ;
 * - le jeton est retiré de l'URL après lecture, la page ne confirme rien au
 *   montage et pose `Referrer-Policy: no-referrer`.
 *
 * Seam : page réelle + service d'auth, GlobalState et routeur mockés au
 * module. Prior art : `UserPage.password-reset.test.ts`.
 */

import { vi } from "vitest";

const authMock = vi.hoisted(() => ({
  confirmPasswordReset: vi.fn(async () => {}),
  readResetTokenEmail: vi.fn((): string | null => null),
  loginWithPassword: vi.fn(async () => ({ id: "user-1" })),
}));

const globalStateMock = vi.hoisted(() => ({
  completeLoginAfterAuth: vi.fn(async () => ({
    authenticated: true as const,
    target: "/dashboard",
    reauthenticated: false,
  })),
  openAuthModal: vi.fn(),
}));

const routerMock = vi.hoisted(() => ({
  route: {
    pathname: "/reset-password",
    search: {} as Record<string, unknown>,
  },
  searchParams: { delete: vi.fn() },
  navigate: vi.fn(async () => {}),
  navigateTo: vi.fn(async () => {}),
  preload: vi.fn(),
}));

vi.mock("$lib/services/pb-auth", () => authMock);
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { reset: vi.fn() },
}));
vi.mock("$lib/router", () => routerMock);

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import ResetPassword from "../ResetPassword.svelte";

const TOKEN = "reset.token.value";
const EMAIL = "camille@dev.local";
const NEW_PASSWORD = "nouveau-mdp";

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  authMock.confirmPasswordReset.mockReset();
  authMock.confirmPasswordReset.mockImplementation(async () => {});
  authMock.readResetTokenEmail.mockReset();
  authMock.readResetTokenEmail.mockReturnValue(EMAIL);
  authMock.loginWithPassword.mockReset();
  authMock.loginWithPassword.mockImplementation(async () => ({ id: "user-1" }));

  globalStateMock.completeLoginAfterAuth.mockReset();
  globalStateMock.completeLoginAfterAuth.mockImplementation(async () => ({
    authenticated: true as const,
    target: "/dashboard",
    reauthenticated: false,
  }));
  globalStateMock.openAuthModal.mockReset();

  routerMock.route.pathname = "/reset-password";
  routerMock.route.search = { token: TOKEN };
  routerMock.searchParams.delete.mockReset();
  routerMock.navigate.mockReset();
  routerMock.navigateTo.mockReset();
  routerMock.preload.mockReset();
});

afterEach(() => {
  cleanupSvelte();
  consoleError.mockRestore();
});

function mountPage(token: string | null = TOKEN): HTMLElement {
  routerMock.route.search = token === null ? {} : { token };
  return mountSvelte(ResetPassword);
}

function form(target: HTMLElement): HTMLFormElement {
  const el = target.querySelector<HTMLFormElement>(
    '[data-section="reset-form"]',
  );
  if (!el) throw new Error("Formulaire de réinitialisation introuvable");
  return el;
}

function fillAndSubmit(target: HTMLElement): void {
  setInputValue(
    target.querySelector<HTMLInputElement>("#new-password")!,
    NEW_PASSWORD,
  );
  setInputValue(
    target.querySelector<HTMLInputElement>("#confirm-password")!,
    NEW_PASSWORD,
  );
  form(target).requestSubmit();
  flushSync();
}

function newLinkAction(target: HTMLElement): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>(
    '[data-action="request-new-link"]',
  );
  if (!el) throw new Error("Action « Recevoir un nouveau lien » introuvable");
  return el;
}

describe("ResetPassword — auto-login et replis", () => {
  it("un reset valide ouvre la session et navigue vers la cible mémorisée", async () => {
    globalStateMock.completeLoginAfterAuth.mockResolvedValue({
      authenticated: true,
      target: "/event/abc123",
      reauthenticated: false,
    });
    const target = mountPage();

    // La page ne confirme pas au montage : elle attend le formulaire.
    expect(authMock.confirmPasswordReset).not.toHaveBeenCalled();
    // Le jeton est retiré de l'URL après lecture, avant toute soumission.
    expect(routerMock.searchParams.delete).toHaveBeenCalledWith(
      "token",
      undefined,
      { replace: true },
    );
    expect(
      document.head
        .querySelector('meta[name="referrer"]')
        ?.getAttribute("content"),
    ).toBe("no-referrer");

    fillAndSubmit(target);

    await waitForCondition(
      () => routerMock.navigateTo.mock.calls.length > 0,
      "navigation après ouverture de session",
      100,
      flushSync,
    );

    expect(authMock.confirmPasswordReset).toHaveBeenCalledWith(
      TOKEN,
      NEW_PASSWORD,
    );
    expect(authMock.loginWithPassword).toHaveBeenCalledWith(
      EMAIL,
      NEW_PASSWORD,
    );
    // Même mécanique de session que la modale ; le reset ne garde que
    // `preload` et la navigation.
    expect(globalStateMock.completeLoginAfterAuth).toHaveBeenCalledTimes(1);
    expect(routerMock.preload).toHaveBeenCalledWith("/event/abc123");
    expect(routerMock.navigateTo).toHaveBeenCalledWith("/event/abc123");
    expect(globalStateMock.openAuthModal).not.toHaveBeenCalled();
  });

  it("une session non ouverte malgré la connexion retombe sur la modale préremplie", async () => {
    globalStateMock.completeLoginAfterAuth.mockResolvedValue({
      authenticated: false,
    });
    const target = mountPage();

    fillAndSubmit(target);

    await waitForCondition(
      () => globalStateMock.openAuthModal.mock.calls.length > 0,
      "modale de reprise",
      100,
      flushSync,
    );

    expect(target.querySelector('[data-action="reconnect"]')).not.toBeNull();
    expect(globalStateMock.openAuthModal).toHaveBeenCalledWith({
      prefillEmail: EMAIL,
    });
    expect(routerMock.preload).not.toHaveBeenCalled();
    expect(routerMock.navigateTo).not.toHaveBeenCalled();
  });

  it("la garde d'origine empêche la redirection si l'utilisateur a navigué pendant l'hydratation", async () => {
    let resolveOutcome!: (value: {
      authenticated: true;
      target: string;
      reauthenticated: boolean;
    }) => void;
    globalStateMock.completeLoginAfterAuth.mockImplementationOnce(
      () =>
        new Promise<{
          authenticated: true;
          target: string;
          reauthenticated: boolean;
        }>((resolve) => {
          resolveOutcome = resolve;
        }),
    );
    const target = mountPage();

    fillAndSubmit(target);
    await waitForCondition(
      () => globalStateMock.completeLoginAfterAuth.mock.calls.length > 0,
      "fin de connexion en vol",
      100,
      flushSync,
    );

    routerMock.route.pathname = "/recipe";
    resolveOutcome({
      authenticated: true,
      target: "/dashboard",
      reauthenticated: false,
    });
    await waitForTick(2);

    expect(routerMock.navigateTo).not.toHaveBeenCalled();
  });

  it("un lien expiré affiche le message et propose de redemander un lien", async () => {
    authMock.confirmPasswordReset.mockRejectedValue({ status: 400 });
    const target = mountPage();

    fillAndSubmit(target);

    await waitForCondition(
      () => target.querySelector('[data-action="request-new-link"]') !== null,
      "repli « recevoir un nouveau lien »",
      100,
      flushSync,
    );

    expect(authMock.loginWithPassword).not.toHaveBeenCalled();
    expect(target.querySelector('[data-section="reset-form"]')).toBeNull();

    newLinkAction(target).click();
    flushSync();

    expect(globalStateMock.openAuthModal).toHaveBeenCalledWith({
      initialView: "forgot",
      prefillEmail: EMAIL,
    });
  });

  it("un reset réussi mais un auto-login échoué affiche « mot de passe modifié » et ouvre la modale", async () => {
    authMock.loginWithPassword.mockRejectedValue({ status: 400 });
    const target = mountPage();

    fillAndSubmit(target);

    await waitForCondition(
      () => globalStateMock.openAuthModal.mock.calls.length > 0,
      "modale de reprise",
      100,
      flushSync,
    );

    expect(target.querySelector('[data-action="reconnect"]')).not.toBeNull();
    expect(globalStateMock.openAuthModal).toHaveBeenCalledWith({
      prefillEmail: EMAIL,
    });
    expect(globalStateMock.completeLoginAfterAuth).not.toHaveBeenCalled();
    expect(routerMock.navigateTo).not.toHaveBeenCalled();
  });

  it("un jeton sans email décodable retombe sur la modale simple", async () => {
    authMock.readResetTokenEmail.mockReturnValue(null);
    const target = mountPage();

    fillAndSubmit(target);

    await waitForCondition(
      () => globalStateMock.openAuthModal.mock.calls.length > 0,
      "modale de reprise",
      100,
      flushSync,
    );

    expect(authMock.loginWithPassword).not.toHaveBeenCalled();
    expect(
      globalStateMock.openAuthModal.mock.calls[0]?.[0]?.prefillEmail,
    ).toBeUndefined();
    expect(target.querySelector('[data-action="reconnect"]')).not.toBeNull();
  });

  it("un jeton absent affiche le lien invalide sans confirmer et redemande la vue oubliée", async () => {
    const target = mountPage(null);

    expect(target.querySelector('[data-section="reset-form"]')).toBeNull();
    expect(authMock.confirmPasswordReset).not.toHaveBeenCalled();
    expect(routerMock.searchParams.delete).not.toHaveBeenCalled();

    newLinkAction(target).click();
    flushSync();

    expect(globalStateMock.openAuthModal).toHaveBeenCalledWith({
      initialView: "forgot",
      prefillEmail: undefined,
    });
  });
});
