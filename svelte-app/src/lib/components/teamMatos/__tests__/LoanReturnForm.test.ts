/**
 * @vitest-environment happy-dom
 */

/**
 * LoanReturnForm — la phase Retourné fige la fiche (docs/svelte-app-testing.md).
 *
 * Contrat : un prêt en phase Retourné — `returned`, `archived`, ou `accepted`
 * portant `returnedAt` — affiche l'état enregistré (pertes/casses historiques,
 * date et notes de retour) sans aucun geste de déclaration : ni guide, ni
 * toggles « Un problème » / « Ok », ni zone de notes éditable. Un prêt encore
 * en cours reste, lui, déclarable.
 *
 * Seam : vrai composant, vraies règles de cycle de vie ; sont doublés le store
 * matériel (types d'items), l'état global, les toasts et la garde d'écriture.
 */

vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: {
    getMaterielById: vi.fn(() => undefined),
    loans: [],
  },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isDesktop: true },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: vi.fn(() => true),
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import { getLoanPhase } from "$lib/utils/loan-lifecycle";
import { addCalendarDays, todayInputDate } from "$lib/utils/date-helpers";
import LoanReturnForm from "../loan/LoanReturnForm.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";

const TODAY = todayInputDate();
const YESTERDAY = addCalendarDays(TODAY, -1);
const TOMORROW = addCalendarDays(TODAY, 1);
const RETURN_NOTES = "Deux verres sont revenus fêlés.";

function makeLoan(
  overrides: Partial<EnrichedMaterielLoan> = {},
): EnrichedMaterielLoan {
  return {
    id: "loan-returned",
    created: "2026-01-01 10:00:00.000Z",
    updated: "2026-01-01 10:00:00.000Z",
    borrowerUser: null,
    eventId: null,
    eventName: null,
    startDate: YESTERDAY,
    endDate: TODAY,
    expectedReturnDate: null,
    status: "returned",
    createdBy: null,
    responsibleId: "user-1",
    responsibleName: "Alice",
    ownerId: "team-1",
    ownerName: "Team",
    materiels: null,
    materielItems: [
      {
        materielId: "m1",
        materielName: "Verres",
        quantity: 3,
        lostQuantity: 1,
        brokenQuantity: 1,
      },
      { materielId: "m2", materielName: "Assiettes", quantity: 2 },
    ],
    notes: null,
    completedAt: null,
    returnedAt: `${TODAY}T09:00:00.000Z`,
    returnNotes: RETURN_NOTES,
    ...overrides,
  };
}

function mountForm(loan: EnrichedMaterielLoan): HTMLElement {
  return mountSvelte(LoanReturnForm, { loan });
}

/** Fiche figée : aucun geste de déclaration, seulement l'état enregistré. */
function expectReadOnly(target: HTMLElement): void {
  expect(getByText(target, ".font-bold", "Retourné")).toBeTruthy();
  expect(queryByText(target, "button", "Un problème")).toBeNull();
  expect(queryByText(target, "button", "Ok ×3")).toBeNull();
  expect(queryByText(target, "button", "tout est ok")).toBeNull();
  expect(queryByText(target, "button", "Emprunt non effectué")).toBeNull();
  expect(target.querySelector("textarea")).toBeNull();
  expect(target.textContent).not.toContain("Vérifiez chaque matériel");
  expect(target.textContent).not.toContain("à déclarer");
}

describe("LoanReturnForm — phase Retourné", () => {
  afterEach(() => cleanupSvelte());

  it.each(["returned", "archived"] as const)(
    "`%s` : état enregistré en lecture seule, sans geste de déclaration",
    (status) => {
      const loan = makeLoan({ status });
      const target = mountForm(loan);

      expectReadOnly(target);
      expect(target.textContent).toContain(
        `Le ${new Date(loan.returnedAt as string).toLocaleDateString("fr-FR")}`,
      );
      // Les quantités historiques restent celles du retour enregistré.
      expect(getByText(target, ".badge", "Manquant : 1")).toBeTruthy();
      expect(getByText(target, ".badge", "À réparer : 1")).toBeTruthy();
      expect(getByText(target, ".badge", "OK : 1")).toBeTruthy();
      expect(getByText(target, ".badge", "OK : 2")).toBeTruthy();
      expect(getByText(target, "p", RETURN_NOTES)).toBeTruthy();
    },
  );

  it("`accepted` portant `returnedAt` : la phase, pas le statut, décide", () => {
    const loan = makeLoan({ status: "accepted" });
    expect(getLoanPhase(loan)).toBe("returned");

    expectReadOnly(mountForm(loan));
  });

  it("en cours (sans retour) : la déclaration reste ouverte", () => {
    const target = mountForm(
      makeLoan({
        status: "accepted",
        startDate: YESTERDAY,
        endDate: TOMORROW,
        returnedAt: null,
        returnNotes: null,
      }),
    );

    expect(queryByText(target, ".font-bold", "Retourné")).toBeNull();
    expect(target.textContent).toContain("Vérifiez chaque matériel");
    expect(getByText(target, "button", "Un problème")).toBeTruthy();
    expect(getByText(target, "button", "Ok ×3")).toBeTruthy();
    expect(target.querySelector("textarea")).toBeTruthy();
    expect(queryByText(target, ".badge", "Manquant : 1")).toBeNull();

    // L'annonce est ouverte dès après le jour de début, pas seulement une fois échu.
    expect(target.textContent).toContain("Retour annoncé");
    expect(getByText(target, "button", "Annoncer le retour")).toBeTruthy();
    expect(target.querySelector('input[type="date"]')).toBeTruthy();
  });
});
