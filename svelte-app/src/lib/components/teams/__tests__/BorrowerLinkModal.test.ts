/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerLinkModal — modale du Lien emprunteur côté responsable.
 *
 * Seam : vraie modale, vrai `teamBorrowersStore`, vrai service sur
 * `FakePocketBase` (route `borrower-settings` interceptée), `globalState`
 * simulé, toasts doublés, `presence` réelle pour la garde hors ligne.
 *
 * Contrats épinglés :
 *  - ouverture sur ligne absente : `ensure` appelé, URL complète affichée et
 *    QR SVG encodant exactement cette URL ; planche imprimable (carte QR/lien) ;
 *  - lien désactivé : ni URL, ni QR, ni impression ; le bouton propose
 *    d'activer le lien et l'activation affiche le lien ;
 *  - bascule : `update` avec l'état inverse ;
 *  - rotation : confirmation obligatoire (annuler n'écrit rien), confirmer
 *    appelle `rotate` et affiche le nouveau jeton ;
 *  - impression : le clic appelle `window.print()` ;
 *  - hors ligne : bascule et rotation refusées avant tout appel réseau
 *    (toast unique, aucune route).
 */

const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001" as string | null,
  isMobile: false,
  isTeamOwner: vi.fn(() => true),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  currentFakePb,
  type FakePocketBase,
} from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { teamBorrowersStore } from "$lib/stores/TeamBorrowersStore.svelte";
import {
  buildBorrowerLinkUrl,
  renderBorrowerQrSvg,
} from "$lib/utils/borrower-link";
import BorrowerLinkModal from "../BorrowerLinkModal.svelte";

const TEAM_ID = "t123team0000001";
const TEAM_NAME = "Cantine du port";
const USER_ID = "t12user00000001";
const TOKEN_A = "A".repeat(48);
const TOKEN_B = "B".repeat(48);

interface RouteSettings {
  token: string;
  linkEnabled: boolean;
  allowBorrowerReturn: boolean;
  rotatedAt: string;
}

function defaultSettings(
  overrides: Partial<RouteSettings> = {},
): RouteSettings {
  return {
    token: TOKEN_A,
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
    ...overrides,
  };
}

/**
 * Intercepte `pb.send` : simule la route `borrower-settings` (ensure crée la
 * ligne si absente avec `linkEnabled: true`, update bascule, rotate change le
 * jeton et pose `rotatedAt`). Ne persiste pas en collection : la modale lit le
 * cache du store, rempli par la réponse de la route.
 */
function installRoute(
  fake: FakePocketBase,
  initial: RouteSettings | null,
  options: { ensureError?: unknown; updateError?: unknown } = {},
) {
  let current: RouteSettings | null = initial ? { ...initial } : null;
  const calls: Array<Record<string, unknown>> = [];
  vi.spyOn(fake, "send").mockImplementation(async (_path, opts) => {
    const body = (opts?.body ?? {}) as Record<string, unknown>;
    calls.push(body);
    const action = String(body.action ?? "");
    if (action === "ensure" && options.ensureError) throw options.ensureError;
    if (action === "update" && options.updateError) throw options.updateError;
    if (!current) {
      current = defaultSettings();
    }
    if (action === "update") {
      if (typeof body.linkEnabled === "boolean") {
        current = { ...current, linkEnabled: body.linkEnabled };
      }
      if (typeof body.allowBorrowerReturn === "boolean") {
        current = { ...current, allowBorrowerReturn: body.allowBorrowerReturn };
      }
    } else if (action === "rotate") {
      current = {
        ...current,
        token: TOKEN_B,
        rotatedAt: "2026-12-25 09:00:00.000Z",
      };
    }
    return {
      teamId: String(body.teamId ?? ""),
      ...current,
    } as never;
  });
  return { calls };
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

function mountModal(): HTMLElement {
  return mountSvelte(BorrowerLinkModal, {
    teamId: TEAM_ID,
    teamName: TEAM_NAME,
    isOpen: true,
    onClose: vi.fn(),
  });
}

function urlText(target: HTMLElement): string {
  return (
    target
      .querySelector('[data-role="borrower-link-url"]')
      ?.textContent?.trim() ?? ""
  );
}

/** Attribut `d` du chemin du QR rendu pour `url` (comparaison de forme). */
function qrPathD(url: string): string | null {
  const match = /<path[^>]*d="([^"]+)"/.exec(renderBorrowerQrSvg(url));
  return match ? match[1] : null;
}

