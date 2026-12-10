/**
 * @vitest-environment happy-dom
 */

/**
 * AuthModal — vues, récupération cutover, connexion par code.
 *
 * Contrat de données (docs/svelte-app-testing.md) :
 * - la vue courante est un état unique (`data-auth-view`), et les parcours
 *   existants (login, inscription, mot de passe oublié) gardent leur issue ;
 * - un 400 de login ouvre un bloc de récupération sans aucun envoi ;
 * - un doublon d'inscription ouvre un bloc à trois actions sans envoi ;
 * - un envoi de lien de reset (formulaire ou action de récupération) partagent
 *   le même chemin et ne changent jamais la vue : seul un geste de l'utilisateur
 *   en change ;
 * - la demande de code bascule sur la saisie, un code valide appelle
 *   `onAuth_success`, un code invalide reste sur la saisie ;
 * - `cutover` affiche le bandeau, sa fermeture ne fait ni logout ni purge ;
 * - l'email est prérempli et reste modifiable ;
 * - les états transitoires (blocs, OTP, cooldowns) repartent de zéro à
 *   l'ouverture et au changement de vue.
 *
 * Seam : vrai composant monté ouvert via le helper modale. Le service d'auth
 * est mocké au module ; GlobalState est mocké pour ModalContainer/Header.
 * Aucune assertion de libellé d'action : rôles, `aria-label`, `data-*`.
 * Les formulaires sont visés par `data-section`, jamais par leur `#id`.
 */

const auth = vi.hoisted(() => ({
  loginWithPassword: vi.fn(),
  register: vi.fn(),
  requestPasswordReset: vi.fn(),
  requestOTP: vi.fn(),
  authWithOTP: vi.fn(),
}));

vi.mock("$lib/services/pb-auth", () => auth);

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import AuthModal from "../AuthModal.svelte";
import {
  expectModalClosed,
  openModal,
} from "$lib/test/__tests__/modal-harness";
import {
  cleanupSvelte,
  mountSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";

const EMAIL = "user@example.org";
const PASSWORD = "motdepasse";
const CODE = "12345678";

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of Object.values(auth)) fn.mockReset();
  auth.loginWithPassword.mockResolvedValue({ id: "user-1" });
  auth.register.mockResolvedValue({ id: "user-1" });
  auth.requestPasswordReset.mockResolvedValue(undefined);
  auth.requestOTP.mockResolvedValue("otp-1");
  auth.authWithOTP.mockResolvedValue({ id: "user-1" });
});

afterEach(() => {
  cleanupSvelte();
  consoleError.mockRestore();
});

function mount(overrides: Record<string, unknown> = {}) {
  const onAuth_success = vi.fn();
  const onContinueWithoutAccount = vi.fn();
  const { target, dialog } = openModal(AuthModal, {
    onAuth_success,
    onContinueWithoutAccount,
    ...overrides,
  });
  return { target, dialog, onAuth_success, onContinueWithoutAccount };
}

function view(target: HTMLElement): string | null {
  return (
    target.querySelector("[data-auth-view]")?.getAttribute("data-auth-view") ??
    null
  );
}

function action(root: ParentNode, name: string): HTMLButtonElement {
  const el = root.querySelector<HTMLButtonElement>(
    `[data-auth-action="${name}"]`,
  );
  if (!el) throw new Error(`Action introuvable : ${name}`);
  return el;
}

