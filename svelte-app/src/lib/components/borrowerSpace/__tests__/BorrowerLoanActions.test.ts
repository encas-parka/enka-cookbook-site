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
 *  - fermeture sur brouillon sale : `ConfirmModal` warning si sale, repli
 *    direct si propre (un cas par bouton et par bascule), repli sans
 *    confirmation après un save réussi, repli subi quand les droits tombent ;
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
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import {
  BORROWER_LOAN_CANCEL_ROUTE,
  BORROWER_LOAN_RETURN_ROUTE,
  BORROWER_LOAN_UPDATE_ROUTE,
  BORROWER_SPACE_ROUTE,
  type BorrowerSpaceEvent,
  type BorrowerSpaceLoan,
} from "$lib/services/pb-borrowers-space";
import BorrowerLoanActions from "../BorrowerLoanActions.svelte";

const USER_ID = "t12user00000001";
const TEAM_ID = "t123team0000001";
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
    eventId: "",
    eventName: "",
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
    return?: (body: Record<string, unknown>) => unknown;
  } = {},
) {
  const calls = {
    update: [] as Array<Record<string, unknown>>,
    cancel: [] as Array<Record<string, unknown>>,
    return: [] as Array<Record<string, unknown>>,
    space: [] as Array<Record<string, unknown>>,
  };
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    const body = (options?.body ?? {}) as Record<string, unknown>;
    if (path === BORROWER_SPACE_ROUTE) {
      calls.space.push(body);
      return {
        status: "active",
        team: { id: TEAM_ID, name: "Les Copains" },
        settings: { allowBorrowerReturn: false },
        loans: [],
        events: [],
        catalogue: [
          { id: "mat1", name: "Ballon", available: 10 },
          { id: "mat2", name: "Tente", available: 10 },
        ],
        contactUrl: "",
      } as never;
    }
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
    if (path === BORROWER_LOAN_RETURN_ROUTE) {
      calls.return.push(body);
      if (!handlers.return) throw new Error("return inattendu");
      return handlers.return(body) as never;
    }
    throw new Error(`route inattendue : ${path}`);
  });
  return calls;
}

const EVENT: BorrowerSpaceEvent = {
  id: "evt1",
  name: "Fête du port",
  dateStart: "2026-11-13 00:00:00.000Z",
  dateEnd: "2026-11-17 00:00:00.000Z",
};

function mountActions(
  loan: BorrowerSpaceLoan,
  options: {
    borrowerStatus?: "active" | "revoked";
    now?: Date;
    events?: BorrowerSpaceEvent[];
    allowBorrowerReturn?: boolean;
    onChanged?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  } = {},
): HTMLElement {
  return mountSvelte(BorrowerLoanActions, {
    loan,
    borrowerStatus: options.borrowerStatus ?? "active",
    teamId: TEAM_ID,
    now: options.now ?? NOW,
    events: options.events ?? [],
    allowBorrowerReturn: options.allowBorrowerReturn ?? false,
    onChanged: options.onChanged ?? vi.fn(),
  });
}

function button(
  target: HTMLElement,
  action:
    | "borrower-loan-edit"
    | "borrower-loan-cancel"
    | "borrower-loan-return"
    | "borrower-edit-submit"
    | "borrower-edit-close"
    | "borrower-return-submit"
    | "borrower-return-close",
): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
}

function clickAction(
  target: HTMLElement,
  action:
    "borrower-loan-edit" | "borrower-loan-cancel" | "borrower-loan-return",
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

function submitReturn(target: HTMLElement): void {
  const form = target.querySelector<HTMLFormElement>(
    '[data-role="borrower-return-form"]',
  );
  if (!form) throw new Error("formulaire de retour introuvable");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
}

function confirmCancel(target: HTMLElement): void {
  const confirm = getByText(target, "button", "Annuler l'emprunt");
  confirm.click();
  flushSync();
}

function dialogWithText(root: ParentNode, text: string): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>('[role="dialog"]')).find(
      (dialog) => dialog.textContent?.includes(text),
    ) ?? null
  );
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