function buttonByText(
  root: ParentNode,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.trim() === text,
    ) ?? null
  );
}

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  presence.reset();
  toastStub.reset();
  signIn();
  teamBorrowersStore.softReset();
  globalStateMock.userId = USER_ID;
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("BorrowerLinkModal — ouverture et états", () => {
  it("ligne absente : déclenche ensure, affiche l'URL complète et le QR de cette URL", async () => {
    const fake = currentFakePb();
    const route = installRoute(fake, null);

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector('[data-role="borrower-link-url"]') !== null,
      "lien emprunteur affiché",
      800,
      flushSync,
    );

    expect(route.calls).toEqual([{ teamId: TEAM_ID, action: "ensure" }]);

    const expectedUrl = buildBorrowerLinkUrl(
      TEAM_ID,
      TOKEN_A,
      window.location.origin,
    );
    expect(urlText(target)).toBe(expectedUrl);

    const qrSvg = target.querySelector("[data-borrower-qr] svg");
    expect(qrSvg).not.toBeNull();
    expect(qrSvg?.querySelector("path")?.getAttribute("d")).toBe(
      qrPathD(expectedUrl),
    );
    const otherUrlD = qrPathD(
      buildBorrowerLinkUrl(TEAM_ID, TOKEN_B, window.location.origin),
    );
    expect(qrPathD(expectedUrl)).not.toBe(otherUrlD);

    // Planche imprimable : carte QR/lien isolée avec la même URL.
    const printCard = target.querySelector("[data-borrower-print-card]");
    expect(printCard).not.toBeNull();
    expect(
      printCard?.querySelector("[data-borrower-print-qr] svg"),
    ).not.toBeNull();
    expect(
      printCard
        ?.querySelector('[data-role="borrower-link-print-url"]')
        ?.textContent?.trim(),
    ).toBe(expectedUrl);
    expect(printCard?.textContent).toContain(TEAM_NAME);
  });

  it("lien désactivé : ni QR, ni URL, ni impression ; l'activation l'affiche", async () => {
    const fake = currentFakePb();
    const route = installRoute(fake, defaultSettings({ linkEnabled: false }));

    const target = mountModal();
    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-link-disabled"]') !== null,
      "état lien désactivé",
      800,
      flushSync,
    );

    expect(target.querySelector("[data-borrower-qr]")).toBeNull();
    expect(target.querySelector('[data-role="borrower-link-url"]')).toBeNull();
    expect(
      target.querySelector('[data-action="borrower-link-print"]'),
    ).toBeNull();
    const toggle = target.querySelector<HTMLButtonElement>(
      '[data-action="borrower-link-toggle"]',
    );
    expect(toggle?.dataset.linkEnabled).toBe("false");

    toggle!.click();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien réactivé et QR affiché",
      800,
      flushSync,
    );

    expect(route.calls).toEqual([
      { teamId: TEAM_ID, action: "ensure" },
      { teamId: TEAM_ID, action: "update", linkEnabled: true },
    ]);
    expect(urlText(target)).toBe(
      buildBorrowerLinkUrl(TEAM_ID, TOKEN_A, window.location.origin),
    );
    expect(
      target.querySelector<HTMLButtonElement>(
        '[data-action="borrower-link-toggle"]',
      )?.dataset.linkEnabled,
    ).toBe("true");
  });

  it("bascule : update avec l'état inverse puis état désactivé", async () => {
    const fake = currentFakePb();
    const route = installRoute(fake, defaultSettings());

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien affiché",
      800,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-toggle"]')!
      .click();
    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-link-disabled"]') !== null,
      "lien désactivé",
      800,
      flushSync,
    );

    expect(route.calls).toEqual([
      { teamId: TEAM_ID, action: "ensure" },
      { teamId: TEAM_ID, action: "update", linkEnabled: false },
    ]);
    expect(target.querySelector("[data-borrower-qr]")).toBeNull();
  });
});

