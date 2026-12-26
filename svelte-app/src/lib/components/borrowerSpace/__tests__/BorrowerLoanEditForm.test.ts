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
  BORROWER_SPACE_ROUTE,
  type BorrowerSpaceEvent,
  type BorrowerSpaceLoan,
} from "$lib/services/pb-borrowers-space";
import {
  getBorrowerLoanPolicy,
  type BorrowerLoanPolicy,
} from "$lib/utils/borrower-loan-policy";
import BorrowerLoanEditForm from "../BorrowerLoanEditForm.svelte";

const USER_ID = "t12user00000001";
const TEAM_ID = "t123team0000001";
const NOW = new Date("2026-11-12T12:00:00");

interface CatalogueItem {
  id: string;
  name: string;
  available: number;
}

const DEFAULT_CATALOGUE: CatalogueItem[] = [
  { id: "mat1", name: "Ballon", available: 10 },
  { id: "mat2", name: "Tente", available: 10 },
];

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

function spaceResponse(catalogue: CatalogueItem[]) {
  return {
    status: "active",
    team: { id: TEAM_ID, name: "Les Copains" },
    settings: { allowBorrowerReturn: false },
    loans: [],
    events: [],
    catalogue,
    contactUrl: "",
  };
}

function interceptRoutes(
  fake: FakePocketBase,
  loan: BorrowerSpaceLoan,
  options: {
    catalogue?: CatalogueItem[];
    space?: (body: Record<string, unknown>, callIndex: number) => unknown;
  } = {},
) {
  const updateCalls: Array<Record<string, unknown>> = [];
  const spaceCalls: Array<Record<string, unknown>> = [];
  let spaceIndex = 0;
  vi.spyOn(fake, "send").mockImplementation(async (path, optionsArg) => {
    const body = (optionsArg?.body ?? {}) as Record<string, unknown>;
    if (path === BORROWER_SPACE_ROUTE) {
      spaceCalls.push(body);
      const callIndex = spaceIndex++;
      if (options.space) return options.space(body, callIndex) as never;
      return spaceResponse(options.catalogue ?? DEFAULT_CATALOGUE) as never;
    }
    if (path === BORROWER_LOAN_UPDATE_ROUTE) {
      updateCalls.push(body);
      return {
        ...loan,
        eventId: typeof body.eventId === "string" ? body.eventId : loan.eventId,
        notes: typeof body.notes === "string" ? body.notes : loan.notes,
      } as never;
    }
    throw new Error(`route inattendue : ${path}`);
  });
  return { updateCalls, spaceCalls };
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
    teamId: TEAM_ID,
    events: options.events ?? [],
    onSaved: options.onSaved ?? vi.fn(),
  });
}

function itemQuantity(
  target: HTMLElement,
  materielId: string,
): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `[data-role="borrower-edit-item"][data-materiel-id="${materielId}"] [data-role="borrower-edit-quantity"]`,
  );
  if (!input) throw new Error(`champ quantité introuvable pour ${materielId}`);
  return input;
}

