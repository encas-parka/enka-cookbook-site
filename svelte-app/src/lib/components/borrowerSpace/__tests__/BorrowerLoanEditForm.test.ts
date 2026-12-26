/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerLoanEditForm — contrat du sélecteur « Événement lié ».
 *
 * Comportements observables :
 *  - sélecteur alimenté par `events`, lien courant sélectionné, libellé = nom
 *    courant de `events` quand l'événement y figure ;
 *  - lien courant hors `events` (événement passé, annulé, archivé ou sans
 *    participation de l'appelant) conservé en option libellée
 *    `loan.eventName || "Événement lié"` — jamais
 *    perdu faute de choix ;
 *  - seule l'option « Aucun événement » détache (`eventId: ""`) ;
 *  - le payload ne porte `eventId` que s'il change (les autres champs modifiés
 *    partent seuls) ;
 *  - sélecteur désactivé hors `policy.canEditEvent`.
 *
 * Le comportement général du formulaire (champs par fenêtre, payload partiel,
 * entryId, brouillon) vit dans `BorrowerLoanActions.test.ts`.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});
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
  mountSvelte,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import { presence } from "$lib/db-sync/presence";
import {
  BORROWER_LOAN_UPDATE_ROUTE,
  type BorrowerSpaceEvent,
  type BorrowerSpaceLoan,
} from "$lib/services/pb-borrowers-space";
import {
  getBorrowerLoanPolicy,
  type BorrowerLoanPolicy,
} from "$lib/utils/borrower-loan-policy";
import BorrowerLoanEditForm from "../BorrowerLoanEditForm.svelte";

const USER_ID = "t12user00000001";
const NOW = new Date("2026-11-12T12:00:00");

const EVENTS: BorrowerSpaceEvent[] = [
  {
    id: "evt1",
    name: "Fête du port",
    dateStart: "2026-11-13 00:00:00.000Z",
    dateEnd: "2026-11-17 00:00:00.000Z",
  },
  {
    id: "evt2",
    name: "Repas de quartier",
    dateStart: "2026-11-20 00:00:00.000Z",
    dateEnd: "2026-11-21 00:00:00.000Z",
  },
];

const OPEN_POLICY: BorrowerLoanPolicy = {
  canEditStartDate: true,
  canEditEndDate: true,
  canEditItems: true,
  canEditNotes: true,
  canEditEvent: true,
  canCancel: true,
  canEditAny: true,
};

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

function interceptUpdate(fake: FakePocketBase, loan: BorrowerSpaceLoan) {
  const calls: Array<Record<string, unknown>> = [];
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    if (path !== BORROWER_LOAN_UPDATE_ROUTE) {
      throw new Error(`route inattendue : ${path}`);
    }
    const body = (options?.body ?? {}) as Record<string, unknown>;
    calls.push(body);
    return {
      ...loan,
      eventId: typeof body.eventId === "string" ? body.eventId : loan.eventId,
    } as never;
  });
  return calls;
}

function mountEdit(
  loan: BorrowerSpaceLoan,
  options: {
    policy?: BorrowerLoanPolicy;
    events?: BorrowerSpaceEvent[];
    onSaved?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  } = {},
): HTMLElement {
  return mountSvelte(BorrowerLoanEditForm, {
    loan,
    policy: options.policy ?? OPEN_POLICY,
    events: options.events ?? [],
    onSaved: options.onSaved ?? vi.fn(),
  });
}

function eventSelect(target: HTMLElement): HTMLSelectElement {
  const select = target.querySelector<HTMLSelectElement>(
    '[data-role="borrower-edit-event"]',
  );
  if (!select) throw new Error("Sélecteur d'événement introuvable");
  return select;
}

function submitEdit(target: HTMLElement): void {
  const form = target.querySelector<HTMLFormElement>(
    '[data-role="borrower-edit-form"]',
  );
  if (!form) throw new Error("Formulaire d'édition introuvable");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
}

function saveButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    '[data-action="borrower-edit-submit"]',
  );
  if (!button) throw new Error("Bouton d'enregistrement introuvable");
  return button;
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  presence.reset();
  signIn();
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  consoleError.mockRestore();
});