describe("BorrowerLinkModal — rotation et impression", () => {
  it("rotation : annuler n'écrit rien, confirmer appelle rotate et change le jeton", async () => {
    const fake = currentFakePb();
    const route = installRoute(fake, defaultSettings());

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien affiché",
      800,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-rotate"]')!
      .click();
    flushSync();
    const rotationDialog = Array.from(
      target.querySelectorAll('[role="dialog"]'),
    ).find((dialog) =>
      dialog.textContent?.includes("Régénérer le jeton du lien ?"),
    );
    expect(rotationDialog).toBeTruthy();

    buttonByText(target, "Annuler")!.click();
    flushSync();
    expect(route.calls).toEqual([{ teamId: TEAM_ID, action: "ensure" }]);
    expect(urlText(target)).toContain(TOKEN_A);

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-rotate"]')!
      .click();
    flushSync();
    buttonByText(target, "Régénérer")!.click();

    await waitForCondition(
      () => urlText(target).includes(TOKEN_B),
      "nouveau jeton affiché",
      800,
      flushSync,
    );

    expect(route.calls).toEqual([
      { teamId: TEAM_ID, action: "ensure" },
      { teamId: TEAM_ID, action: "rotate" },
    ]);
    const expectedUrl = buildBorrowerLinkUrl(
      TEAM_ID,
      TOKEN_B,
      window.location.origin,
    );
    expect(urlText(target)).toBe(expectedUrl);
    expect(
      target.querySelector("[data-borrower-qr] svg path")?.getAttribute("d"),
    ).toBe(qrPathD(expectedUrl));
  });

  it("impression : le clic appelle window.print()", async () => {
    const fake = currentFakePb();
    installRoute(fake, defaultSettings());
    const printSpy = vi.fn();
    vi.stubGlobal("print", printSpy);

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien affiché",
      800,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-print"]')!
      .click();
    flushSync();

    expect(printSpy).toHaveBeenCalledOnce();
  });
});

describe("BorrowerLinkModal — garde d'écriture hors ligne", () => {
  it("bascule et rotation refusées hors ligne avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const route = installRoute(fake, defaultSettings());

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien affiché",
      800,
      flushSync,
    );
    const callsBefore = route.calls.length;

    presence.recordNetwork(false);
    flushSync();

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-toggle"]')!
      .click();
    flushSync();
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(route.calls).toHaveLength(callsBefore);

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-rotate"]')!
      .click();
    flushSync();
    buttonByText(target, "Régénérer")!.click();
    flushSync();

    expect(toastStub.warning).toHaveBeenCalledTimes(2);
    expect(route.calls).toHaveLength(callsBefore);
    expect(urlText(target)).toContain(TOKEN_A);
  });
});

describe("BorrowerLinkModal — échecs d'action et frontière d'ouverture", () => {
  it("refus serveur d'une bascule : toast et erreur inline avec le message métier", async () => {
    const fake = currentFakePb();
    installRoute(fake, defaultSettings(), {
      updateError: Object.assign(new Error("Bad Request"), {
        status: 400,
        response: {
          code: 400,
          message: "Lien verrouillé par la politique de l'équipe.",
          data: {},
        },
      }),
    });

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector("[data-borrower-qr]") !== null,
      "lien affiché",
      800,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-toggle"]')!
      .click();

    await waitForCondition(
      () => target.querySelector('[data-role="borrower-link-error"]') !== null,
      "erreur de bascule affichée",
      800,
      flushSync,
    );
    const error = target.querySelector('[data-role="borrower-link-error"]');
    expect(error?.textContent).toContain(
      "Lien verrouillé par la politique de l'équipe.",
    );
    expect(error?.textContent).not.toContain("Bad Request");
    expect(toastStub.error).toHaveBeenCalledWith(
      "Lien verrouillé par la politique de l'équipe.",
    );
  });

  it("échec d'ensure à l'ouverture : erreur inline normalisée, sans toast", async () => {
    const fake = currentFakePb();
    installRoute(fake, null, {
      ensureError: Object.assign(new Error("Forbidden"), {
        status: 403,
        response: {
          code: 403,
          message: "Réservé aux responsables de l'équipe.",
          data: {},
        },
      }),
    });

    const target = mountModal();
    await waitForCondition(
      () => target.querySelector('[data-role="borrower-link-error"]') !== null,
      "erreur d'ouverture affichée",
      800,
      flushSync,
    );
    const error = target.querySelector('[data-role="borrower-link-error"]');
    expect(error?.textContent).toContain(
      "Réservé aux responsables de l'équipe.",
    );
    expect(toastStub.error).not.toHaveBeenCalled();
  });
});
