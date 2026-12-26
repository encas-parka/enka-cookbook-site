/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerLoanRequestForm — contrat de données du formulaire de Demande
 * d'emprunt (Espace emprunteur).
 *
 * Contrats observables :
 *  - bornes UI : une quantité sélectionnée au-delà de `available` bloque la
 *    soumission avant tout appel de création ;
 *  - refus serveur : le message métier du serveur (400/403) est affiché inline
 *    et en toast, le succès n'est pas notifié ;
 *  - succès : la demande part sur l'endpoint collection `materiel_loan` en
 *    `asked`, sans aucun champ événement, avec `requestKey: null` et les
 *    items/notes attendus, puis `onCreated` est appelé ;
 *  - garde d'écriture hors ligne : `allowWrite()` refuse le geste avant tout
 *    appel réseau.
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
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import { toastStub } from "$lib/test/toast-stub";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import {
  BORROWER_LOAN_COLLECTION,
  type BorrowerSpaceCatalogueItem,
  type BorrowerSpaceEvent,
  type BorrowerSpaceLoan,
} from "$lib/services/pb-borrowers-space";
import BorrowerLoanRequestForm from "../BorrowerLoanRequestForm.svelte";

const TEAM_ID = "t123team0000001";
const USER_ID = "t12user00000001";

const CATALOGUE: BorrowerSpaceCatalogueItem[] = [
  { id: "mat1", name: "Ballon", available: 2 },
  { id: "mat2", name: "Tente", available: 1 },
];

const EVENTS: BorrowerSpaceEvent[] = [
  {
    id: "evt1",
    name: "Fête du port",
    dateStart: "2099-01-09 00:00:00.000Z",
    dateEnd: "2099-01-11 00:00:00.000Z",
  },
  {
    id: "evt2",
    name: "Repas de quartier",
    dateStart: "2099-02-01 00:00:00.000Z",
    dateEnd: "",
  },
];

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

function interceptCreate(fake: FakePocketBase) {
  const calls: Array<{
    collection: string;
    data: Record<string, unknown>;
    options?: unknown;
  }> = [];
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const collection = original(name);
    if (name === BORROWER_LOAN_COLLECTION) {
      const originalCreate = collection.create.bind(collection);
      collection.create = (async (
        data: Record<string, unknown>,
        options?: unknown,
      ) => {
        calls.push({ collection: name, data, options });
        return originalCreate(data);
      }) as typeof collection.create;
    }
    return collection;
  });
  return calls;
}

function mountForm(
  options: {
    events?: BorrowerSpaceEvent[];
    catalogue?: BorrowerSpaceCatalogueItem[] | null;
    onPeriodChange?: (startDate: string, endDate: string) => void;
    onCreated?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  } = {},
): HTMLElement {
  return mountSvelte(BorrowerLoanRequestForm, {
    teamId: TEAM_ID,
    events: options.events ?? [],
    catalogue: options.catalogue === undefined ? CATALOGUE : options.catalogue,
    onPeriodChange: options.onPeriodChange ?? vi.fn(),
    onCreated: options.onCreated ?? vi.fn(),
  });
}

function eventSelect(target: HTMLElement): HTMLSelectElement {
  const select = target.querySelector<HTMLSelectElement>(
    '[data-role="borrower-request-event"]',
  );
  if (!select) throw new Error("Sélecteur d'événement introuvable");
  return select;
}

function dateInput(
  target: HTMLElement,
  role: "start" | "end",
): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `[data-role="borrower-request-${role}"]`,
  );
  if (!input) throw new Error(`Champ date ${role} introuvable`);
  return input;
}

function setPeriod(
  target: HTMLElement,
  startDate: string,
  endDate: string,
): void {
  setInputValue(dateInput(target, "start"), startDate);
  setInputValue(dateInput(target, "end"), endDate);
}

