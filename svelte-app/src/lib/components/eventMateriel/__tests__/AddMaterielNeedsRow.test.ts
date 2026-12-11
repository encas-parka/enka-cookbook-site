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
});