function block(root: ParentNode, name: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-auth-block="${name}"]`);
}

/** Formulaire d'une vue, repéré par son marqueur stable `data-section`. */
function form(root: ParentNode, section: string): HTMLFormElement {
  const el = root.querySelector<HTMLFormElement>(
    `form[data-section="${section}"]`,
  );
  if (!el) throw new Error(`Formulaire introuvable : ${section}`);
  return el;
}

function submit(formElement: HTMLFormElement) {
  formElement.dispatchEvent(
    new Event("submit", { bubbles: true, cancelable: true }),
  );
  flushSync();
}

async function waitForSelector(target: HTMLElement, selector: string) {
  await waitForCondition(
    () => target.querySelector(selector) !== null,
    `présence de ${selector}`,
    50,
    flushSync,
  );
}

/** Envoi d'un lien de reset abouti : le feedback succès est rendu. */
async function waitForResetLinkSent(target: HTMLElement) {
  await waitForSelector(target, '[data-auth-feedback="success"]');
  expect(auth.requestPasswordReset).toHaveBeenCalledTimes(1);
}

function fillLogin(target: HTMLElement) {
  setInputValue(
    target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!,
    EMAIL,
  );
  setInputValue(
    target.querySelector<HTMLInputElement>('input[aria-label="Mot de passe"]')!,
    PASSWORD,
  );
}

function fillRegister(target: HTMLElement) {
  setInputValue(
    target.querySelector<HTMLInputElement>('input[aria-label="Votre nom"]')!,
    "Ghald",
  );
  setInputValue(
    target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!,
    EMAIL,
  );
  setInputValue(
    target.querySelector<HTMLInputElement>('input[aria-label="Mot de passe"]')!,
    PASSWORD,
  );
  setInputValue(
    target.querySelector<HTMLInputElement>(
      'input[aria-label="Confirmer le mot de passe"]',
    )!,
    PASSWORD,
  );
}

function duplicateEmailError() {
  return {
    status: 400,
    response: { data: { email: { code: "validation_not_unique" } } },
  };
}

// =============================================================================
// ÉTAT DE VUE — prefactor sans changement de parcours
// =============================================================================

describe("AuthModal — état de vue", () => {
  it("ouvre sur la connexion par défaut", () => {
    const { target } = mount();
    expect(view(target)).toBe("login");
  });

  it("respecte showLogin=false (inscription)", () => {
    const { target } = mount({ showLogin: false });
    expect(view(target)).toBe("register");
  });

  it("initialView ouvre directement le mot de passe oublié", () => {
    const { target } = mount({ initialView: "forgot" });
    expect(view(target)).toBe("forgot");
  });

  it("bascule connexion ↔ inscription et oubli sans perdre le parcours", () => {
    const { target } = mount();

    action(target, "show-register").click();
    flushSync();
    expect(view(target)).toBe("register");

    action(target, "show-login").click();
    flushSync();
    expect(view(target)).toBe("login");

    action(target, "forgot-password").click();
    flushSync();
    expect(view(target)).toBe("forgot");

    action(target, "back-to-login").click();
    flushSync();
    expect(view(target)).toBe("login");
  });

  it("préremplit l'email depuis defaultEmail et laisse le corriger", () => {
    const { target } = mount({ defaultEmail: EMAIL });

    const emailInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Email"]',
    )!;
    expect(emailInput.value).toBe(EMAIL);

    setInputValue(emailInput, "autre@exemple.fr");
    expect(emailInput.value).toBe("autre@exemple.fr");
  });
});

// =============================================================================
// RÉCUPÉRATION APRÈS ÉCHEC OU DOUBLON — aucun envoi automatique
// =============================================================================

describe("AuthModal — récupération après un 400 de login", () => {
  it("affiche le bloc sans envoyer d'email avant clic", async () => {
    auth.loginWithPassword.mockRejectedValueOnce({ status: 400 });
    const { target } = mount();

    fillLogin(target);
    submit(form(target, "login-form"));
    await waitForSelector(target, '[data-auth-block="login-recovery"]');

    expect(view(target)).toBe("login");
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(auth.requestOTP).not.toHaveBeenCalled();
  });

  it("le lien explicite du bloc réutilise l'email saisi", async () => {
    auth.loginWithPassword.mockRejectedValueOnce({ status: 400 });
    const { target } = mount();

    fillLogin(target);
    submit(form(target, "login-form"));
    await waitForSelector(target, '[data-auth-block="login-recovery"]');

    action(block(target, "login-recovery")!, "receive-link").click();
    await waitForResetLinkSent(target);

    expect(auth.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
  });

  it("le code explicite du bloc ouvre la demande de code préremplie", async () => {
    auth.loginWithPassword.mockRejectedValueOnce({ status: 400 });
    const { target } = mount();

    fillLogin(target);
    submit(form(target, "login-form"));
    await waitForSelector(target, '[data-auth-block="login-recovery"]');

    action(block(target, "login-recovery")!, "receive-code").click();
    flushSync();

    expect(view(target)).toBe("otp-request");
    expect(
      target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!
        .value,
    ).toBe(EMAIL);
  });
});

describe("AuthModal — doublon d'inscription", () => {
  async function mountWithDuplicate() {
    auth.register.mockRejectedValueOnce(duplicateEmailError());
    const mounted = mount({ showLogin: false });
    fillRegister(mounted.target);
    submit(form(mounted.target, "register-form"));
    await waitForSelector(
      mounted.target,
      '[data-auth-block="duplicate-email"]',
    );
    return mounted;
  }

  it("affiche les trois issues sans aucun envoi ni message d'envoi", async () => {
    const { target } = await mountWithDuplicate();

    expect(view(target)).toBe("register");
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(auth.requestOTP).not.toHaveBeenCalled();
    expect(target.querySelector('[data-auth-feedback="success"]')).toBeNull();

    const scope = block(target, "duplicate-email")!;
    expect(action(scope, "sign-in")).toBeTruthy();
    expect(action(scope, "receive-link")).toBeTruthy();
    expect(action(scope, "receive-code")).toBeTruthy();
  });

  it("« Se connecter » bascule en connexion avec l'email du doublon", async () => {
    const { target } = await mountWithDuplicate();

    action(block(target, "duplicate-email")!, "sign-in").click();
    flushSync();

    expect(view(target)).toBe("login");
    expect(
      target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!
        .value,
    ).toBe(EMAIL);
    expect(block(target, "login-recovery")).toBeNull();
  });

  it("« Recevoir un code » ouvre la demande de code préremplie", async () => {
    const { target } = await mountWithDuplicate();

    action(block(target, "duplicate-email")!, "receive-code").click();
    flushSync();

    expect(view(target)).toBe("otp-request");
    expect(
      target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!
        .value,
    ).toBe(EMAIL);
  });

  it("« Réinitialiser » part seulement au clic", async () => {
    const { target } = await mountWithDuplicate();
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();

    action(block(target, "duplicate-email")!, "receive-link").click();
    await waitForResetLinkSent(target);

    expect(auth.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
  });
});

// =============================================================================
// ENVOI DU LIEN DE RESET — un seul chemin, aucune bascule automatique
// =============================================================================

describe("AuthModal — envoi du lien de reset", () => {
  it("un envoi réussi ne change pas de vue et n'en change pas tout seul", async () => {
    const { target } = mount({ initialView: "forgot" });

    setInputValue(
      target.querySelector<HTMLInputElement>('input[aria-label="Email"]')!,
      EMAIL,
    );
    submit(form(target, "forgot-form"));
    await waitForResetLinkSent(target);

    expect(view(target)).toBe("forgot");

    // Cooldown partagé : un second envoi ne repart pas.
    submit(form(target, "forgot-form"));
    expect(auth.requestPasswordReset).toHaveBeenCalledTimes(1);

    // Au-delà de l'ancien retour automatique (2 s), la vue n'a pas bougé.
    vi.useFakeTimers();
    try {
      await vi.advanceTimersByTimeAsync(2_100);
      flushSync();
      expect(view(target)).toBe("forgot");
    } finally {
      vi.useRealTimers();
    }
  });
});

// =============================================================================
// CONNEXION PAR CODE
// =============================================================================

describe("AuthModal — connexion par code", () => {
  const OTP_ENTRY_FORM = 'form[data-section="otp-entry-form"]';

  async function openOtpEntry(target: HTMLElement) {
    action(target, "receive-code").click();
    flushSync();
    expect(view(target)).toBe("otp-request");

    submit(form(target, "otp-request-form"));
    await waitForSelector(target, OTP_ENTRY_FORM);
    expect(view(target)).toBe("otp-entry");
  }

  it("demande le code puis ouvre une session avec l'otpId", async () => {
    const { target, onAuth_success } = mount({
      cutover: true,
      defaultEmail: EMAIL,
    });

    await openOtpEntry(target);
    expect(auth.requestOTP).toHaveBeenCalledWith(EMAIL);

    setInputValue(
      target.querySelector<HTMLInputElement>(
        'input[aria-label="Code de connexion"]',
      )!,
      CODE,
    );
    submit(form(target, "otp-entry-form"));
    await waitForCondition(
      () => onAuth_success.mock.calls.length === 1,
      "ouverture de session après saisie du code",
      100,
      flushSync,
    );

    expect(auth.authWithOTP).toHaveBeenCalledWith("otp-1", CODE);
  });

  it("un code invalide ou expiré reste sur la saisie avec un message dédié", async () => {
    auth.authWithOTP.mockRejectedValueOnce({ status: 400 });
    const { target, onAuth_success } = mount({
      cutover: true,
      defaultEmail: EMAIL,
    });

    await openOtpEntry(target);
    setInputValue(
      target.querySelector<HTMLInputElement>(
        'input[aria-label="Code de connexion"]',
      )!,
      CODE,
    );
    submit(form(target, "otp-entry-form"));
    await waitForSelector(target, '[data-auth-feedback="error"]');

    expect(view(target)).toBe("otp-entry");
    expect(onAuth_success).not.toHaveBeenCalled();
  });

  it("un 429 de demande affiche « Trop de tentatives »", async () => {
    auth.requestOTP.mockRejectedValueOnce({ status: 429 });
    const { target } = mount({ cutover: true, defaultEmail: EMAIL });

    action(target, "receive-code").click();
    flushSync();
    submit(form(target, "otp-request-form"));
    await waitForSelector(target, '[data-auth-feedback="error"]');

    expect(view(target)).toBe("otp-request");
  });

  it("le renvoi de code est désactivé pendant le décompte", async () => {
    const { target } = mount({ cutover: true, defaultEmail: EMAIL });

    await openOtpEntry(target);

    expect(action(target, "resend-code").disabled).toBe(true);
  });
});

// =============================================================================
// BANDEAU CUTOVER
// =============================================================================

describe("AuthModal — bandeau cutover", () => {
  it("s'affiche avec la prop et disparaît quand elle est fausse", () => {
    const withCutover = mount({ cutover: true, defaultEmail: EMAIL });
    expect(
      withCutover.target.querySelector("[data-auth-cutover]"),
    ).not.toBeNull();
    cleanupSvelte();

    const withoutCutover = mount({ cutover: false });
    expect(
      withoutCutover.target.querySelector("[data-auth-cutover]"),
    ).toBeNull();
  });

  it("ne s'affiche pas en mode expired (session refusée)", () => {
    const { target } = mount({
      cutover: true,
      expired: true,
      dismissible: false,
    });

    expect(target.querySelector("[data-auth-cutover]")).toBeNull();
    expect(action(target, "continue-without-account")).toBeTruthy();
  });

  it("« Plus tard » ferme la modale sans logout ni purge", async () => {
    const { target, onContinueWithoutAccount } = mount({
      cutover: true,
      defaultEmail: EMAIL,
    });

    action(target, "dismiss-cutover").click();
    await expectModalClosed(target);

    expect(onContinueWithoutAccount).not.toHaveBeenCalled();
  });

  it("le lien du bandeau est désactivé pendant son décompte", async () => {
    const { target } = mount({ cutover: true, defaultEmail: EMAIL });

    action(target, "receive-link").click();
    await waitForCondition(
      () => action(target, "receive-link").disabled,
      "lien du bandeau désactivé pendant son décompte",
      100,
      flushSync,
    );

    expect(auth.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
  });

  it("« Se connecter avec un mot de passe » ramène à la connexion", () => {
    const { target } = mount({
      cutover: true,
      defaultEmail: EMAIL,
      showLogin: false,
    });
    expect(view(target)).toBe("register");

    action(target, "sign-in").click();
    flushSync();

    expect(view(target)).toBe("login");
  });
});

// =============================================================================
// RÉINITIALISATION À L'OUVERTURE
// =============================================================================

describe("AuthModal — réinitialisation à l'ouverture", () => {
  it("refermer puis rouvrir repart de la vue initiale, sans bloc ni OTP", async () => {
    const props = bindableProps({
      isOpen: true,
      cutover: true,
      defaultEmail: EMAIL,
      onAuth_success: vi.fn(),
      onContinueWithoutAccount: vi.fn(),
    });
    const target = mountSvelte(AuthModal, props);

    // 400 de login : le bloc de récupération apparaît.
    auth.loginWithPassword.mockRejectedValueOnce({ status: 400 });
    fillLogin(target);
    submit(form(target, "login-form"));
    await waitForSelector(target, '[data-auth-block="login-recovery"]');

    // Demande de code : la vue de saisie s'affiche.
    action(target, "receive-code").click();
    flushSync();
    submit(form(target, "otp-request-form"));
    await waitForSelector(target, 'form[data-section="otp-entry-form"]');

    props.isOpen = false;
    flushSync();
    props.isOpen = true;
    flushSync();

    expect(view(target)).toBe("login");
    expect(block(target, "login-recovery")).toBeNull();
    expect(
      target.querySelector('form[data-section="otp-entry-form"]'),
    ).toBeNull();
  });

  it("le cooldown du lien survit à la fermeture/réouverture", async () => {
    const props = bindableProps({
      isOpen: true,
      cutover: true,
      defaultEmail: EMAIL,
      onAuth_success: vi.fn(),
      onContinueWithoutAccount: vi.fn(),
    });
    const target = mountSvelte(AuthModal, props);

    action(target, "receive-link").click();
    await waitForCondition(
      () => action(target, "receive-link").disabled,
      "lien du bandeau désactivé pendant son décompte",
      100,
      flushSync,
    );

    props.isOpen = false;
    flushSync();
    props.isOpen = true;
    flushSync();

    expect(action(target, "receive-link").disabled).toBe(true);
  });

  it("les blocs de récupération sont réinitialisés au changement de vue", async () => {
    auth.loginWithPassword.mockRejectedValueOnce({ status: 400 });
    const { target } = mount();

    fillLogin(target);
    submit(form(target, "login-form"));
    await waitForSelector(target, '[data-auth-block="login-recovery"]');

    action(target, "show-register").click();
    flushSync();

    expect(view(target)).toBe("register");
    expect(block(target, "login-recovery")).toBeNull();
  });
});
