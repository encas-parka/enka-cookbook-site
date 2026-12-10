/**
 * @vitest-environment happy-dom
 */

/**
 * LoanFilters — facettes de la liste : statut (chips multi-sélection, vide =
 * toutes les phases), responsable et retours avec pertes/casses (docs/svelte-app-testing.md).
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

function chipFor(target: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    target.querySelectorAll<HTMLButtonElement>("button"),
  ).find((el) => el.textContent?.includes(label));
  if (!button) throw new Error(`Chip « ${label} » introuvable`);
  return button;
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

describe("LoanFilters — statut, responsable, retours", () => {
  afterEach(() => cleanupSvelte());

  it("le défaut n'impose aucun statut", () => {
    const { target, holder } = mountFilters();

    expect(holder.filters.phases).toEqual([]);
    expect(chipFor(target, "Tous").getAttribute("aria-pressed")).toBe("true");
    for (const label of [
      "En attente",
      "À venir",
      "En cours",
      "En retard",
      "Retourné",
      "Annulée",
    ]) {
      expect(chipFor(target, label).getAttribute("aria-pressed")).toBe("false");
      expect(chipFor(target, label).classList.contains("btn-soft")).toBe(true);
    }
  });

  it("les compteurs sont portés par les chips", () => {
    const { target } = mountFilters();
    expect(chipFor(target, "Retourné").textContent).toContain("2");
    expect(chipFor(target, "En retard").textContent).toContain("3");
  });

  it("cliquer un statut filtre sur lui", () => {
    const { target, holder } = mountFilters();

    chipFor(target, "Retourné").click();
    flushSync();

    expect(holder.filters.phases).toEqual(["returned"]);
    expect(chipFor(target, "Retourné").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(chipFor(target, "En attente").classList.contains("btn-dash")).toBe(
      true,
    );
    expect(chipFor(target, "Tous").getAttribute("aria-pressed")).toBe("false");
  });

  it("cliquer deux statuts conserve l'ordre canonique", () => {
    const { target, holder } = mountFilters();

    chipFor(target, "Retourné").click();
    flushSync();
    chipFor(target, "En retard").click();
    flushSync();

    expect(holder.filters.phases).toEqual(["late", "returned"]);
  });

  it("désélectionner le dernier statut ramène à toutes les phases", () => {
    const { target, holder } = mountFilters();

    chipFor(target, "Retourné").click();
    flushSync();
    chipFor(target, "Retourné").click();
    flushSync();

    expect(holder.filters.phases).toEqual([]);
    expect(chipFor(target, "Tous").getAttribute("aria-pressed")).toBe("true");
  });

  it("« Tous » remet la facette statut à zéro", () => {
    const { target, holder } = mountFilters({
      ...resetLoanFilters(),
      phases: ["returned"],
    });

    chipFor(target, "Tous").click();
    flushSync();

    expect(holder.filters.phases).toEqual([]);
  });

  it("le filtre responsable est indépendant des phases", () => {
    const { target, holder } = mountFilters();

    checkboxFor(target, "Mes réservations").click();
    flushSync();

    expect(holder.filters.mineOnly).toBe(true);
    expect(holder.filters.phases).toEqual([]);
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
