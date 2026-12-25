/**
 * @vitest-environment happy-dom
 */

/**
 * Actions d'un prêt de l'Espace emprunteur (`BorrowerLoanActions` +
 * `BorrowerLoanEditForm`) — comportements observables :
 *  - visibilité de « Modifier » et « Annuler » selon la politique emprunteur
 *    (fenêtres avant/au jour de début, après début, terminal, révoqué) ;
 *  - champs affichés par la fenêtre (jour de début : fin et matériels seuls) ;
 *  - seuls les champs modifiés sont soumis, refus serveur affiché ;
 *  - `entryId` stable réutilisé au rejeu du même payload, renouvelé si le
 *    payload change ;
 *  - annulation confirmée puis rejouée avec le même `entryId` ;
 *  - garde hors ligne `allowWrite()` avant tout appel réseau.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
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
import {
  cleanupSvelte,
  getByText,
  mountSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { toastStub } from "$lib/test/toast-stub";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import {
  BORROWER_LOAN_CANCEL_ROUTE,
  BORROWER_LOAN_UPDATE_ROUTE,
  type BorrowerSpaceLoan,
} from "$lib/services/pb-borrowers-space";
import BorrowerLoanActions from "../BorrowerLoanActions.svelte";

const USER_ID = "t12user00000001";
const NOW = new Date("2026-11-12T12:00:00");

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

function makeLoan(overrides: Record<string, unknown> = {}): BorrowerSpaceLoan {
  return {
    id: "loan000000001",
    status: "asked",
    startDate: "2026-11-14 00:00:00.000Z",
    endDate: "2026-11-16 00:00:00.000Z",
    expectedReturnDate: "",
    materiels: [
      {
        materielId: "mat1",
        materielName: "Ballon",
        quantity: 2,
        lostQuantity: 0,
        brokenQuantity: 0,
      },
    ],
    notes: "Note initiale",
    returnNotes: "",
    returnedAt: "",
    completedAt: "",
    completedByName: "",
    modifications: [],
    ...overrides,
  };
}

function interceptRoutes(
  fake: FakePocketBase,
  handlers: {
    update?: (body: Record<string, unknown>) => unknown;
    cancel?: (body: Record<string, unknown>) => unknown;
  } = {},
) {
  const calls = {
    update: [] as Array<Record<string, unknown>>,
    cancel: [] as Array<Record<string, unknown>>,
  };
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    const body = (options?.body ?? {}) as Record<string, unknown>;
    if (path === BORROWER_LOAN_UPDATE_ROUTE) {
      calls.update.push(body);
      if (!handlers.update) throw new Error("update inattendu");
      return handlers.update(body) as never;
    }
    if (path === BORROWER_LOAN_CANCEL_ROUTE) {
      calls.cancel.push(body);
      if (!handlers.cancel) throw new Error("cancel inattendu");
      return handlers.cancel(body) as never;
    }
    throw new Error(`route inattendue : ${path}`);
  });
  return calls;
}

function mountActions(
  loan: BorrowerSpaceLoan,
  options: {
    borrowerStatus?: "active" | "revoked";
    now?: Date;
    catalogue?: Array<{ id: string; name: string; available: number }> | null;
    onChanged?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  } = {},
): HTMLElement {
  return mountSvelte(BorrowerLoanActions, {
    loan,
    borrowerStatus: options.borrowerStatus ?? "active",
    now: options.now ?? NOW,
    catalogue: options.catalogue ?? null,
    onChanged: options.onChanged ?? vi.fn(),
  });
}

function button(
  target: HTMLElement,
  action:
    | "borrower-loan-edit"
    | "borrower-loan-cancel"
    | "borrower-edit-submit"
    | "borrower-edit-close",
): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
}

function clickAction(
  target: HTMLElement,
  action: "borrower-loan-edit" | "borrower-loan-cancel",
): void {
  const el = button(target, action);
  if (!el) throw new Error(`bouton ${action} introuvable`);
  el.click();
  flushSync();
}

function submitEdit(target: HTMLElement): void {
  const form = target.querySelector<HTMLFormElement>(
    '[data-role="borrower-edit-form"]',
  );
  if (!form) throw new Error("formulaire d'édition introuvable");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
}

function confirmCancel(target: HTMLElement): void {
  const confirm = getByText(target, "button", "Annuler l'emprunt");
  confirm.click();
  flushSync();
}

function input(
  target: HTMLElement,
  selector: string,
): HTMLInputElement | HTMLTextAreaElement {
  const el = target.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    selector,
  );
  if (!el) throw new Error(`champ ${selector} introuvable`);
  return el;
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
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  consoleError.mockRestore();
});

describe("BorrowerLoanActions — visibilité selon la politique", () => {
  it("asked : Modifier et Annuler visibles", () => {
    const target = mountActions(makeLoan({ status: "asked" }));
    expect(button(target, "borrower-loan-edit")).not.toBeNull();
    expect(button(target, "borrower-loan-cancel")).not.toBeNull();
  });

  it("accepted avant le jour de début : Modifier et Annuler visibles", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-14 00:00:00.000Z",
    });
    const target = mountActions(loan);
    expect(button(target, "borrower-loan-edit")).not.toBeNull();
    expect(button(target, "borrower-loan-cancel")).not.toBeNull();
  });

  it("accepted le jour de début : Modifier (fin et matériels) et Annuler visibles", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-12 00:00:00.000Z",
    });
    const target = mountActions(loan);
    expect(button(target, "borrower-loan-edit")).not.toBeNull();
    expect(button(target, "borrower-loan-cancel")).not.toBeNull();
  });

  it("accepted après le jour de début : aucune action", () => {
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-10 00:00:00.000Z",
    });
    const target = mountActions(loan);
    expect(button(target, "borrower-loan-edit")).toBeNull();
    expect(button(target, "borrower-loan-cancel")).toBeNull();
  });

  it.each(["completed", "canceled", "refused", "returned"])(
    "terminal %s : aucune action",
    (status) => {
      const target = mountActions(
        makeLoan({ status, startDate: "2026-11-14 00:00:00.000Z" }),
      );
      expect(button(target, "borrower-loan-edit")).toBeNull();
      expect(button(target, "borrower-loan-cancel")).toBeNull();
    },
  );

  it("retourné (`returnedAt`) : aucune action", () => {
    const target = mountActions(
      makeLoan({
        status: "accepted",
        startDate: "2026-11-14 00:00:00.000Z",
        returnedAt: "2026-11-11T09:00:00.000Z",
      }),
    );
    expect(button(target, "borrower-loan-edit")).toBeNull();
    expect(button(target, "borrower-loan-cancel")).toBeNull();
  });

  it("révoqué : Annuler seulement pour un accepted jusqu'au jour de début", () => {
    const beforeStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-14 00:00:00.000Z",
    });
    const targetBefore = mountActions(beforeStart, {
      borrowerStatus: "revoked",
    });
    expect(button(targetBefore, "borrower-loan-edit")).toBeNull();
    expect(button(targetBefore, "borrower-loan-cancel")).not.toBeNull();

    const onStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-12 00:00:00.000Z",
    });
    const targetStart = mountActions(onStart, { borrowerStatus: "revoked" });
    expect(button(targetStart, "borrower-loan-edit")).toBeNull();
    expect(button(targetStart, "borrower-loan-cancel")).not.toBeNull();

    const afterStart = makeLoan({
      status: "accepted",
      startDate: "2026-11-10 00:00:00.000Z",
    });
    const targetAfter = mountActions(afterStart, { borrowerStatus: "revoked" });
    expect(button(targetAfter, "borrower-loan-edit")).toBeNull();
    expect(button(targetAfter, "borrower-loan-cancel")).toBeNull();

    const asked = makeLoan({ status: "asked" });
    const targetAsked = mountActions(asked, { borrowerStatus: "revoked" });
    expect(button(targetAsked, "borrower-loan-edit")).toBeNull();
    expect(button(targetAsked, "borrower-loan-cancel")).toBeNull();
  });
});

describe("BorrowerLoanEditForm — champs par fenêtre et payload partiel", () => {
  it("jour de début : pas de début ni de note, fin et matériels seuls", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-12 00:00:00.000Z",
      endDate: "2026-11-14 00:00:00.000Z",
    });
    const calls = interceptRoutes(fake, {
      update: (body) => ({ ...loan, endDate: `${body.endDate} 00:00:00.000Z` }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    expect(
      target.querySelector('[data-role="borrower-edit-start"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-edit-notes"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-edit-end"]'),
    ).not.toBeNull();

    setInputValue(
      input(target, '[data-role="borrower-edit-end"]') as HTMLInputElement,
      "2026-11-18",
    );
    submitEdit(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé après édition",
      1000,
      flushSync,
    );
    expect(calls.update).toHaveLength(1);
    expect(calls.update[0]).toMatchObject({
      loanId: loan.id,
      endDate: "2026-11-18",
    });
    expect(calls.update[0]?.entryId).toEqual(expect.any(String));
    expect(calls.update[0]).not.toHaveProperty("startDate");
    expect(calls.update[0]).not.toHaveProperty("notes");
    expect(calls.update[0]).not.toHaveProperty("materiels");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(toastStub.success).toHaveBeenCalledWith("Demande modifiée");
  });

  it("asked : seuls les champs modifiés sont soumis (note seule)", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ status: "asked" });
    const calls = interceptRoutes(fake, {
      update: (body) => ({ ...loan, notes: body.notes }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    const notes = input(
      target,
      '[data-role="borrower-edit-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "Nouvelle note");
    submitEdit(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé",
      1000,
      flushSync,
    );
    expect(calls.update).toHaveLength(1);
    expect(calls.update[0]).toMatchObject({
      loanId: loan.id,
      notes: "Nouvelle note",
    });
    expect(calls.update[0]).not.toHaveProperty("startDate");
    expect(calls.update[0]).not.toHaveProperty("endDate");
    expect(calls.update[0]).not.toHaveProperty("materiels");
  });

  it("asked : modification des quantités matérielles", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ status: "asked" });
    const calls = interceptRoutes(fake, {
      update: () => ({
        ...loan,
        materiels: [{ ...loan.materiels[0], quantity: 3 }],
      }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    const quantity = input(
      target,
      '[data-role="borrower-edit-item"][data-materiel-id="mat1"] [data-role="borrower-edit-quantity"]',
    ) as HTMLInputElement;
    setInputValue(quantity, "3");
    submitEdit(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé",
      1000,
      flushSync,
    );
    expect(calls.update[0]?.materiels).toEqual([
      { materielId: "mat1", quantity: 3 },
    ]);
  });

  it("aucune modification : erreur avant tout appel réseau", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(makeLoan({ status: "asked" }));

    clickAction(target, "borrower-loan-edit");
    submitEdit(target);

    expect(calls.update).toEqual([]);
    expect(
      target.querySelector('[data-role="borrower-edit-error"]')?.textContent,
    ).toContain("Aucune modification");
  });
});

describe("BorrowerLoanActions — entryId stable et erreurs serveur", () => {
  it("édition : rejeu du même payload réutilise l'entryId, affiche le refus serveur, change d'entryId si payload différent", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ status: "asked" });
    let attempts = 0;
    const calls = interceptRoutes(fake, {
      update: (body) => {
        attempts++;
        if (attempts === 1) {
          throw Object.assign(new Error("Bad Request"), {
            status: 400,
            response: {
              code: 400,
              message: "Refus métier du serveur",
              data: {},
            },
          });
        }
        return { ...loan, notes: body.notes };
      },
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    const notes = input(
      target,
      '[data-role="borrower-edit-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "Nouvelle note");
    submitEdit(target);

    await waitForCondition(
      () => target.querySelector('[data-role="borrower-edit-error"]') !== null,
      "erreur serveur affichée",
      1000,
      flushSync,
    );
    const error = target.querySelector('[data-role="borrower-edit-error"]');
    expect(error?.textContent).toContain("Refus métier du serveur");
    expect(onChanged).not.toHaveBeenCalled();

    // Même payload : même entryId (rejeu idempotent).
    submitEdit(target);
    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "succès au rejeu",
      1000,
      flushSync,
    );
    expect(calls.update).toHaveLength(2);
    expect(calls.update[0]?.entryId).toEqual(expect.any(String));
    expect(calls.update[1]?.entryId).toBe(calls.update[0]?.entryId);
    expect(toastStub.success).toHaveBeenCalledWith("Demande modifiée");
  });

  it("édition : un payload différent après refus reçoit un nouvel entryId", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ status: "asked" });
    let attempts = 0;
    const calls = interceptRoutes(fake, {
      update: (body) => {
        attempts++;
        if (attempts <= 2) {
          throw Object.assign(new Error("Bad Request"), {
            status: 400,
            response: { code: 400, message: `Refus ${attempts}`, data: {} },
          });
        }
        return { ...loan, notes: body.notes };
      },
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    const notes = input(
      target,
      '[data-role="borrower-edit-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "Texte A");
    submitEdit(target);
    await waitForCondition(
      () =>
        (
          target.querySelector('[data-role="borrower-edit-error"]')
            ?.textContent ?? ""
        ).includes("Refus 1"),
      "premier refus affiché",
      1000,
      flushSync,
    );
    submitEdit(target);
    await waitForCondition(
      () =>
        (
          target.querySelector('[data-role="borrower-edit-error"]')
            ?.textContent ?? ""
        ).includes("Refus 2"),
      "second refus affiché",
      1000,
      flushSync,
    );
    expect(calls.update).toHaveLength(2);
    expect(calls.update[1]?.entryId).toBe(calls.update[0]?.entryId);

    setInputValue(notes, "Texte B");
    submitEdit(target);
    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "succès après changement",
      1000,
      flushSync,
    );
    expect(calls.update).toHaveLength(3);
    expect(calls.update[2]?.entryId).not.toBe(calls.update[0]?.entryId);
    expect(calls.update[2]?.notes).toBe("Texte B");
  });

  it("annulation : confirmation, erreur serveur affichée, rejeu avec le même entryId", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-14 00:00:00.000Z",
    });
    let attempts = 0;
    const calls = interceptRoutes(fake, {
      cancel: (body) => {
        attempts++;
        if (attempts === 1) {
          throw Object.assign(new Error("Bad Request"), {
            status: 400,
            response: { code: 400, message: "Prêt déjà clos.", data: {} },
          });
        }
        return { ...loan, status: "canceled" };
      },
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-cancel");
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    confirmCancel(target);

    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-cancel-error"]') !== null,
      "erreur d'annulation affichée",
      1000,
      flushSync,
    );
    expect(
      target.querySelector('[data-role="borrower-cancel-error"]')?.textContent,
    ).toContain("Prêt déjà clos.");
    expect(onChanged).not.toHaveBeenCalled();

    clickAction(target, "borrower-loan-cancel");
    confirmCancel(target);
    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "annulation rejouée",
      1000,
      flushSync,
    );
    expect(calls.cancel).toHaveLength(2);
    expect(calls.cancel[0]).toMatchObject({ loanId: loan.id });
    expect(calls.cancel[0]?.entryId).toEqual(expect.any(String));
    expect(calls.cancel[1]?.entryId).toBe(calls.cancel[0]?.entryId);
    expect(toastStub.success).toHaveBeenCalledWith("Demande annulée");
  });
});

describe("BorrowerLoanActions — garde d'écriture hors ligne", () => {
  it("édition refusée hors ligne avant tout appel réseau", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(makeLoan({ status: "asked" }), {
      onChanged: vi.fn(),
    });

    clickAction(target, "borrower-loan-edit");
    setInputValue(
      input(target, '[data-role="borrower-edit-notes"]') as HTMLTextAreaElement,
      "Hors ligne",
    );
    presence.recordNetwork(false);
    flushSync();
    submitEdit(target);

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(calls.update).toEqual([]);
  });

  it("annulation refusée hors ligne avant tout appel réseau", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(
      makeLoan({
        status: "accepted",
        startDate: "2026-11-14 00:00:00.000Z",
      }),
      { onChanged: vi.fn() },
    );

    clickAction(target, "borrower-loan-cancel");
    presence.recordNetwork(false);
    flushSync();
    confirmCancel(target);

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(calls.cancel).toEqual([]);
  });
});
