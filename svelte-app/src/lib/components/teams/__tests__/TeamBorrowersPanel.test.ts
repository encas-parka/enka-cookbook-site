/**
 * @vitest-environment happy-dom
 */

/**
 * TeamBorrowersPanel — onglet « Emprunteurs » du responsable.
 *
 * Seam : vrai panneau, vrai `teamBorrowersStore`, vrai service owner sur
 * `FakePocketBase` (routes `borrower-settings` / `borrower-invite` /
 * `borrower-revoke` interceptées, collection `team_borrowers` réelle),
 * `globalState` simulé, toasts doublés, `presence` réelle pour la garde
 * hors ligne.
 *
 * Contrats épinglés :
 *  - ouverture : `ensure` des réglages + chargement de la liste, lignes
 *    actives et révoquées (nom, source, dates, hint de réactivation) ;
 *  - invitation : retours par destinataire (cinq issues), liste rafraîchie ;
 *    saisie vide refusée avant réseau ;
 *  - révocation : confirmation obligatoire, annuler n'écrit rien, confirmer
 *    appelle la route et rafraîchit la liste ;
 *  - bascules lien / retour emprunteur : `update` avec l'état inverse et
 *    réglages remplacés par la réponse serveur ; texte d'explication présent ;
 *  - ouverture de la modale du Lien emprunteur ;
 *  - hors ligne : invitation, révocation et bascules refusées avant tout
 *    appel réseau (toast unique par geste).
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
  pbDate,
  type FakePocketBase,
} from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import { BORROWER_RETURN_SETTING_NAME } from "$lib/utils/borrower-accept-reminder";
import { toastStub } from "$lib/test/toast-stub";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { teamBorrowersStore } from "$lib/stores/TeamBorrowersStore.svelte";
import TeamBorrowersPanel from "../TeamBorrowersPanel.svelte";
import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";

const TEAM_ID = "t123team0000001";
const TEAM_NAME = "Cantine du port";
const USER_ID = "t12user00000001";
const TOKEN_A = "A".repeat(48);

const TEAM = {
  id: TEAM_ID,
  name: TEAM_NAME,
  description: "",
  created: "",
  updated: "",
  members: [],
} as EnrichedNativeTeam;

interface MockSettings {
  token: string;
  linkEnabled: boolean;
  allowBorrowerReturn: boolean;
  rotatedAt: string;
}

interface RouteCall {
  path: string;
  body: Record<string, any>;
}

interface InviteResponseItem {
  email: string;
  result: string;
}

let currentSettings: MockSettings;
let calls: RouteCall[];
let inviteResponse: InviteResponseItem[];
let inviteError: unknown;
let updateError: unknown;
let onInvite: ((body: Record<string, any>) => void) | null;

function borrowerRecord(overrides: Record<string, unknown> = {}) {
  const stamp = pbDate(new Date("2026-12-24T09:00:00.000Z"));
  return {
    id: "line00000000001",
    collectionId: "pbc_team_borrowers",
    collectionName: "team_borrowers",
    created: stamp,
    updated: stamp,
    team: TEAM_ID,
    user: "user00000000001",
    status: "active",
    source: "link",
    invitedBy: "",
    revokedAt: "",
    revokedBy: "",
    expand: { user: { id: "user00000000001", name: "Marion Dupont" } },
    ...overrides,
  };
}

function installRoutes(fake: FakePocketBase): void {
  currentSettings = {
    token: TOKEN_A,
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
  };
  calls = [];
  inviteError = null;
  updateError = null;
  onInvite = null;
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    const body = (options?.body ?? {}) as Record<string, any>;
    calls.push({ path, body });
    if (path === "/api/enka/borrower-settings") {
      if (body.action === "update") {
        if (updateError) throw updateError;
        if (typeof body.linkEnabled === "boolean") {
          currentSettings = {
            ...currentSettings,
            linkEnabled: body.linkEnabled,
          };
        }
        if (typeof body.allowBorrowerReturn === "boolean") {
          currentSettings = {
            ...currentSettings,
            allowBorrowerReturn: body.allowBorrowerReturn,
          };
        }
      } else if (body.action === "rotate") {
        currentSettings = {
          ...currentSettings,
          token: "B".repeat(48),
          rotatedAt: "2026-12-25 10:00:00.000Z",
        };
      }
      return { teamId: TEAM_ID, ...currentSettings } as never;
    }
    if (path === "/api/enka/borrower-invite") {
      if (inviteError) throw inviteError;
      onInvite?.(body);
      return { results: inviteResponse } as never;
    }
    if (path === "/api/enka/borrower-revoke") {
      const target = fake
        .records("team_borrowers")
        .find((row) => row.id === body.borrowerId);
      if (!target) {
        const error = new Error("Emprunteur introuvable.") as Error & {
          status: number;
        };
        error.status = 404;
        throw error;
      }
      target.status = "revoked";
      target.revokedAt = "2026-12-25 10:00:00.000Z";
      target.revokedBy = USER_ID;
      target.updated = "2026-12-25 10:00:00.000Z";
      return {
        id: target.id,
        team: target.team,
        user: target.user,
        status: "revoked",
        source: target.source,
        invitedBy: target.invitedBy,
        revokedAt: target.revokedAt,
        revokedBy: target.revokedBy,
        created: target.created,
        updated: target.updated,
      } as never;
    }
    throw new Error(`Route inattendue : ${path}`);
  });
}

function mountPanel(): HTMLElement {
  return mountSvelte(TeamBorrowersPanel, { team: TEAM });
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

function dialogWithText(root: ParentNode, text: string): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>('[role="dialog"]')).find(
      (dialog) => dialog.textContent?.includes(text),
    ) ?? null
  );
}

async function waitForLoaded(target: HTMLElement): Promise<void> {
  await waitForCondition(
    () =>
      target.querySelector('[data-role="borrower-link-status"]') !== null &&
      target.querySelector('[data-section="borrower-list"]') !== null &&
      target.querySelector('[data-role="borrowers-loading"]') === null,
    "panneau chargé (réglages + liste)",
    800,
    flushSync,
  );
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  presence.reset();
  toastStub.reset();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
  globalStateMock.userId = USER_ID;
  teamBorrowersStore.softReset();
  inviteResponse = [];
  fake.seed("team_borrowers", [borrowerRecord()]);
  installRoutes(fake);
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  consoleError.mockRestore();
});

describe("TeamBorrowersPanel — ouverture, liste et réglages", () => {
  it("déclenche ensure, charge la liste (actifs et révoqués) et affiche les réglages", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", [
      borrowerRecord(),
      borrowerRecord({
        id: "line00000000002",
        user: "user00000000002",
        status: "revoked",
        source: "invitation",
        revokedAt: "2026-12-25 08:00:00.000Z",
        revokedBy: USER_ID,
        expand: { user: { id: "user00000000002", name: "Paul Révoqué" } },
      }),
    ]);

    const target = mountPanel();
    await waitForLoaded(target);

    expect(calls).toContainEqual({
      path: "/api/enka/borrower-settings",
      body: { teamId: TEAM_ID, action: "ensure" },
    });

    const lines = Array.from(
      target.querySelectorAll<HTMLElement>('[data-role="borrower-line"]'),
    );
    expect(lines).toHaveLength(2);

    const active = lines.find((l) => l.dataset.status === "active")!;
    expect(active.dataset.borrowerId).toBe("line00000000001");
    expect(
      active.querySelector('[data-role="borrower-line-name"]')?.textContent,
    ).toContain("Marion Dupont");
    expect(
      active.querySelector('[data-role="borrower-line-source"]')?.textContent,
    ).toContain("Lien emprunteur");
    expect(
      active.querySelector('[data-role="borrower-line-dates"]')?.textContent,
    ).toContain("24/12/2026");
    expect(
      active.querySelector('[data-action="borrower-revoke"]'),
    ).not.toBeNull();

    const revoked = lines.find((l) => l.dataset.status === "revoked")!;
    expect(
      revoked.querySelector('[data-role="borrower-line-name"]')?.textContent,
    ).toContain("Paul Révoqué");
    expect(
      revoked.querySelector('[data-role="borrower-line-source"]')?.textContent,
    ).toContain("Invitation d'un responsable");
    expect(
      revoked.querySelector('[data-role="borrower-line-dates"]')?.textContent,
    ).toContain("révoqué le 25/12/2026");
    expect(
      revoked.querySelector('[data-role="borrower-reactivate-hint"]'),
    ).not.toBeNull();
    expect(revoked.querySelector('[data-action="borrower-revoke"]')).toBeNull();

    expect(
      target.querySelector<HTMLButtonElement>(
        '[data-action="borrower-link-toggle"]',
      )?.dataset.linkEnabled,
    ).toBe("true");
    expect(
      target.querySelector<HTMLElement>(
        '[data-role="allow-borrower-return-status"]',
      )?.dataset.allowBorrowerReturn,
    ).toBe("false");
    const help = target.querySelector(
      '[data-role="allow-borrower-return-help"]',
    );
    expect(help).not.toBeNull();
    expect(help?.textContent?.trim().length).toBeGreaterThan(0);
    expect(target.textContent).toContain(BORROWER_RETURN_SETTING_NAME);
  });

  it("liste vide : message dédié", async () => {
    const fake = currentFakePb();
    fake.seed("team_borrowers", []);
    const target = mountPanel();
    await waitForLoaded(target);

    expect(
      target.querySelector('[data-role="borrowers-empty"]'),
    ).not.toBeNull();
    expect(target.querySelectorAll('[data-role="borrower-line"]')).toHaveLength(
      0,
    );
  });
});

describe("TeamBorrowersPanel — invitation", () => {
  it("envoie les emails normalisés et affiche les retours par destinataire, liste rafraîchie", async () => {
    const fake = currentFakePb();
    inviteResponse = [
      { email: "new@example.test", result: "invited" },
      { email: "old@example.test", result: "reactivated" },
      { email: "borrower@example.test", result: "already_borrower" },
      { email: "member@example.test", result: "already_member" },
      { email: "ghost@example.test", result: "not_found" },
    ];
    onInvite = () => {
      fake.records("team_borrowers").push(
        borrowerRecord({
          id: "line00000000009",
          user: "user00000000009",
          source: "invitation",
          invitedBy: USER_ID,
          expand: { user: { id: "user00000000009", name: "Nouvelle Recrue" } },
        }),
      );
    };

    const target = mountPanel();
    await waitForLoaded(target);
    const fetchesBefore = fake.fetchCalls("team_borrowers").length;

    const input = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-invite-input"]',
    )!;
    setInputValue(
      input,
      "New@Example.Test, old@example.test\nnew@example.test",
    );
    target
      .querySelector<HTMLButtonElement>(
        '[data-action="borrower-invite-submit"]',
      )!
      .click();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelectorAll('[data-role="borrower-invite-result"]').length >
        0,
      "retours d'invitation affichés",
      800,
      flushSync,
    );

    expect(calls).toContainEqual({
      path: "/api/enka/borrower-invite",
      body: {
        teamId: TEAM_ID,
        emails: ["new@example.test", "old@example.test"],
      },
    });

    const results = Array.from(
      target.querySelectorAll<HTMLElement>(
        '[data-role="borrower-invite-result"]',
      ),
    );
    expect(
      results.map((item) => [item.dataset.email, item.dataset.outcome]),
    ).toEqual([
      ["new@example.test", "invited"],
      ["old@example.test", "reactivated"],
      ["borrower@example.test", "already_borrower"],
      ["member@example.test", "already_member"],
      ["ghost@example.test", "not_found"],
    ]);

    // Liste relue après l'invitation (sous TTL).
    expect(fake.fetchCalls("team_borrowers").length).toBe(fetchesBefore + 1);
    const names = Array.from(
      target.querySelectorAll('[data-role="borrower-line-name"]'),
    ).map((node) => node.textContent);
    expect(names.join(" ")).toContain("Nouvelle Recrue");
  });

  it("saisie vide : erreur locale, aucun appel réseau", async () => {
    const target = mountPanel();
    await waitForLoaded(target);
    const callsBefore = calls.length;

    target
      .querySelector<HTMLButtonElement>(
        '[data-action="borrower-invite-submit"]',
      )!
      .click();
    flushSync();

    expect(
      target.querySelector('[data-role="borrower-invite-error"]'),
    ).not.toBeNull();
    expect(calls).toHaveLength(callsBefore);
  });

  it("refus serveur : message affiché dans le formulaire", async () => {
    inviteError = {
      status: 403,
      response: { message: "Réservé aux responsables de l'équipe." },
    };
    const target = mountPanel();
    await waitForLoaded(target);

    const input = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-invite-input"]',
    )!;
    setInputValue(input, "new@example.test");
    target
      .querySelector<HTMLButtonElement>(
        '[data-action="borrower-invite-submit"]',
      )!
      .click();

    await waitForCondition(
      () =>
        (
          target.querySelector('[data-role="borrower-invite-error"]')
            ?.textContent ?? ""
        ).includes("Réservé aux responsables"),
      "erreur d'invitation affichée",
      800,
      flushSync,
    );
    expect(toastStub.error).toHaveBeenCalledWith(
      "Réservé aux responsables de l'équipe.",
    );
  });
});

describe("TeamBorrowersPanel — révocation", () => {
  it("confirmation : annuler n'écrit rien, confirmer révoque et rafraîchit la liste", async () => {
    const fake = currentFakePb();
    const target = mountPanel();
    await waitForLoaded(target);
    const revokeCalls = () =>
      calls.filter((c) => c.path === "/api/enka/borrower-revoke");
    const fetchesBefore = fake.fetchCalls("team_borrowers").length;

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-revoke"]')!
      .click();
    flushSync();
    const dialog = dialogWithText(target, "Révoquer l'emprunteur");
    expect(dialog).not.toBeNull();

    buttonByText(dialog!, "Annuler")!.click();
    flushSync();
    expect(revokeCalls()).toHaveLength(0);
    expect(
      target
        .querySelector('[data-role="borrower-line"]')
        ?.getAttribute("data-status"),
    ).toBe("active");

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-revoke"]')!
      .click();
    flushSync();
    const confirmDialog = dialogWithText(target, "Révoquer l'emprunteur")!;
    buttonByText(confirmDialog, "Révoquer")!.click();

    await waitForCondition(
      () =>
        target
          .querySelector('[data-role="borrower-line"]')
          ?.getAttribute("data-status") === "revoked",
      "ligne passée révoquée",
      800,
      flushSync,
    );

    expect(revokeCalls()).toEqual([
      {
        path: "/api/enka/borrower-revoke",
        body: { borrowerId: "line00000000001" },
      },
    ]);
    expect(fake.fetchCalls("team_borrowers").length).toBe(fetchesBefore + 1);
    expect(target.querySelector('[data-action="borrower-revoke"]')).toBeNull();
  });
});

describe("TeamBorrowersPanel — bascules et modale du lien", () => {
  it("bascule du lien : update inverse et statut mis à jour depuis la réponse", async () => {
    const target = mountPanel();
    await waitForLoaded(target);

    const toggle = target.querySelector<HTMLButtonElement>(
      '[data-action="borrower-link-toggle"]',
    )!;
    expect(toggle.dataset.linkEnabled).toBe("true");
    toggle.click();

    await waitForCondition(
      () =>
        target.querySelector<HTMLButtonElement>(
          '[data-action="borrower-link-toggle"]',
        )?.dataset.linkEnabled === "false",
      "lien désactivé",
      800,
      flushSync,
    );

    expect(calls).toContainEqual({
      path: "/api/enka/borrower-settings",
      body: { teamId: TEAM_ID, action: "update", linkEnabled: false },
    });
    expect(
      target.querySelector<HTMLButtonElement>(
        '[data-action="borrower-link-toggle"]',
      )?.dataset.linkEnabled,
    ).toBe("false");
  });

  it("bascule du retour emprunteur : update inverse et statut mis à jour", async () => {
    const target = mountPanel();
    await waitForLoaded(target);

    target
      .querySelector<HTMLButtonElement>(
        '[data-action="toggle-allow-borrower-return"]',
      )!
      .click();

    await waitForCondition(
      () =>
        target.querySelector<HTMLElement>(
          '[data-role="allow-borrower-return-status"]',
        )?.dataset.allowBorrowerReturn === "true",
      "retour emprunteur autorisé",
      800,
      flushSync,
    );

    expect(calls).toContainEqual({
      path: "/api/enka/borrower-settings",
      body: {
        teamId: TEAM_ID,
        action: "update",
        allowBorrowerReturn: true,
      },
    });
    expect(
      target.querySelector<HTMLElement>(
        '[data-role="allow-borrower-return-status"]',
      )?.dataset.allowBorrowerReturn,
    ).toBe("true");
  });

  it("refus d'une bascule : toast et message inline classifié, jamais le texto brut", async () => {
    const target = mountPanel();
    await waitForLoaded(target);
    updateError = Object.assign(new Error("SQLITE_BUSY"), { status: 500 });

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-toggle"]')!
      .click();

    const serverMessage =
      "Erreur serveur — l'opération n'a pas abouti. Réessayez plus tard.";
    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-action-error"]') !== null,
      "erreur de bascule affichée",
      800,
      flushSync,
    );
    const error = target.querySelector('[data-role="borrower-action-error"]');
    expect(error?.textContent).toContain(serverMessage);
    expect(error?.textContent).not.toContain("SQLITE_BUSY");
    expect(toastStub.error).toHaveBeenCalledWith(serverMessage);
  });

  it("le bouton Lien emprunteur ouvre la modale (URL complète et QR)", async () => {
    const target = mountPanel();
    await waitForLoaded(target);

    target
      .querySelector<HTMLButtonElement>('[data-action="open-borrower-link"]')!
      .click();

    await waitForCondition(
      () => target.querySelector('[data-role="borrower-link-url"]') !== null,
      "modale du lien ouverte",
      800,
      flushSync,
    );

    const url =
      target
        .querySelector('[data-role="borrower-link-url"]')
        ?.textContent?.trim() ?? "";
    expect(url).toContain(`/emprunter/${TEAM_ID}?token=${TOKEN_A}`);
    expect(target.querySelector("[data-borrower-qr] svg")).not.toBeNull();
  });
});

describe("TeamBorrowersPanel — garde d'écriture hors ligne", () => {
  it("invitation, révocation et bascules refusées avant tout appel réseau", async () => {
    const target = mountPanel();
    await waitForLoaded(target);
    const callsBefore = calls.length;

    presence.recordNetwork(false);
    flushSync();

    const input = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-invite-input"]',
    )!;
    setInputValue(input, "new@example.test");
    target
      .querySelector<HTMLButtonElement>(
        '[data-action="borrower-invite-submit"]',
      )!
      .click();
    flushSync();
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-link-toggle"]')!
      .click();
    flushSync();
    target
      .querySelector<HTMLButtonElement>(
        '[data-action="toggle-allow-borrower-return"]',
      )!
      .click();
    flushSync();

    target
      .querySelector<HTMLButtonElement>('[data-action="borrower-revoke"]')!
      .click();
    flushSync();
    const dialog = dialogWithText(target, "Révoquer l'emprunteur")!;
    buttonByText(dialog, "Révoquer")!.click();
    flushSync();

    expect(toastStub.warning).toHaveBeenCalledTimes(4);
    expect(calls).toHaveLength(callsBefore);
    expect(
      target
        .querySelector('[data-role="borrower-line"]')
        ?.getAttribute("data-status"),
    ).toBe("active");
  });
});
