/**
 * @vitest-environment jsdom
 */

/**
 * FilterChips — facettes multi-sélection contrôlées.
 *
 * Contrats (docs/svelte-app-testing.md) : la sélection reste au parent — un clic délègue via
 * `onToggle`, « Tous » via `onAll` ; la grammaire visuelle distingue inclus
 * (plein), exclu (pointillés) et neutre (soft) ; compteur et icône sont
 * rendus ; un chip désactivé ne bascule pas.
 *
 * Seam : vrai composant monté en jsdom, une interaction par montage.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { Calendar } from "@lucide/svelte";
import FilterChips from "../FilterChips.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

const ITEMS = [
  { id: "late", label: "En retard", count: 3 },
  { id: "returned", label: "Retourné", count: 2 },
  { id: "canceled", label: "Annulée", count: 0 },
];

function chipFor(target: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    target.querySelectorAll<HTMLButtonElement>("button"),
  ).find((el) => el.textContent?.includes(label));
  if (!button) throw new Error(`Chip « ${label} » introuvable`);
  return button;
}

function mountChips(
  selected: string[] = [],
  extra: Record<string, unknown> = {},
) {
  const onToggle = vi.fn();
  const onAll = vi.fn();
  const target = mountSvelte(FilterChips, {
    items: ITEMS,
    selected,
    onToggle,
    allLabel: "Tous",
    allActive: selected.length === 0,
    onAll,
    ...extra,
  });
  return { target, onToggle, onAll };
}

describe("FilterChips — facettes contrôlées", () => {
  afterEach(() => cleanupSvelte());

  it("sans sélection : « Tous » plein, les facettes en soft", () => {
    const { target } = mountChips();

    const all = chipFor(target, "Tous");
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(all.classList.contains("btn-secondary")).toBe(true);

    const late = chipFor(target, "En retard");
    expect(late.getAttribute("aria-pressed")).toBe("false");
    expect(late.classList.contains("btn-soft")).toBe(true);
    expect(late.classList.contains("btn-dash")).toBe(false);
  });

  it("avec une sélection : les inclus sont pleins, les autres en pointillés", () => {
    const { target } = mountChips(["late"]);

    const late = chipFor(target, "En retard");
    expect(late.getAttribute("aria-pressed")).toBe("true");
    expect(late.classList.contains("btn-secondary")).toBe(true);

    const returned = chipFor(target, "Retourné");
    expect(returned.getAttribute("aria-pressed")).toBe("false");
    expect(returned.classList.contains("btn-dash")).toBe(true);

    expect(chipFor(target, "Tous").classList.contains("btn-soft")).toBe(true);
  });

  it("un clic délègue l'identifiant basculé", async () => {
    const { target, onToggle, onAll } = mountChips();

    await userEvent.click(chipFor(target, "Retourné"));

    expect(onToggle).toHaveBeenCalledOnce();
    expect(onToggle).toHaveBeenCalledWith("returned");
    expect(onAll).not.toHaveBeenCalled();
  });

  it("« Tous » délègue onAll", async () => {
    const { target, onToggle, onAll } = mountChips(["late"]);

    await userEvent.click(chipFor(target, "Tous"));

    expect(onAll).toHaveBeenCalledOnce();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("affiche les compteurs, y compris zéro", () => {
    const { target } = mountChips();
    expect(chipFor(target, "En retard").textContent).toContain("3");
    expect(chipFor(target, "Annulée").textContent).toContain("0");
  });

  it("rend l'icône optionnelle", () => {
    const target = mountSvelte(FilterChips, {
      items: [{ id: "late", label: "En retard", icon: Calendar }],
      selected: [],
      onToggle: vi.fn(),
    });
    expect(chipFor(target, "En retard").querySelector("svg")).not.toBeNull();
  });

  it("disabled neutralise tous les chips", async () => {
    const { target, onToggle, onAll } = mountChips([], { disabled: true });

    expect(chipFor(target, "En retard").disabled).toBe(true);
    await userEvent.click(chipFor(target, "En retard"));
    await userEvent.click(chipFor(target, "Tous"));

    expect(onToggle).not.toHaveBeenCalled();
    expect(onAll).not.toHaveBeenCalled();
  });

  it("un item désactivé ne désactive pas le groupe", () => {
    const items = [
      ...ITEMS,
      { id: "asked", label: "En attente", disabled: true },
    ];
    const target = mountSvelte(FilterChips, {
      items,
      selected: [],
      onToggle: vi.fn(),
    });

    expect(chipFor(target, "En attente").disabled).toBe(true);
    expect(chipFor(target, "En retard").disabled).toBe(false);
  });
});
