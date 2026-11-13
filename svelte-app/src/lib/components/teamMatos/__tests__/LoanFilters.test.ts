/**
 * @vitest-environment jsdom
 */

/**
 * LoanFilters — facettes de la liste : phases multi-sélection (archives
 * opt-in, compteurs), responsable et retours avec pertes/casses (ADR 0004).
 *
 * Les props `$bindable` passent par `bindableProps` et toutes les props y
 * figurent ; un scénario d'interaction par montage.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import LoanFilters from "../loan/LoanFilters.svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  resetLoanFilters,
  type LoanFilters as LoanFiltersState,
} from "$lib/utils/loan-list.utils";

const COUNTS = {
  asked: 1,
  upcoming: 2,
  in_progress: 1,
  late: 3,
  returned: 2,
  canceled: 1,
};

type FiltersProps = {
  filters: LoanFiltersState;
  counts: typeof COUNTS;
  onReset: () => void;
  disabled: boolean;
};

function mountFilters(
  filters: LoanFiltersState = resetLoanFilters(),
  onReset: () => void = vi.fn(),
): { target: HTMLElement; holder: FiltersProps } {
  const holder = bindableProps<FiltersProps>({
    filters,
    counts: COUNTS,
    onReset,
    disabled: false,
  });
  const target = mountSvelte(LoanFilters, holder);
  return { target, holder };
}

function checkboxFor(target: HTMLElement, label: string): HTMLInputElement {
  const labelEl = Array.from(target.querySelectorAll("label")).find((el) =>
    el.textContent?.includes(label),
  );
  const input = labelEl?.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  if (!input) throw new Error(`Case « ${label} » introuvable`);
  return input;
}

describe("LoanFilters — phases, responsable, retours", () => {
  afterEach(() => cleanupSvelte());

  it("le défaut actionnable coche les quatre phases et laisse les archives décochées", () => {
    const { target } = mountFilters();
    expect(checkboxFor(target, "En attente").checked).toBe(true);
    expect(checkboxFor(target, "À venir").checked).toBe(true);
    expect(checkboxFor(target, "En cours").checked).toBe(true);
    expect(checkboxFor(target, "En retard").checked).toBe(true);
    expect(checkboxFor(target, "Retourné").checked).toBe(false);
    expect(checkboxFor(target, "Annulée").checked).toBe(false);
  });

  it("les compteurs sont portés par les facettes", () => {
    const { target } = mountFilters();
    expect(
      checkboxFor(target, "Retourné").closest("label")?.textContent,
    ).toContain("2");
    expect(
      checkboxFor(target, "En retard").closest("label")?.textContent,
    ).toContain("3");
  });

  it("cliquer une phase archive l'active", () => {
    const { target, holder } = mountFilters();

    checkboxFor(target, "Retourné").click();
    flushSync();

    expect(holder.filters.phases).toContain("returned");
    expect(checkboxFor(target, "Retourné").checked).toBe(true);
  });

  it("cliquer une phase active la retire", () => {
    const { target, holder } = mountFilters();

    checkboxFor(target, "En retard").click();
    flushSync();

    expect(holder.filters.phases).not.toContain("late");
    expect(checkboxFor(target, "En retard").checked).toBe(false);
  });

  it("le filtre responsable est indépendant des phases", () => {
    const { target, holder } = mountFilters();

    checkboxFor(target, "Mes réservations").click();
    flushSync();

    expect(holder.filters.mineOnly).toBe(true);
    expect(holder.filters.phases).toEqual(resetLoanFilters().phases);
  });

  it("le filtre pertes/casses est indépendant des phases", () => {
    const { target, holder } = mountFilters();

    checkboxFor(target, "Avec pertes/casses").click();
    flushSync();

    expect(holder.filters.withIssuesOnly).toBe(true);
    expect(holder.filters.mineOnly).toBe(false);
  });

  it("la réinitialisation est un geste explicite", () => {
    const onReset = vi.fn();
    const { target } = mountFilters(
      { ...resetLoanFilters(), phases: ["returned"] },
      onReset,
    );

    getByText(target, "button", "Réinitialiser").click();
    expect(onReset).toHaveBeenCalledOnce();
  });
});