function clickCloseAction(
  target: HTMLElement,
  action: "borrower-edit-close" | "borrower-return-close",
): void {
  const el = button(target, action);
  if (!el) throw new Error(`bouton ${action} introuvable`);
  el.click();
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
    expect(calls.update[0]).not.toHaveProperty("eventId");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(toastStub.success).toHaveBeenCalledWith("Demande modifiée");
  });

  it("asked : seuls les champs modifiés sont soumis (note seule), événement lié en place conservé", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
      status: "asked",
      eventId: EVENT.id,
      eventName: EVENT.name,
    });
    const calls = interceptRoutes(fake, {
      update: (body) => ({ ...loan, notes: body.notes }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { events: [EVENT], onChanged });

    clickAction(target, "borrower-loan-edit");
    const eventSelect = target.querySelector<HTMLSelectElement>(
      '[data-role="borrower-edit-event"]',
    );
    expect(eventSelect?.value).toBe(EVENT.id);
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
    expect(calls.update[0]).not.toHaveProperty("eventId");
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
    expect(button(target, "borrower-edit-submit")?.disabled).toBe(true);
    submitEdit(target);

    expect(calls.update).toEqual([]);
    expect(
      target.querySelector('[data-role="borrower-edit-error"]')?.textContent,
    ).toContain("Aucune modification");
  });

  it("Save désactivé sans changement, actif dès qu'un champ change, désactivé s'il revient à l'état initial", () => {
    const target = mountActions(makeLoan({ status: "asked" }));
    clickAction(target, "borrower-loan-edit");

    expect(button(target, "borrower-edit-submit")?.disabled).toBe(true);

    const notes = input(
      target,
      '[data-role="borrower-edit-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "Nouvelle note");
    expect(button(target, "borrower-edit-submit")?.disabled).toBe(false);

    setInputValue(notes, "Note initiale");
    expect(button(target, "borrower-edit-submit")?.disabled).toBe(true);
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
    expect(toastStub.error).toHaveBeenCalledWith("Refus métier du serveur");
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
    expect(toastStub.error).toHaveBeenCalledWith("Prêt déjà clos.");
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
    expect(toastStub.success).toHaveBeenCalledWith("Emprunt annulé");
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

describe("BorrowerLoanActions — déclaration de retour", () => {
  function acceptedLoan(overrides: Record<string, unknown> = {}) {
    return makeLoan({
      status: "accepted",
      startDate: "2026-11-10 00:00:00.000Z",
      endDate: "2026-11-16 00:00:00.000Z",
      materiels: [
        {
          materielId: "mat1",
          materielName: "Ballon",
          quantity: 2,
          lostQuantity: 0,
          brokenQuantity: 0,
        },
        {
          materielId: "mat2",
          materielName: "Tente",
          quantity: 1,
          lostQuantity: 0,
          brokenQuantity: 0,
        },
      ],
      ...overrides,
    });
  }

  it("action masquée quand le réglage est désactivé, visible quand actif pour un accepted non retourné", () => {
    const disabled = mountActions(acceptedLoan(), {
      allowBorrowerReturn: false,
    });
    expect(button(disabled, "borrower-loan-return")).toBeNull();

    const enabled = mountActions(acceptedLoan(), {
      allowBorrowerReturn: true,
    });
    expect(button(enabled, "borrower-loan-return")).not.toBeNull();

    const asked = mountActions(makeLoan({ status: "asked" }), {
      allowBorrowerReturn: true,
    });
    expect(button(asked, "borrower-loan-return")).toBeNull();

    const completed = mountActions(makeLoan({ status: "completed" }), {
      allowBorrowerReturn: true,
    });
    expect(button(completed, "borrower-loan-return")).toBeNull();

    const returned = mountActions(
      acceptedLoan({ returnedAt: "2026-11-11T09:00:00.000Z" }),
      { allowBorrowerReturn: true },
    );
    expect(button(returned, "borrower-loan-return")).toBeNull();
  });

  it("révoqué : action de retour visible pour un accepted quand le réglage est actif", () => {
    const target = mountActions(acceptedLoan(), {
      borrowerStatus: "revoked",
      allowBorrowerReturn: true,
    });
    expect(button(target, "borrower-loan-edit")).toBeNull();
    expect(button(target, "borrower-loan-return")).not.toBeNull();
  });

  it("formulaire : quantités bornées par item (somme ≤ quantité prêtée), note ≤ 500 et payload déclaré", async () => {
    const fake = currentFakePb();
    const loan = acceptedLoan();
    const calls = interceptRoutes(fake, {
      return: () => ({ ...loan, status: "completed" }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, {
      allowBorrowerReturn: true,
      onChanged,
    });

    clickAction(target, "borrower-loan-return");
    const lost = input(
      target,
      '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
    ) as HTMLInputElement;
    const broken = input(
      target,
      '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-broken"]',
    ) as HTMLInputElement;

    // Borne par la quantité prêtée (2) : 5 est ramené à 2, puis 1 à réparer
    // est ramené à 0 tant que la perte occupe toute la quantité.
    setInputValue(lost, "5");
    expect(lost.value).toBe("2");
    setInputValue(broken, "1");
    expect(broken.value).toBe("0");

    setInputValue(lost, "1");
    setInputValue(broken, "1");
    expect(lost.value).toBe("1");
    expect(broken.value).toBe("1");

    const notes = input(
      target,
      '[data-role="borrower-return-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "  Une perte et une casse  ");
    submitReturn(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé après retour",
      1000,
      flushSync,
    );
    expect(calls.return).toHaveLength(1);
    expect(calls.return[0]).toMatchObject({
      loanId: loan.id,
      return: [
        { materielId: "mat1", lostQuantity: 1, brokenQuantity: 1 },
        { materielId: "mat2", lostQuantity: 0, brokenQuantity: 0 },
      ],
      returnNotes: "Une perte et une casse",
    });
    expect(calls.return[0]?.entryId).toEqual(expect.any(String));
    expect(calls.return[0]?.clientToday).toEqual(expect.any(String));
    expect(toastStub.success).toHaveBeenCalledWith("Retour déclaré");
  });

  it("note de retour > 500 : refusée avant tout appel réseau", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(acceptedLoan(), {
      allowBorrowerReturn: true,
    });

    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-notes"]',
      ) as HTMLTextAreaElement,
      "a".repeat(501),
    );
    submitReturn(target);

    expect(calls.return).toEqual([]);
    expect(
      target.querySelector('[data-role="borrower-return-error"]')?.textContent,
    ).toContain("500");
  });

  it("entryId stable au rejeu, renouvelé si le payload change, erreurs serveur affichées", async () => {
    const fake = currentFakePb();
    const loan = acceptedLoan();
    let attempts = 0;
    const calls = interceptRoutes(fake, {
      return: (body) => {
        attempts++;
        if (attempts <= 2) {
          throw Object.assign(new Error("Bad Request"), {
            status: 400,
            response: {
              code: 400,
              message:
                attempts === 1
                  ? "Déclaration supérieure au stock pour Ballon."
                  : "Refus 2",
              data: {},
            },
          });
        }
        return { ...loan, status: "completed", returnNotes: body.returnNotes };
      },
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, {
      allowBorrowerReturn: true,
      onChanged,
    });

    clickAction(target, "borrower-loan-return");
    const lost = input(
      target,
      '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
    ) as HTMLInputElement;
    setInputValue(lost, "1");
    submitReturn(target);

    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-return-error"]') !== null,
      "erreur serveur affichée",
      1000,
      flushSync,
    );
    expect(
      target.querySelector('[data-role="borrower-return-error"]')?.textContent,
    ).toContain("Déclaration supérieure au stock pour Ballon.");
    expect(toastStub.error).toHaveBeenCalledWith(
      "Déclaration supérieure au stock pour Ballon.",
    );
    expect(onChanged).not.toHaveBeenCalled();

    // Même payload : même entryId (rejeu idempotent).
    submitReturn(target);
    await waitForCondition(
      () =>
        (
          target.querySelector('[data-role="borrower-return-error"]')
            ?.textContent ?? ""
        ).includes("Refus 2"),
      "second refus affiché",
      1000,
      flushSync,
    );
    expect(calls.return).toHaveLength(2);
    expect(calls.return[0]?.entryId).toEqual(expect.any(String));
    expect(calls.return[1]?.entryId).toBe(calls.return[0]?.entryId);

    // Payload différent (note ajoutée) : nouvel entryId.
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-notes"]',
      ) as HTMLTextAreaElement,
      "Note ajoutée",
    );
    submitReturn(target);
    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "succès après changement de payload",
      1000,
      flushSync,
    );
    expect(calls.return).toHaveLength(3);
    expect(calls.return[2]?.entryId).not.toBe(calls.return[0]?.entryId);
    expect(calls.return[2]?.returnNotes).toBe("Note ajoutée");
  });

  it("retour refusé hors ligne avant tout appel réseau", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(acceptedLoan(), {
      allowBorrowerReturn: true,
      onChanged: vi.fn(),
    });

    clickAction(target, "borrower-loan-return");
    presence.recordNetwork(false);
    flushSync();
    submitReturn(target);

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(calls.return).toEqual([]);
  });
});

