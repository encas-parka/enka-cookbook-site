/**
 * @vitest-environment happy-dom
 */

/**
 * AddMaterielNeedsRow — le plafond de la réservation team est porté par la
 * ligne elle-même : la valeur remontée au parent ne dépasse jamais
 * min(besoin courant, dispoRelative), y compris pour une saisie tapée.
 *
 * Seam : vrai composant, callbacks espionnés, fixture de ligne locale.
 * Le parent (AddMaterielNeedsModal) garantit le même plafond — ce suite-ci
 * épingle le contrat d'émission de la ligne, indépendamment du parent.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import type {
  MaterielNeedLine,
  MaterielNeedSourceInput,
} from "$lib/utils/materiel-needs-lines";
import AddMaterielNeedsRow from "../AddMaterielNeedsRow.svelte";
import {
  cleanupSvelte,
  mountSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";

const SOURCE_KEY = "team-a::mat-a";

function makeLine(
  overrides: Partial<MaterielNeedSourceInput> = {},
): MaterielNeedLine {
  const source: MaterielNeedSourceInput = {
    teamId: "team-a",
    teamName: "Team One",
    materielId: "mat-a",
    materielName: "Gastro 1/1 (10cm)",
    type: "cooking",
    location: null,
    totalQty: 8,
    availableForPeriod: 2,
    reservedBaseline: 0,
    dispoRelative: 2,
    existingLoanId: null,
    loanEditable: true,
    responsibleName: null,
    ...overrides,
  };
  return {
    id: "catalog:gastro-1-1-10cm",
    name: "Gastro 1/1 (10cm)",
    type: "cooking",
    besoinInitial: 5,
    headerId: null,
    catalogName: "Gastro 1/1 (10cm)",
    sources: [source],
    confirmedTotalQty: 0,
    toCheckTotalQty: 0,
    foreignReservations: [],
  };
}

function mountRow(
  line: MaterielNeedLine,
  quantity: number,
  reservationQuantity: number,
) {
  const onReservationQuantityChange = vi.fn();
  const target = mountSvelte(AddMaterielNeedsRow, {
    line,
    name: line.name,
    quantity,
    reservations: {
      [SOURCE_KEY]: { checked: true, quantity: reservationQuantity },
    },
    onQuantityChange: vi.fn(),
    onReservationToggle: vi.fn(),
    onReservationQuantityChange,
  });
  return { target, onReservationQuantityChange };
}

function reserveInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Réservation chez Team One"]',
  );
  if (!input) throw new Error("Stepper de réservation introuvable");
  return input;
}

describe("AddMaterielNeedsRow — plafond de la réservation", () => {
  afterEach(() => cleanupSvelte());

  it("saisie tapée au-delà de la dispo relative : la valeur remontée est bornée à la dispo", () => {
    const { target, onReservationQuantityChange } = mountRow(makeLine(), 5, 2);

    setInputValue(reserveInput(target), "5");
    flushSync();

    expect(onReservationQuantityChange).toHaveBeenCalledWith(SOURCE_KEY, 2);
    expect(reserveInput(target).value).toBe("2");
  });

  it("saisie tapée au-delà du besoin : la valeur remontée est bornée au besoin", () => {
    const { target, onReservationQuantityChange } = mountRow(
      makeLine({ totalQty: 8, availableForPeriod: 8, dispoRelative: 8 }),
      2,
      1,
    );

    setInputValue(reserveInput(target), "5");
    flushSync();

    expect(onReservationQuantityChange).toHaveBeenCalledWith(SOURCE_KEY, 2);
  });

  it("le bouton + ne remonte jamais au-delà de min(besoin, dispo relative)", () => {
    const { target, onReservationQuantityChange } = mountRow(
      makeLine({ totalQty: 8, availableForPeriod: 8, dispoRelative: 8 }),
      2,
      2,
    );

    const plus = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Augmenter la réservation"]',
    )!;
    expect(plus.disabled).toBe(true);
    plus.click();
    flushSync();

    expect(onReservationQuantityChange).not.toHaveBeenCalled();
  });

  it("source compatible : réservable depuis la ligne du besoin générique", () => {
    const variantSource = makeLine({
      materielId: "mat-var",
      materielName: "Gamelle Inox 50L",
      availableForPeriod: 2,
      dispoRelative: 2,
    }).sources[0];
    const line: MaterielNeedLine = {
      ...makeLine(),
      id: "catalog:gamelle",
      name: "Gamelle",
      sources: [],
      compatibleSources: [variantSource],
    };
    const onReservationToggle = vi.fn();
    const target = mountSvelte(AddMaterielNeedsRow, {
      line,
      name: line.name,
      quantity: 2,
      reservations: {
        "team-a::mat-var": { checked: false, quantity: 0 },
      },
      onQuantityChange: vi.fn(),
      onReservationToggle,
      onReservationQuantityChange: vi.fn(),
    });

    const details = target.querySelector("details");
    if (details) details.open = true;
    const checkbox = target.querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox).not.toBeNull();
    expect(checkbox.disabled).toBe(false);
    checkbox.click();
    flushSync();

    expect(onReservationToggle).toHaveBeenCalledWith("team-a::mat-var", true);
  });

  it("prêt figé avec réservation de l'équipe : message « modification impossible » avant l'input désactivé", () => {
    const { target } = mountRow(
      makeLine({
        loanEditable: false,
        existingLoanId: "loan-1",
        reservedBaseline: 2,
        dispoRelative: 2,
      }),
      5,
      2,
    );

    const text = target.textContent ?? "";
    expect(text).toContain(
      "Modification de la réservation impossible pour un événement en cours",
    );
    expect(text).not.toContain("réservation existante, voir le prêt");
    const messageEl = Array.from(target.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Modification de la réservation impossible"),
    )!;
    const input = reserveInput(target);
    expect(
      messageEl.compareDocumentPosition(input) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(input.disabled).toBe(true);
  });

  it("prêt figé sans item réservé mais avec prêt d'équipe : même message de modification", () => {
    const { target } = mountRow(
      makeLine({
        loanEditable: false,
        existingLoanId: "loan-1",
        reservedBaseline: 0,
        availableForPeriod: 2,
        dispoRelative: 2,
      }),
      2,
      0,
    );

    expect(target.textContent ?? "").toContain(
      "Modification de la réservation impossible pour un événement en cours",
    );
  });

  it("source non éditable sans prêt d'équipe : « réservation impossible », sans modification", () => {
    const { target } = mountRow(
      makeLine({
        loanEditable: false,
        existingLoanId: null,
        reservedBaseline: 0,
      }),
      2,
      0,
    );

    const text = target.textContent ?? "";
    expect(text).toContain("Réservation impossible pour un événement en cours");
    expect(text).not.toContain("Modification de la réservation impossible");
  });
});