function quantityInput(
  target: HTMLElement,
  materielId: string,
): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `[data-role="borrower-catalogue-item"][data-materiel-id="${materielId}"] [data-role="borrower-catalogue-quantity"]`,
  );
  if (!input) throw new Error(`Champ quantité ${materielId} introuvable`);
  return input;
}

function submitForm(target: HTMLElement): void {
  const form = target.querySelector<HTMLFormElement>(
    '[data-role="borrower-request-form"]',
  );
  if (!form) throw new Error("Formulaire de demande introuvable");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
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

describe("BorrowerLoanRequestForm — état du bouton d'envoi", () => {
  it("désactivé tant que période, catalogue ou quantité ne sont pas valides, actif quand ils le sont", () => {
    const target = mountForm();
    const submit = () =>
      target.querySelector<HTMLButtonElement>(
        '[data-action="borrower-request-submit"]',
      )!;

    expect(submit().disabled).toBe(true);

    setPeriod(target, "2099-01-10", "2099-01-12");
    expect(submit().disabled).toBe(true);

    setInputValue(quantityInput(target, "mat1"), "1");
    expect(submit().disabled).toBe(false);

    setInputValue(quantityInput(target, "mat1"), "3");
    expect(submit().disabled).toBe(true);

    setInputValue(quantityInput(target, "mat1"), "0");
    expect(submit().disabled).toBe(true);
  });
});

describe("BorrowerLoanRequestForm — bornes UI", () => {
  it("une quantité au-delà de available bloque la soumission avant tout appel", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "3");
    submitForm(target);

    // Observation bornée d'une absence : 3 ticks bornent la validation sans appel.
    await waitForTick(3);
    expect(calls).toEqual([]);
    expect(onCreated).not.toHaveBeenCalled();
    const error = target.querySelector('[data-role="borrower-request-error"]');
    expect(error).not.toBeNull();
    expect(error?.textContent?.trim().length).toBeGreaterThan(0);
    expect(calls).toEqual([]);
  });

  it("une période inversée masque la disponibilité et ne soumet pas", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);

    const target = mountForm();
    setPeriod(target, "2099-01-12", "2099-01-10");
    // Période invalide : la disponibilité est masquée, aucune saisie possible.
    expect(
      target.querySelector('[data-role="borrower-catalogue-item"]'),
    ).toBeNull();
    submitForm(target);

    // Observation bornée d'une absence : 3 ticks bornent le refus de période.
    await waitForTick(3);
    expect(calls).toEqual([]);
    expect(
      target.querySelector('[data-role="borrower-request-error"]'),
    ).not.toBeNull();
  });

  it("sans matériel sélectionné, aucune demande n'est envoyée", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);

    const target = mountForm();
    setPeriod(target, "2099-01-10", "2099-01-12");
    submitForm(target);

    // Observation bornée d'une absence : 3 ticks bornent le refus sans matériel.
    await waitForTick(3);
    expect(calls).toEqual([]);
    expect(
      target.querySelector('[data-role="borrower-request-error"]'),
    ).not.toBeNull();
  });

  it("une note de plus de 500 caractères bloque la soumission", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "1");
    const notes = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-request-notes"]',
    );
    if (!notes) throw new Error("Champ note introuvable");
    setInputValue(notes, "a".repeat(501));
    submitForm(target);

    // Observation bornée d'une absence : 3 ticks bornent le refus de note.
    await waitForTick(3);
    expect(calls).toEqual([]);
    expect(onCreated).not.toHaveBeenCalled();
    expect(
      target.querySelector('[data-role="borrower-request-error"]'),
    ).not.toBeNull();
  });
});

