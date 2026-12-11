/**
 * @vitest-environment happy-dom
 */

/**
 * AddMaterielNeedsModal — une liste fusionnée pour créer le besoin et réserver
 * le stock des équipes (docs/svelte-app-testing.md).
 *
 * Seam : vraie modale + vrais EventMaterielStore/MaterielStore + stub-pb.
 * Les contrats épinglés sont les écritures : création to_find, prêt accepted
 * avec sa projection, confirmation avant toute réduction, annulation d'un prêt
 * vidé, et garde du header qui porte des allocations.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  const { makeEvent } = await import("$lib/stores/__tests__/harness/fixtures");
  return mockEventsStoreModule({
    getEventById: () =>
      makeEvent({
        name: "T12 Harness Event",
        dateStart: "2026-12-19",
        dateEnd: "2026-12-20",
      }),
  });
});

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [{ id: "t12team00000001", name: "Team One" }],
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeEventMaterielRecord,
  makeLoanRecord,
  makeMaterielRecord,
  TEST_EM_ALLOC2_ID,
  TEST_EM_ALLOC_ID,
  TEST_EM_HEADER2_ID,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { pb } from "$lib/db-sync/pb-sync";
import AddMaterielNeedsModal from "../AddMaterielNeedsModal.svelte";
import {
  cleanupSvelte,
  getByText,
  mountSvelte,
  queryByText,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import {
  modalDialog,
  expectModalClosed,
  pressEscape,
} from "$lib/test/__tests__/modal-harness";
import { bindableProps } from "$lib/test/bindable-props.svelte";

const MATERIEL_NAME = "Gastro 1/1 (10cm)";
const USER_ID = "testuser12345678";

async function resetState() {
  await resetTestState({ stores: [materielStore, eventMaterielStore] });
}

async function seedAndInit(
  options: {
    quantity?: number;
    loans?: ReturnType<typeof makeLoanRecord>[];
    items?: ReturnType<typeof makeEventMaterielRecord>[];
  } = {},
) {
  currentFakePb().seed("materiel", [
    makeMaterielRecord({
      name: MATERIEL_NAME,
      type: "cooking",
      quantity: options.quantity ?? 8,
    }),
  ]);
  currentFakePb().seed("materiel_loan", options.loans ?? []);
  currentFakePb().seed("event_materiel", options.items ?? []);
  await materielStore.initialize();
  await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
  await waitForTick(5);
}

function mountModal(): { target: HTMLElement } {
  const holder = bindableProps({
    isOpen: true,
    onClose: () => {},
    eventId: TEST_EVENT_ID,
  });
  holder.onClose = () => {
    holder.isOpen = false;
  };
  const target = mountSvelte(AddMaterielNeedsModal, holder as never);
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return { target };
}

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Rechercher du matériel"]',
  );
  if (!input) throw new Error("Champ de recherche introuvable");
  return input;
}

function rowFor(target: HTMLElement, name: string): HTMLElement {
  const row = Array.from(
    target.querySelectorAll<HTMLElement>("[data-line-id]"),
  ).find(
    (el) =>
      el.querySelector("span")?.textContent?.trim() === name ||
      el.querySelector<HTMLInputElement>('input[aria-label="Nom du besoin"]')
        ?.value === name,
  );
  if (!row) throw new Error(`Ligne « ${name} » introuvable`);
  return row;
}

function needInput(target: HTMLElement, name: string): HTMLInputElement {
  const input = rowFor(target, name).querySelector<HTMLInputElement>(
    'input[aria-label="Quantité"]',
  );
  if (!input) throw new Error(`Stepper besoin de « ${name} » introuvable`);
  return input;
}

function reserveInput(row: HTMLElement): HTMLInputElement {
  const input = row.querySelector<HTMLInputElement>(
    'input[aria-label="Réservation chez Team One"]',
  );
  if (!input) throw new Error("Stepper de réservation introuvable");
  return input;
}

function segmentButton(target: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    target.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"),
  ).find((el) => el.textContent?.trim() === label);
  if (!button) throw new Error(`Segment « ${label} » introuvable`);
  return button;
}

function typeSelect(row: HTMLElement): HTMLSelectElement {
  const select = row.querySelector<HTMLSelectElement>(
    'select[aria-label="Type"]',
  );
  if (!select) throw new Error("Select de type introuvable");
  return select;
}

function saveConfirmDialog(target: HTMLElement): HTMLElement {
  const dialog = Array.from(
    target.querySelectorAll<HTMLElement>('[role="dialog"]'),
  ).find(
    (el) =>
      el.textContent?.includes("Nouvelles réservations") ||
      el.textContent?.includes("Modifications de réservations existantes"),
  );
  if (!dialog)
    throw new Error("La confirmation d'enregistrement ne s'est pas ouverte");
  return dialog;
}

function confirmDialog(target: HTMLElement): HTMLElement {
  return saveConfirmDialog(target);
}

function serverLoanItems(record: Record<string, unknown>): unknown[] {
  const raw = record.materiels;
  if (typeof raw === "string") return JSON.parse(raw) as unknown[];
  return (raw as unknown[]) ?? [];
}

describe("AddMaterielNeedsModal — création de besoin personnalisé", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("Entrée sans correspondance crée une ligne custom, créée en to_find au submit", async () => {
    await seedAndInit();
    const { target } = mountModal();

    const search = searchInput(target);
    setInputValue(search, "Table de Picasso");
    search.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();

    expect(needInput(target, "Table de Picasso").value).toBe("1");
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.name === "Table de Picasso"),
      "le besoin personnalisé est écrit",
      100,
      flushSync,
    );
    const item = eventMaterielStore.items.find(
      (i) => i.name === "Table de Picasso",
    );
    expect(item?.quantity).toBe(1);
    expect(item?.status).toBe("to_find");
    expect(item?.type).toBe("other");
  });
});

describe("AddMaterielNeedsModal — réservation dans la même modale", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("cocher la réservation la place à min(besoin, dispo disponible)", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "12");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    checkbox.click();
    flushSync();

    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("8");
  });

  it("une réservation crée le besoin, un prêt accepted et sa projection", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "3");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    expect(dialog.textContent).toContain(
      "Nouvelles réservations — vous serez responsable",
    );
    expect(dialog.textContent).toContain(
      "Vous qui enregistrez serez responsable",
    );
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () =>
        materielStore.loans.length === 1 &&
        eventMaterielStore.items.some(
          (i) => i.loanId === materielStore.loans[0]?.id,
        ),
      "le prêt et sa projection sont écrits",
      100,
      flushSync,
    );
    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(loans[0].status).toBe("accepted");
    expect(loans[0].eventId).toBe(TEST_EVENT_ID);
    expect(loans[0].responsibleId).toBe(USER_ID);
    expect(loans[0].ownerId).toBe(TEST_TEAM_ID);
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 3,
      },
    ]);
    const need = eventMaterielStore.items.find(
      (i) => i.name === MATERIEL_NAME && !i.groupId,
    );
    expect(need?.status).toBe("to_find");
    const allocation = eventMaterielStore.items.find(
      (i) => i.loanId === loans[0].id,
    );
    expect(allocation?.groupId).toBeTruthy();
    expect(
      eventMaterielStore.items.some((i) => i.id === allocation?.groupId),
    ).toBe(true);
  });

  it("une baisse vs un prêt existant ouvre la confirmation ; annuler n'écrit rien", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain("3 → 1");
    getByText(dialog, "button", "Annuler").click();
    flushSync();

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 3,
      },
    ]);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(1);
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("un prêt vidé est annulé après confirmation", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ loans: [loan] });
    const { target } = mountModal();

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    checkbox.click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain("Prêt annulé chez Team One");
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => materielStore.getLoanById(loan.id)?.status === "canceled",
      "le prêt vidé est annulé",
      100,
      flushSync,
    );
  });

  it("un header qui porte des allocations n'est jamais supprimé à besoin 0", async () => {
    const deleteSpy = vi.spyOn(eventMaterielStore, "deleteItem");
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    await waitForTick(5);
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(eventMaterielStore.headers).toHaveLength(1);
    expect(eventMaterielStore.headers[0].id).toBe(TEST_EM_HEADER_ID);
    // Le besoin est plancher aux apports déjà enregistrés (2), jamais vidé.
    expect(eventMaterielStore.headers[0].quantity).toBe(2);
  });
});

describe("AddMaterielNeedsModal — création explicite et type", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("le bouton de création crée la ligne custom et y focus la quantité", async () => {
    await seedAndInit();
    const { target } = mountModal();

    setInputValue(searchInput(target), "Percolateur");
    getByText(target, "button", "Créer « Percolateur »").click();

    await waitForCondition(
      () =>
        Array.from(target.querySelectorAll<HTMLElement>("[data-line-id]")).some(
          (el) => el.dataset.lineId === "custom:percolateur",
        ),
      "la ligne custom est rendue",
      100,
      flushSync,
    );
    const input = needInput(target, "Percolateur");
    expect(input.value).toBe("1");
    await waitForCondition(
      () => document.activeElement === input,
      "le focus est porté sur la quantité de la nouvelle ligne",
      100,
      flushSync,
    );
  });

  it("le type choisi sur la ligne custom est celui écrit au submit", async () => {
    await seedAndInit();
    const { target } = mountModal();

    setInputValue(searchInput(target), "Passoire géante");
    getByText(target, "button", "Créer « Passoire géante »").click();
    flushSync();

    const row = rowFor(target, "Passoire géante");
    setSelectValue(typeSelect(row), "tools");
    expect(typeSelect(row).value).toBe("tools");

    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);
    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.name === "Passoire géante"),
      "le besoin typé est écrit",
      100,
      flushSync,
    );
    const item = eventMaterielStore.items.find(
      (i) => i.name === "Passoire géante",
    );
    expect(item?.type).toBe("tools");
    expect(item?.status).toBe("to_find");
  });
});

describe("AddMaterielNeedsModal — groupes et filtres", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("les lignes sont regroupées par type avec des en-têtes", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Tables pliantes",
          quantity: 2,
          type: "other",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Casserole spéciale",
          quantity: 1,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    expect(target.textContent).toContain("Cuisine");
    expect(target.textContent).toContain("Autre");
    expect(rowFor(target, "Tables pliantes")).toBeTruthy();
    expect(rowFor(target, "Casserole spéciale")).toBeTruthy();
  });

  it("le segment Déclaré et le filtre team masquent les bonnes lignes", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Besoin déclaré",
          quantity: 2,
          type: "other",
        }),
      ],
    });
    const { target } = mountModal();

    // La ligne catalogue a une source team, mais aucun besoin déclaré.
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    segmentButton(target, "Besoins Déclarés").click();
    flushSync();

    expect(rowFor(target, "Besoin déclaré")).toBeTruthy();
    expect(queryByText(target, "span", MATERIEL_NAME)).toBeNull();

    segmentButton(target, "Tout").click();
    flushSync();
    const teamSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Filtrer par équipe"]',
    )!;
    setSelectValue(teamSelect, TEST_TEAM_ID);

    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    expect(queryByText(target, "span", "Besoin déclaré")).toBeNull();
  });
});

describe("AddMaterielNeedsModal — prêts annulés, confirmation et responsable", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("un prêt canceled seul est ignoré : source libre, nouvelle réservation créée", async () => {
    const canceled = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "canceled",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [canceled] });
    const { target } = mountModal();

    const row = rowFor(target, MATERIEL_NAME);
    expect(row.textContent).not.toContain("Team One: 3");
    // La sous-ligne apparaît dès qu'un besoin est saisi (baseline à 0).
    setInputValue(needInput(target, MATERIEL_NAME), "2");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(checkbox.checked).toBe(false);

    checkbox.click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(2);
    expect(loans.find((loan) => loan.id === canceled.id)?.status).toBe(
      "canceled",
    );
    const created = loans.find((loan) => loan.id !== canceled.id);
    expect(created?.status).toBe("accepted");
    expect(created?.responsibleId).toBe(USER_ID);
  });

  it("un prêt refused seul est également ignoré", async () => {
    const refused = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "refused",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [refused] });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(checkbox.checked).toBe(false);
  });

  it("canceled + actif : la baseline et l'éditabilité viennent de l'actif", async () => {
    const canceled = makeLoanRecord({
      id: "t12loan00000002",
      eventId: TEST_EVENT_ID,
      status: "canceled",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 5,
        },
      ],
    });
    const active = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: "otheruser12345678",
      responsibleName: "Ancien responsable",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [canceled, active],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Responsable : Ancien responsable",
    );
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "3");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    expect(dialog.textContent).toContain("responsable inchangé");
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    const loans = await pb.collection("materiel_loan").getFullList();
    const updated = loans.find((loan) => loan.id === active.id);
    expect(updated?.responsibleId).toBe("otheruser12345678");
    expect(updated?.responsibleName).toBe("Ancien responsable");
    expect(serverLoanItems(updated!).length).toBe(1);
    expect(loans.find((loan) => loan.id === canceled.id)?.status).toBe(
      "canceled",
    );
  });

  it("un prêt retourné figé reste verrouillé (non-régression)", async () => {
    const returned = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "completed",
      returnedAt: "2026-12-18T09:00:00.000Z",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [returned] });
    const { target } = mountModal();

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(true);
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("2");
  });

  it("annuler la confirmation de création ne produit aucune écriture", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    getByText(dialog, "button", "Annuler").click();
    flushSync();

    expect(await pb.collection("materiel_loan").getFullList()).toHaveLength(0);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("annulation du prêt pendant l'ouverture : la team repart à baseline 0 décochée", async () => {
    const active = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [active] });
    const { target } = mountModal();

    // Besoin > 0 : la sous-ligne reste visible après l'annulation (baseline 0).
    setInputValue(needInput(target, MATERIEL_NAME), "2");
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    await materielStore.cancelLoan(active.id);
    await waitForCondition(
      () =>
        materielStore.getLoanById(active.id)?.status === "canceled" &&
        rowFor(target, MATERIEL_NAME).querySelector<HTMLInputElement>(
          'input[aria-label="Réserver chez Team One"]',
        )?.checked === false,
      "la sélection est réinitialisée après annulation",
      100,
      flushSync,
    );

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(rowFor(target, MATERIEL_NAME).textContent).not.toContain(
      "Team One: 2",
    );
  });
});

describe("AddMaterielNeedsModal — apports, hints et Échap", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("badges Ok / À vérifier = totaux tous apports ; Réservé par = détail étranger", async () => {
    const myLoan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [myLoan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          who: "Jean",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC2_ID,
          name: MATERIEL_NAME,
          quantity: 1,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "to_check",
          who: "Marie",
        }),
        makeEventMaterielRecord({
          id: "t12evem00000006",
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: "foreignloan00001",
          fromTeamName: "Team Étrangère",
          who: "ghald",
        }),
        makeEventMaterielRecord({
          id: "t12evem00000007",
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
      ],
    });
    const { target } = mountModal();
    const row = rowFor(target, MATERIEL_NAME);

    // Même invariant que la card : Ok = tous les confirmés (manuel 2 +
    // étranger 3 + mon prêt 2), À vérifier = tous les to_check.
    expect(row.textContent).toContain("Ok ×7");
    expect(row.textContent).toContain("À vérifier ×1");
    expect(row.textContent).toContain("Réservé par Team Étrangère ×3");
    expect(row.textContent).not.toContain("Réservé par Team One");
    expect(
      row.querySelector('input[aria-label="Réserver chez Team Étrangère"]'),
    ).toBeNull();
    // Plancher = somme de tous les apports (2 + 1 + 3 + 2 = 8), hint arbitré.
    expect(row.textContent!.replace(/\s+/g, " ")).toContain(
      "Minimum 8 : retirez d'abord les apports depuis la liste pour supprimer ce besoin.",
    );
  });

  it("hints de réservation : modifiée avec avant→après, retirée à zéro", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Réservation modifiée à l'enregistrement (3 → 1)",
    );

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "0");
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Réservation retirée à l'enregistrement",
    );
  });

  it("Échap sur la confirmation ouverte ne ferme qu'elle ; second Échap ferme la modale", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "5");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    expect(() => saveConfirmDialog(target)).not.toThrow();

    pressEscape();
    expect(modalDialog(target)?.textContent).toContain("Ajouter du matériel");
    expect(() => saveConfirmDialog(target)).toThrow();
    expect(needInput(target, MATERIEL_NAME).value).toBe("5");

    pressEscape();
    await expectModalClosed(target);
  });
});
