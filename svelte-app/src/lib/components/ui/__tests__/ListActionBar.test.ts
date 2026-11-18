/**
 * @vitest-environment jsdom
 */

/**
 * ListActionBar — contrats d'orchestration (docs/svelte-app-testing.md) : la recherche et la
 * suppression de filtres restent déléguées au parent, le slot contextuel reçoit
 * le booléen de densité issu de `globalState.isMobile`, et les deux rendus du
 * tri sont mutuellement exclusifs. Les chips sont couvertes ici par la barre
 * qui les possède, pas par un test de présentation dédoublé.
 */

const globalStateMock = vi.hoisted(() => ({ isMobile: false }));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    get isMobile() {
      return globalStateMock.isMobile;
    },
  },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { createRawSnippet, flushSync } from "svelte";
import ListActionBar from "../ListActionBar.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";

const OPTIONS = [
  { id: "title", label: "Titre" },
  { id: "updated", label: "Modifié" },
];

const CHIPS = [
  { id: "type:dessert", facet: "type", value: "dessert", label: "Dessert" },
];

const contextAction = createRawSnippet<[boolean]>((compact) => ({
  render: () =>
    `<span data-slot="context" data-compact="${compact()}">Action</span>`,
}));

function mountBar(overrides: Record<string, unknown> = {}) {
  const onSearch = vi.fn();
  const onSortField = vi.fn();
  const onDirection = vi.fn();
  const onRemoveFilter = vi.fn();
  const onResetFilters = vi.fn();
  const target = mountSvelte(ListActionBar, {
    search: "",
    onSearch,
    searchPlaceholder: "Rechercher une recette…",
    sortField: "title",
    direction: "asc",
    sortOptions: OPTIONS,
    onSortField,
    onDirection,
    activeFilters: CHIPS,
    onRemoveFilter,
    onResetFilters,
    contextAction,
    ...overrides,
  });
  return {
    target,
    onSearch,
    onSortField,
    onDirection,
    onRemoveFilter,
    onResetFilters,
  };
}

const filterRow = createRawSnippet(() => ({
  render: () => `<div data-slot="filter-row">Toggles</div>`,
}));

afterEach(() => {
  globalStateMock.isMobile = false;
  cleanupSvelte();
});

describe("ListActionBar — orchestration des listes", () => {
  it("desktop : tri en popover et slot contextuel en mode large", () => {
    const { target } = mountBar();

    expect(
      target.querySelector('[data-action="open-sort-menu"]'),
    ).not.toBeNull();
    expect(target.querySelector("select")).toBeNull();
    expect(
      target
        .querySelector('[data-slot="context"]')
        ?.getAttribute("data-compact"),
    ).toBe("false");
  });

  it("mobile : tri natif et slot contextuel en mode compact", () => {
    globalStateMock.isMobile = true;
    const { target } = mountBar();

    expect(target.querySelector("select")).not.toBeNull();
    expect(target.querySelector('[data-action="open-sort-menu"]')).toBeNull();
    expect(
      target
        .querySelector('[data-slot="context"]')
        ?.getAttribute("data-compact"),
    ).toBe("true");
  });

  it("la recherche délègue la saisie et l'effacement", async () => {
    const { target, onSearch } = mountBar({ search: "abc" });
    const input = target.querySelector<HTMLInputElement>("input")!;
    const clear = target.querySelector<HTMLButtonElement>(
      '[data-action="clear-search"]',
    )!;

    setInputValue(input, "abc");

    expect(onSearch).toHaveBeenCalledOnce();
    expect(onSearch).toHaveBeenCalledWith("abc");

    await userEvent.click(clear);
    flushSync();

    expect(onSearch).toHaveBeenCalledTimes(2);
    expect(onSearch).toHaveBeenLastCalledWith("");
  });

  it("supprimer une chip délègue son identifiant", async () => {
    const { target, onRemoveFilter } = mountBar();
    const chip = target.querySelector<HTMLButtonElement>(
      '[aria-label="Retirer le filtre Dessert"]',
    )!;

    await userEvent.click(chip);
    flushSync();

    expect(onRemoveFilter).toHaveBeenCalledOnce();
    expect(onRemoveFilter).toHaveBeenCalledWith("type:dessert");
  });

  it("« Tout effacer » n'apparaît qu'à partir de deux filtres", async () => {
    const solo = mountBar();
    expect(
      solo.target.querySelector('[data-action="reset-filters"]'),
    ).toBeNull();

    const pair = mountBar({
      activeFilters: [
        ...CHIPS,
        { id: "regime:vegan", facet: "regime", value: "vegan", label: "Vegan" },
      ],
    });
    const reset = pair.target.querySelector<HTMLButtonElement>(
      '[data-action="reset-filters"]',
    )!;
    await userEvent.click(reset);
    flushSync();

    expect(pair.onResetFilters).toHaveBeenCalledOnce();
  });

  it("sans activeFilters, aucune ligne de chips", () => {
    const { target } = mountBar({
      activeFilters: undefined,
      onRemoveFilter: undefined,
      onResetFilters: undefined,
    });

    expect(target.querySelector("[data-facet]")).toBeNull();
    expect(target.textContent).not.toContain("Filtres actifs :");
  });

  it("le snippet filterRow remplace la ligne de chips", () => {
    const { target } = mountBar({ filterRow });

    expect(target.querySelector('[data-slot="filter-row"]')).not.toBeNull();
    expect(target.querySelector("[data-facet]")).toBeNull();
    expect(target.textContent).not.toContain("Filtres actifs :");
  });
});