describe("BorrowerLoanRequestForm — refus serveur", () => {
  it("affiche le message métier serveur et ne signale pas de succès", async () => {
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    const serverMessage =
      "Quantité demandée supérieure au stock disponible pour Ballon.";
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const collection = original(name);
      if (name === BORROWER_LOAN_COLLECTION) {
        collection.create = (async () => {
          throw Object.assign(new Error("Bad Request"), {
            status: 400,
            response: { code: 400, message: serverMessage, data: {} },
          });
        }) as typeof collection.create;
      }
      return collection;
    });
    const onCreated = vi.fn();

    const target = mountForm({ onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "2");
    submitForm(target);

    await waitForCondition(
      () =>
        target.querySelector('[data-role="borrower-request-error"]') !== null,
      "message de refus serveur affiché",
      1000,
      flushSync,
    );
    const error = target.querySelector('[data-role="borrower-request-error"]');
    expect(error?.textContent).toContain(serverMessage);
    expect(toastStub.error).toHaveBeenCalledWith(serverMessage);
    expect(onCreated).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
  });
});

describe("BorrowerLoanRequestForm — succès", () => {
  it("dépose un prêt asked sans événement, notes et items exacts, puis notifie onCreated", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "2");
    setInputValue(quantityInput(target, "mat2"), "1");
    const notes = target.querySelector<HTMLTextAreaElement>(
      '[data-role="borrower-request-notes"]',
    );
    if (!notes) throw new Error("Champ note introuvable");
    setInputValue(notes, "  Merci pour le prêt  ");
    submitForm(target);

    await waitForCondition(
      () => onCreated.mock.calls.length > 0,
      "onCreated appelé après succès",
      1000,
      flushSync,
    );

    expect(calls).toEqual([
      {
        collection: BORROWER_LOAN_COLLECTION,
        data: {
          ownerId: TEAM_ID,
          status: "asked",
          startDate: "2099-01-10",
          endDate: "2099-01-12",
          materiels: [
            { materielId: "mat1", quantity: 2 },
            { materielId: "mat2", quantity: 1 },
          ],
          notes: "Merci pour le prêt",
        },
        options: { requestKey: null },
      },
    ]);
    expect(JSON.stringify(calls[0]?.data)).not.toContain("event");
    expect(calls[0]?.data).not.toHaveProperty("eventId");
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated.mock.calls[0]?.[0]).toMatchObject({ status: "asked" });
    expect(toastStub.success).toHaveBeenCalled();
  });
});

describe("BorrowerLoanRequestForm — sélecteur d'événement lié", () => {
  it("borné à events, défaut aucun événement, libellé Événement lié, sans required natif", () => {
    const target = mountForm({ events: EVENTS });
    const select = eventSelect(target);

    expect(select.value).toBe("");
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
    expect(select.hasAttribute("required")).toBe(false);
    expect(select.closest("label")?.textContent).toContain("Événement lié");
  });

  it("événement choisi : eventId envoyé dans le payload de création", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ events: EVENTS, onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "1");
    setSelectValue(eventSelect(target), "evt2");
    submitForm(target);

    await waitForCondition(
      () => onCreated.mock.calls.length > 0,
      "onCreated appelé après succès",
      1000,
      flushSync,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.data).toMatchObject({ eventId: "evt2" });
  });

  it("défaut aucun événement : eventId omis du payload", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ events: EVENTS, onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "1");
    submitForm(target);

    await waitForCondition(
      () => onCreated.mock.calls.length > 0,
      "onCreated appelé après succès",
      1000,
      flushSync,
    );
    expect(calls[0]?.data).not.toHaveProperty("eventId");
  });
});

describe("BorrowerLoanRequestForm — garde d'écriture hors ligne", () => {
  it("refuse le geste hors ligne avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const calls = interceptCreate(fake);
    const onCreated = vi.fn();

    const target = mountForm({ onCreated });
    setPeriod(target, "2099-01-10", "2099-01-12");
    setInputValue(quantityInput(target, "mat1"), "1");
    presence.recordNetwork(false);
    flushSync();
    submitForm(target);

    // Observation bornée d'une absence : 3 ticks bornent la garde hors ligne.
    await waitForTick(3);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(calls).toEqual([]);
    expect(onCreated).not.toHaveBeenCalled();
  });
});