describe("BorrowerLoanEditForm — sélecteur d'événement lié", () => {
  it("alimenté par events, lien courant sélectionné avec son nom courant", () => {
    const loan = makeLoan({
      eventId: "evt1",
      eventName: "Ancien nom de l'événement",
    });
    const target = mountEdit(loan, { events: EVENTS });
    const select = eventSelect(target);

    expect(select.value).toBe("evt1");
    expect(
      Array.from(select.options).map((option) => ({
        value: option.value,
        label: option.textContent?.trim(),
      })),
    ).toEqual([
      { value: "", label: "Aucun événement" },
      { value: "evt1", label: "Fête du port" },
      { value: "evt2", label: "Repas de quartier" },
    ]);
  });

  it("lien courant hors events : option conservée avec le snapshot loan.eventName", () => {
    const loan = makeLoan({
      eventId: "evt-passe",
      eventName: "Événement passé",
    });
    const target = mountEdit(loan, { events: EVENTS });
    const select = eventSelect(target);

    expect(select.value).toBe("evt-passe");
    const kept = Array.from(select.options).find(
      (option) => option.value === "evt-passe",
    );
    expect(kept?.textContent?.trim()).toBe("Événement passé");
    // Les événements liables restent proposés à côté.
    expect(select.options).toHaveLength(4);
  });

  it("lien courant hors events sans nom snapshot : libellé de repli « Événement lié »", () => {
    const loan = makeLoan({ eventId: "evt-passe", eventName: "" });
    const target = mountEdit(loan, { events: EVENTS });
    const select = eventSelect(target);

    expect(select.value).toBe("evt-passe");
    const kept = Array.from(select.options).find(
      (option) => option.value === "evt-passe",
    );
    expect(kept?.textContent?.trim()).toBe("Événement lié");
  });

  it("option « Aucun événement » : détachement, payload eventId vide seul", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ eventId: "evt1", eventName: "Fête du port" });
    const calls = interceptUpdate(fake, loan);
    const onSaved = vi.fn();
    const target = mountEdit(loan, { events: EVENTS, onSaved });

    expect(saveButton(target).disabled).toBe(true);
    setSelectValue(eventSelect(target), "");
    expect(saveButton(target).disabled).toBe(false);
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé après détachement",
      1000,
      flushSync,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      loanId: loan.id,
      eventId: "",
    });
    expect(calls[0]).not.toHaveProperty("startDate");
    expect(calls[0]).not.toHaveProperty("endDate");
    expect(calls[0]).not.toHaveProperty("materiels");
    expect(calls[0]).not.toHaveProperty("notes");
  });

  it("changement d'événement : seul eventId est envoyé", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ eventId: "evt1", eventName: "Fête du port" });
    const calls = interceptUpdate(fake, loan);
    const onSaved = vi.fn();
    const target = mountEdit(loan, { events: EVENTS, onSaved });

    setSelectValue(eventSelect(target), "evt2");
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé après changement d'événement",
      1000,
      flushSync,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      loanId: loan.id,
      eventId: "evt2",
    });
    expect(calls[0]).not.toHaveProperty("notes");
    expect(calls[0]).not.toHaveProperty("startDate");
    expect(calls[0]).not.toHaveProperty("endDate");
    expect(calls[0]).not.toHaveProperty("materiels");
  });

  it("eventId inchangé : un autre champ modifié part sans eventId", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({ eventId: "evt1", eventName: "Fête du port" });
    const calls = interceptUpdate(fake, loan);
    const onSaved = vi.fn();
    const target = mountEdit(loan, { events: EVENTS, onSaved });

    const notes = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-edit-notes"]',
    );
    if (!notes) throw new Error("Champ note introuvable");
    setInputValue(notes, "Note modifiée");
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé après édition",
      1000,
      flushSync,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      loanId: loan.id,
      notes: "Note modifiée",
    });
    expect(calls[0]).not.toHaveProperty("eventId");
  });

  it("désactivé hors policy.canEditEvent", async () => {
    const fake = currentFakePb();
    // `accepted` le jour de début : canEditEvent faux, fin et matériels éditables.
    const loan = makeLoan({
      status: "accepted",
      startDate: "2026-11-12 00:00:00.000Z",
      endDate: "2026-11-16 00:00:00.000Z",
      eventId: "evt1",
      eventName: "Fête du port",
    });
    const policy = getBorrowerLoanPolicy(loan, "active", NOW);
    expect(policy.canEditEvent).toBe(false);
    expect(policy.canEditAny).toBe(true);

    const calls = interceptUpdate(fake, loan);
    const onSaved = vi.fn();
    const target = mountEdit(loan, { policy, events: EVENTS, onSaved });
    const select = eventSelect(target);

    expect(select.disabled).toBe(true);
    expect(select.value).toBe("evt1");

    const end = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-edit-end"]',
    );
    if (!end) throw new Error("Champ date de fin introuvable");
    setInputValue(end, "2026-11-18");
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé après édition de la date de fin",
      1000,
      flushSync,
    );
    expect(calls[0]).toMatchObject({ endDate: "2026-11-18" });
    expect(calls[0]).not.toHaveProperty("eventId");
  });
});
