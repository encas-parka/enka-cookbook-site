/**
 * @vitest-environment jsdom
 */

/**
 * FilterToggles — ligne de filtres togglables (docs/svelte-app-testing.md) :
 * toutes les options restent visibles, l'état coché reflète `selected`, les
 * activations et le reset sont délégués au parent, et « Tout effacer »
 * n'apparaît qu'à partir de deux options cochées.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { flushSync } from "svelte";
import FilterToggles from "../FilterToggles.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

const OPTIONS = [
  { id: "tag:dessert", facet: "tag", value: "dessert", label: "Dessert" },
  { id: "tag:vegan", facet: "tag", value: "vegan", label: "Vegan" },
  { id: "tag:soupe", facet: "tag", value: "soupe", label: "Soupe" },
];

function mountRow(overrides: Record<string, unknown> = {}) {
  const onToggle = vi.fn();
  const onReset = vi.fn();
  const target = mountSvelte(FilterToggles, {
    options: OPTIONS,
    selected: [],
    onToggle,
    onReset,
    ...overrides,
  });
  return { target, onToggle, onReset };
}

function checkboxByValue(target: HTMLElement, value: string) {
  return target.querySelector<HTMLInputElement>(
    `input[data-value="${value}"]`,
  )!;
}

afterEach(() => {
  cleanupSvelte();
});

describe("FilterToggles — filtres togglables d'une liste", () => {
  it("rend toutes les options, cochées selon `selected`", () => {
    const { target } = mountRow({ selected: ["tag:dessert"] });

    const inputs =
      target.querySelectorAll<HTMLInputElement>("input[data-value]");
    expect(inputs).toHaveLength(3);
    expect(target.textContent).toContain("Filtres :");
    expect(checkboxByValue(target, "dessert").checked).toBe(true);
    expect(checkboxByValue(target, "vegan").checked).toBe(false);
    expect(target.querySelector('[data-action="reset-filters"]')).toBeNull();
  });

  it("délègue l'activation au parent avec l'identifiant de l'option", async () => {
    const { target, onToggle } = mountRow();

    await userEvent.click(checkboxByValue(target, "vegan"));
    flushSync();

    expect(onToggle).toHaveBeenCalledOnce();
    expect(onToggle).toHaveBeenCalledWith("tag:vegan");
  });

  it("« Tout effacer » n'apparaît qu'à partir de deux options cochées", async () => {
    const solo = mountRow({ selected: ["tag:dessert"] });
    expect(
      solo.target.querySelector('[data-action="reset-filters"]'),
    ).toBeNull();

    const pair = mountRow({ selected: ["tag:dessert", "tag:vegan"] });
    await userEvent.click(
      pair.target.querySelector<HTMLButtonElement>(
        '[data-action="reset-filters"]',
      )!,
    );
    flushSync();

    expect(pair.onReset).toHaveBeenCalledOnce();
  });

  it("se masque sans options et se grise quand `disabled`", () => {
    const empty = mountRow({ options: [] });
    expect(empty.target.querySelector("input")).toBeNull();

    const off = mountRow({
      disabled: true,
      selected: ["tag:dessert", "tag:vegan"],
    });
    expect(checkboxByValue(off.target, "dessert").disabled).toBe(true);
    expect(
      off.target.querySelector<HTMLButtonElement>(
        '[data-action="reset-filters"]',
      )!.disabled,
    ).toBe(true);
  });
});