function availableText(
  target: HTMLElement,
  role: "borrower-edit-item" | "borrower-edit-extra-item",
  materielId: string,
): string {
  return (
    target
      .querySelector(
        `[data-role="${role}"][data-materiel-id="${materielId}"] [data-role="borrower-edit-available"]`,
      )
      ?.textContent?.trim() ?? ""
  );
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
    const { updateCalls: calls } = interceptRoutes(fake, loan);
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
    const { updateCalls: calls } = interceptRoutes(fake, loan);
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
    const { updateCalls: calls } = interceptRoutes(fake, loan);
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

    const { updateCalls: calls } = interceptRoutes(fake, loan);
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

describe("BorrowerLoanEditForm — disponibilité sur période", () => {
  function singleItemLoan(quantity = 2): BorrowerSpaceLoan {
    return makeLoan({
      materiels: [
        {
          materielId: "mat1",
          materielName: "Ballon",
          quantity,
          lostQuantity: 0,
          brokenQuantity: 0,
        },
      ],
    });
  }

  function errorText(target: HTMLElement): string {
    return (
      target.querySelector('[data-role="borrower-edit-error"]')?.textContent ??
      ""
    );
  }

  it("quantité existante au-dessus de la disponibilité de la période : refus local, update non appelé, période du prêt et prêt exclu", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(1);
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      catalogue: [{ id: "mat1", name: "Ballon", available: 1 }],
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () => spaceCalls.length > 0,
      "catalogue chargé",
      1000,
      flushSync,
    );
    setInputValue(itemQuantity(target, "mat1"), "2");
    submitEdit(target);

    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "refus local affiché",
      1000,
      flushSync,
    );
    expect(errorText(target)).toContain("Ballon");
    expect(updateCalls).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(spaceCalls.length).toBeGreaterThanOrEqual(1);
    for (const body of spaceCalls) {
      expect(body).toMatchObject({
        startDate: "2026-11-14",
        endDate: "2026-11-16",
        excludeLoanId: loan.id,
      });
    }
  });

  it("matériel ajouté depuis le catalogue : borné par la disponibilité de la période, dépassement refusé, borne acceptée", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(2);
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      catalogue: [
        { id: "mat1", name: "Ballon", available: 10 },
        { id: "mat2", name: "Tente", available: 2 },
      ],
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () =>
        availableText(target, "borrower-edit-extra-item", "mat2") ===
        "Disponible : 2",
      "catalogue des ajouts chargé",
      1000,
      flushSync,
    );
    const extraInput = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-edit-extra-item"][data-materiel-id="mat2"] [data-role="borrower-edit-quantity"]',
    );
    if (!extraInput) throw new Error("Champ quantité d'ajout introuvable");
    expect(extraInput.getAttribute("max")).toBe("2");

    setInputValue(extraInput, "3");
    submitEdit(target);
    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "dépassement d'un ajout refusé",
      1000,
      flushSync,
    );
    expect(errorText(target)).toContain("Tente");
    expect(updateCalls).toEqual([]);

    setInputValue(extraInput, "2");
    submitEdit(target);
    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "ajout dans la borne accepté",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      materiels: [
        { materielId: "mat1", quantity: 2 },
        { materielId: "mat2", quantity: 2 },
      ],
    });
    expect(spaceCalls[0]).toMatchObject({
      startDate: "2026-11-14",
      endDate: "2026-11-16",
      excludeLoanId: loan.id,
    });
  });

  it("changement de date : recharge sur la nouvelle période avec le prêt exclu, dépassement refusé, borne acceptée", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(2);
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      space: (body) =>
        spaceResponse(
          body.endDate === "2026-11-20"
            ? [{ id: "mat1", name: "Ballon", available: 1 }]
            : [{ id: "mat1", name: "Ballon", available: 5 }],
        ),
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () =>
        availableText(target, "borrower-edit-item", "mat1") ===
        "Disponible : 5",
      "disponibilité initiale affichée",
      1000,
      flushSync,
    );

    const end = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-edit-end"]',
    );
    if (!end) throw new Error("Champ date de fin introuvable");
    setInputValue(end, "2026-11-20");

    await waitForCondition(
      () =>
        availableText(target, "borrower-edit-item", "mat1") ===
          "Disponible : 1" &&
        spaceCalls.some(
          (body) =>
            body.startDate === "2026-11-14" &&
            body.endDate === "2026-11-20" &&
            body.excludeLoanId === loan.id,
        ),
      "nouvelle disponibilité chargée",
      1000,
      flushSync,
    );

    submitEdit(target);
    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "dépassement sur la nouvelle période refusé",
      1000,
      flushSync,
    );
    expect(updateCalls).toEqual([]);

    setInputValue(itemQuantity(target, "mat1"), "1");
    submitEdit(target);
    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "édition dans la borne acceptée",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      endDate: "2026-11-20",
      materiels: [{ materielId: "mat1", quantity: 1 }],
    });
  });

  it("note seule : réussit même si le catalogue échoue, sans relecture de disponibilité", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(2);
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      space: () => {
        throw new Error("réseau indisponible");
      },
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });
    await waitForCondition(
      () => spaceCalls.length === 1,
      "lecture du catalogue tentée",
      1000,
      flushSync,
    );

    const notes = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-edit-notes"]',
    );
    if (!notes) throw new Error("Champ note introuvable");
    setInputValue(notes, "Note seule");
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      notes: "Note seule",
    });
    expect(updateCalls[0]).not.toHaveProperty("materiels");
    expect(updateCalls[0]).not.toHaveProperty("startDate");
    expect(updateCalls[0]).not.toHaveProperty("endDate");
    expect(spaceCalls).toHaveLength(1);
  });

  it("eventId seul : réussit même quand le catalogue est vide, sans relecture de disponibilité", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
      eventId: "evt1",
      eventName: "Fête du port",
    });
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      catalogue: [],
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { events: EVENTS, onSaved });
    await waitForCondition(
      () => spaceCalls.length === 1,
      "catalogue chargé",
      1000,
      flushSync,
    );

    setSelectValue(eventSelect(target), "evt2");
    submitEdit(target);

    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "onSaved appelé",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      eventId: "evt2",
    });
    expect(updateCalls[0]).not.toHaveProperty("materiels");
    expect(spaceCalls).toHaveLength(1);
  });

  it("item absent du catalogue de la période : refusé > 0 sur édition des items, retrait dans le même geste accepté ; max = disponibilité", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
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
    });
    const { updateCalls } = interceptRoutes(fake, loan, {
      catalogue: [{ id: "mat1", name: "Ballon", available: 4 }],
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () =>
        itemQuantity(target, "mat1").getAttribute("max") === "4" &&
        itemQuantity(target, "mat2").getAttribute("max") === "0",
      "disponibilités chargées",
      1000,
      flushSync,
    );
    expect(availableText(target, "borrower-edit-item", "mat1")).toBe(
      "Disponible : 4",
    );
    expect(availableText(target, "borrower-edit-item", "mat2")).toBe(
      "Disponible : 0",
    );

    setInputValue(itemQuantity(target, "mat1"), "3");
    submitEdit(target);
    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "item fantôme bloquant",
      1000,
      flushSync,
    );
    expect(errorText(target)).toContain("Tente");
    expect(updateCalls).toEqual([]);

    setInputValue(itemQuantity(target, "mat2"), "0");
    submitEdit(target);
    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "retrait accepté",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      materiels: [{ materielId: "mat1", quantity: 3 }],
    });
  });

  it("changement de dates seul : un item absent du catalogue bloque tant qu'il n'est pas retiré dans le geste", async () => {
    const fake = currentFakePb();
    const loan = makeLoan({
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
    });
    const { updateCalls } = interceptRoutes(fake, loan, {
      catalogue: [{ id: "mat1", name: "Ballon", available: 4 }],
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () => itemQuantity(target, "mat2").getAttribute("max") === "0",
      "disponibilité chargée",
      1000,
      flushSync,
    );

    const end = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-edit-end"]',
    );
    if (!end) throw new Error("Champ date de fin introuvable");
    setInputValue(end, "2026-11-18");
    submitEdit(target);

    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "item fantôme bloquant sur changement de dates",
      1000,
      flushSync,
    );
    expect(errorText(target)).toContain("Tente");
    expect(updateCalls).toEqual([]);

    setInputValue(itemQuantity(target, "mat2"), "0");
    submitEdit(target);
    await waitForCondition(
      () => onSaved.mock.calls.length > 0,
      "retrait et changement de dates acceptés",
      1000,
      flushSync,
    );
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toMatchObject({
      loanId: loan.id,
      endDate: "2026-11-18",
      materiels: [{ materielId: "mat1", quantity: 2 }],
    });
  });

  it("échec de lecture du catalogue sur édition d'items/dates : sauvegarde bloquée, aucun repli permissif", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(2);
    const { updateCalls } = interceptRoutes(fake, loan, {
      space: () => {
        throw new Error("réseau indisponible");
      },
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    setInputValue(itemQuantity(target, "mat1"), "3");
    submitEdit(target);

    await waitForCondition(
      () =>
        errorText(target).includes("Impossible de vérifier la disponibilité"),
      "blocage local affiché",
      1000,
      flushSync,
    );
    expect(updateCalls).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("revalidation à la soumission : la disponibilité fraîche fait foi sur la période du payload", async () => {
    const fake = currentFakePb();
    const loan = singleItemLoan(2);
    const { updateCalls, spaceCalls } = interceptRoutes(fake, loan, {
      space: (_body, callIndex) =>
        spaceResponse([
          {
            id: "mat1",
            name: "Ballon",
            available: callIndex === 0 ? 5 : 2,
          },
        ]),
    });
    const onSaved = vi.fn();
    const target = mountEdit(loan, { onSaved });

    await waitForCondition(
      () => itemQuantity(target, "mat1").getAttribute("max") === "5",
      "disponibilité initiale chargée",
      1000,
      flushSync,
    );
    setInputValue(itemQuantity(target, "mat1"), "3");
    submitEdit(target);

    await waitForCondition(
      () => errorText(target).includes("disponibilité"),
      "revalidation fraîche refusée",
      1000,
      flushSync,
    );
    expect(updateCalls).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(spaceCalls).toHaveLength(2);
    expect(spaceCalls[1]).toMatchObject({
      startDate: "2026-11-14",
      endDate: "2026-11-16",
      excludeLoanId: loan.id,
    });
  });
});
