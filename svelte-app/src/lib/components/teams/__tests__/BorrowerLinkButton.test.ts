/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerLinkButton — bouton d'ouverture + état local de la modale du Lien
 * emprunteur.
 *
 * Contrats épinglés :
 *  - le bouton porte le marqueur stable d'ouverture et n'ouvre rien avant le
 *    clic ;
 *  - clic → la modale du lien s'ouvre (`role="dialog"`, URL affichée après
 *    `ensure`) ; la fermeture la referme.
 *
 * Seam : vrai bouton, vraie `BorrowerLinkModal`, vrai `teamBorrowersStore`,
 * route `borrower-settings` interceptée sur `FakePocketBase`, `globalState`
 * simulé, toasts doublés.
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
import { toastStub } from "$lib/test/toast-stub";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { teamBorrowersStore } from "$lib/stores/TeamBorrowersStore.svelte";
import BorrowerLinkButton from "../BorrowerLinkButton.svelte";

const TEAM_ID = "t123team0000001";
const TEAM_NAME = "Cantine du port";
const USER_ID = "t12user00000001";
const TOKEN = "A".repeat(48);

function installRoute(fake: FakePocketBase): Array<Record<string, unknown>> {
  const calls: Array<Record<string, unknown>> = [];
  vi.spyOn(fake, "send").mockImplementation(async (_path, options) => {
    const body = (options?.body ?? {}) as Record<string, unknown>;
    calls.push(body);
    return {
      teamId: TEAM_ID,
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: false,
      rotatedAt: "",
    } as never;
  });
  return calls;
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  presence.reset();
  toastStub.reset();
  signIn();
  teamBorrowersStore.softReset();
  globalStateMock.userId = USER_ID;
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  consoleError.mockRestore();
});

describe("BorrowerLinkButton — ouverture et fermeture de la modale", () => {
  it("le clic ouvre la modale du lien, la fermeture la referme", async () => {
    const fake = currentFakePb();
    const calls = installRoute(fake);

    const target = mountSvelte(BorrowerLinkButton, {
      teamId: TEAM_ID,
      teamName: TEAM_NAME,
    });

    expect(target.querySelector('[role="dialog"]')).toBeNull();
    const open = target.querySelector<HTMLButtonElement>(
      '[data-action="open-borrower-link"]',
    );
    expect(open).not.toBeNull();

    open!.click();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector('[role="dialog"]') !== null &&
        target.querySelector('[data-role="borrower-link-url"]') !== null,
      "modale du lien ouverte avec son URL",
      800,
      flushSync,
    );
    expect(calls).toEqual([{ teamId: TEAM_ID, action: "ensure" }]);

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-close"]')!
      .click();
    flushSync();

    expect(target.querySelector('[role="dialog"]')).toBeNull();
    expect(target.querySelector('[data-role="borrower-link-url"]')).toBeNull();
  });
});