describe("BorrowerLoanActions — fermeture sur brouillon sale", () => {
  const EDIT_DISCARD = "Vos modifications non enregistrées seront perdues.";
  const RETURN_DISCARD =
    "Votre déclaration de retour non enregistrée sera perdue.";

  function acceptedReturnLoan(): BorrowerSpaceLoan {
    return makeLoan({
      status: "accepted",
      startDate: "2026-11-10 00:00:00.000Z",
      endDate: "2026-11-16 00:00:00.000Z",
    });
  }

  it("formulaire d'édition, bouton Fermer : propre replie directement, sale demande confirmation", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(makeLoan({ status: "asked" }));

    clickAction(target, "borrower-loan-edit");
    expect(
      target.querySelector('[data-role="borrower-edit-form"]'),
    ).not.toBeNull();
    clickCloseAction(target, "borrower-edit-close");
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();

    // Brouillon sale : la croix/« Fermer » ouvre la confirmation.
    clickAction(target, "borrower-loan-edit");
    const notes = input(
      target,
      '[data-role="borrower-edit-notes"]',
    ) as HTMLTextAreaElement;
    setInputValue(notes, "Brouillon");
    clickCloseAction(target, "borrower-edit-close");
    const dialog = dialogWithText(target, EDIT_DISCARD);
    expect(dialog).not.toBeNull();

    // Annuler garde le brouillon.
    buttonByText(dialog!, "Continuer l'édition")!.click();
    flushSync();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-edit-form"]'),
    ).not.toBeNull();
    expect(
      (
        input(
          target,
          '[data-role="borrower-edit-notes"]',
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Brouillon");

    // Confirmer replie sans écrire.
    clickCloseAction(target, "borrower-edit-close");
    const again = dialogWithText(target, EDIT_DISCARD);
    expect(again).not.toBeNull();
    buttonByText(again!, "Fermer sans enregistrer")!.click();
    flushSync();
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();
    expect(calls.update).toEqual([]);
  });

  it("bascule Modifier/Fermer : propre replie directement, sale demande confirmation", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(makeLoan({ status: "asked" }));

    clickAction(target, "borrower-loan-edit");
    clickAction(target, "borrower-loan-edit");
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();

    clickAction(target, "borrower-loan-edit");
    setInputValue(
      input(target, '[data-role="borrower-edit-notes"]') as HTMLTextAreaElement,
      "Brouillon",
    );
    clickAction(target, "borrower-loan-edit");
    const dialog = dialogWithText(target, EDIT_DISCARD);
    expect(dialog).not.toBeNull();

    buttonByText(dialog!, "Continuer l'édition")!.click();
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-edit-form"]'),
    ).not.toBeNull();
    expect(
      (
        input(
          target,
          '[data-role="borrower-edit-notes"]',
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Brouillon");

    clickAction(target, "borrower-loan-edit");
    const again = dialogWithText(target, EDIT_DISCARD);
    expect(again).not.toBeNull();
    buttonByText(again!, "Fermer sans enregistrer")!.click();
    flushSync();
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(calls.update).toEqual([]);
  });

  it("formulaire de retour, bouton Fermer : zéro/vide ou espaces seuls replie directement, quantité ou note sale demande confirmation", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(acceptedReturnLoan(), {
      allowBorrowerReturn: true,
    });

    clickAction(target, "borrower-loan-return");
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).not.toBeNull();
    clickCloseAction(target, "borrower-return-close");
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();

    // Note d'espaces seuls : l'état initial zéro/vide reste propre.
    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-notes"]',
      ) as HTMLTextAreaElement,
      "   ",
    );
    clickCloseAction(target, "borrower-return-close");
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();

    // Quantité déclarée : sale.
    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
      ) as HTMLInputElement,
      "1",
    );
    clickCloseAction(target, "borrower-return-close");
    let dialog = dialogWithText(target, RETURN_DISCARD);
    expect(dialog).not.toBeNull();
    buttonByText(dialog!, "Continuer l'édition")!.click();
    flushSync();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).not.toBeNull();

    clickCloseAction(target, "borrower-return-close");
    dialog = dialogWithText(target, RETURN_DISCARD);
    expect(dialog).not.toBeNull();
    buttonByText(dialog!, "Fermer sans enregistrer")!.click();
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();

    // Note seule (non vide) : sale.
    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-notes"]',
      ) as HTMLTextAreaElement,
      "Tout est revenu",
    );
    clickCloseAction(target, "borrower-return-close");
    const noteDialog = dialogWithText(target, RETURN_DISCARD);
    expect(noteDialog).not.toBeNull();
    buttonByText(noteDialog!, "Fermer sans enregistrer")!.click();
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(calls.return).toEqual([]);
  });

  it("bascule Déclarer le retour/Fermer : propre replie directement, sale demande confirmation", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const target = mountActions(acceptedReturnLoan(), {
      allowBorrowerReturn: true,
    });

    clickAction(target, "borrower-loan-return");
    clickAction(target, "borrower-loan-return");
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();

    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
      ) as HTMLInputElement,
      "1",
    );
    clickAction(target, "borrower-loan-return");
    const dialog = dialogWithText(target, RETURN_DISCARD);
    expect(dialog).not.toBeNull();

    buttonByText(dialog!, "Continuer l'édition")!.click();
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).not.toBeNull();

    clickAction(target, "borrower-loan-return");
    const again = dialogWithText(target, RETURN_DISCARD);
    expect(again).not.toBeNull();
    buttonByText(again!, "Fermer sans enregistrer")!.click();
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(calls.return).toEqual([]);
  });

  it("édition : un save réussi replie sans confirmation", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ status: "asked" });
    interceptRoutes(fake, {
      update: (body) => ({ ...loan, notes: body.notes }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, { onChanged });

    clickAction(target, "borrower-loan-edit");
    setInputValue(
      input(target, '[data-role="borrower-edit-notes"]') as HTMLTextAreaElement,
      "Nouvelle note",
    );
    submitEdit(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé après édition",
      1000,
      flushSync,
    );
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();
  });

  it("retour : un save réussi replie sans confirmation", async () => {
    const fake = currentFakePb();
    const loan = acceptedReturnLoan();
    interceptRoutes(fake, {
      return: () => ({ ...loan, status: "completed" }),
    });
    const onChanged = vi.fn();
    const target = mountActions(loan, {
      allowBorrowerReturn: true,
      onChanged,
    });

    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
      ) as HTMLInputElement,
      "1",
    );
    submitReturn(target);

    await waitForCondition(
      () => onChanged.mock.calls.length > 0,
      "onChanged appelé après retour",
      1000,
      flushSync,
    );
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();
  });

  it("repli subi : droits perdus ou retour désactivé vident l'édition sans écriture ni confirmation", () => {
    const fake = currentFakePb();
    const calls = interceptRoutes(fake);
    const holder = bindableProps<{
      loan: BorrowerSpaceLoan;
      borrowerStatus: "active" | "revoked";
      teamId: string;
      now: Date;
      allowBorrowerReturn: boolean;
      onChanged: () => void;
    }>({
      loan: makeLoan({
        status: "accepted",
        startDate: "2026-11-14 00:00:00.000Z",
        endDate: "2026-11-16 00:00:00.000Z",
      }),
      borrowerStatus: "active",
      teamId: TEAM_ID,
      now: NOW,
      allowBorrowerReturn: true,
      onChanged: vi.fn(),
    });
    const target = mountSvelte(BorrowerLoanActions, holder);

    clickAction(target, "borrower-loan-edit");
    setInputValue(
      input(target, '[data-role="borrower-edit-notes"]') as HTMLTextAreaElement,
      "Brouillon",
    );
    holder.borrowerStatus = "revoked";
    flushSync();
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();
    expect(dialogWithText(target, EDIT_DISCARD)).toBeNull();

    // Le retour des droits ne rouvre pas l'état d'édition vidé.
    holder.borrowerStatus = "active";
    flushSync();
    expect(target.querySelector('[data-role="borrower-edit-form"]')).toBeNull();

    clickAction(target, "borrower-loan-return");
    setInputValue(
      input(
        target,
        '[data-role="borrower-return-item"][data-materiel-id="mat1"] [data-role="borrower-return-lost"]',
      ) as HTMLInputElement,
      "1",
    );
    holder.allowBorrowerReturn = false;
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(dialogWithText(target, RETURN_DISCARD)).toBeNull();

    holder.allowBorrowerReturn = true;
    flushSync();
    expect(
      target.querySelector('[data-role="borrower-return-form"]'),
    ).toBeNull();
    expect(calls.update).toEqual([]);
    expect(calls.return).toEqual([]);
  });
});
