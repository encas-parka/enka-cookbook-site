/**
 * @vitest-environment happy-dom
 */

/**
 * SortMenu — contrats de données du tri (docs/svelte-app-testing.md) : changer de critère
 * délègue l'identifiant, la flèche délègue l'inversion, le rendu suit
 * `globalState.isMobile` (popover custom / select natif). Une interaction par
 * montage : c'est le piège de l'environnement simulé des props réassignées, même si le composant
 * n'a ici que des callbacks.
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
import { flushSync } from "svelte";
import SortMenu from "../SortMenu.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setSelectValue,
} from "$lib/test/mount-svelte";

const OPTIONS = [
  { id: "title", label: "Titre" },
  { id: "updated", label: "Modifié" },
  { id: "created", label: "Créé" },
];

function mountMenu(overrides: Record<string, unknown> = {}) {
  const onSortField = vi.fn();
  const onDirection = vi.fn();
  const target = mountSvelte(SortMenu, {
    sortField: "title",
    direction: "asc",
    options: OPTIONS,
    onSortField,
    onDirection,
    ...overrides,
  });
  return { target, onSortField, onDirection };
}

afterEach(() => {
  globalStateMock.isMobile = false;
  cleanupSvelte();
});

describe("SortMenu — tri largue/étroit", () => {
  it("desktop : choisir une autre option délègue son identifiant et ferme le popover", async () => {
    const { target, onSortField } = mountMenu();
    const trigger = target.querySelector<HTMLButtonElement>(
      '[data-action="open-sort-menu"]',
    )!;

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(trigger);
    flushSync();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    const option = target.querySelector<HTMLButtonElement>(
      'button[data-sort="updated"]',
    )!;
    expect(option.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(option);
    flushSync();

    expect(onSortField).toHaveBeenCalledOnce();
    expect(onSortField).toHaveBeenCalledWith("updated");
    expect(target.querySelector('button[data-sort="updated"]')).toBeNull();
  });

  it("la flèche délègue l'inversion du sens", async () => {
    const { target, onDirection } = mountMenu({ direction: "desc" });
    const toggle = target.querySelector<HTMLButtonElement>(
      '[data-action="toggle-sort-direction"]',
    )!;

    expect(toggle.getAttribute("aria-label")).toBe(
      "Inverser le tri, actuellement décroissant",
    );
    await userEvent.click(toggle);
    flushSync();

    expect(onDirection).toHaveBeenCalledOnce();
  });

  it("Échap ferme le popover et rend le focus au déclencheur", () => {
    const { target } = mountMenu();
    const trigger = target.querySelector<HTMLButtonElement>(
      '[data-action="open-sort-menu"]',
    )!;
    trigger.click();
    flushSync();

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("mobile : select natif, aucune option en popover", () => {
    globalStateMock.isMobile = true;
    const { target } = mountMenu();

    const select = target.querySelector<HTMLSelectElement>("select")!;
    expect(select.getAttribute("aria-label")).toBe("Trier par");
    expect(target.querySelector('[data-action="open-sort-menu"]')).toBeNull();
    expect(target.querySelector('button[data-sort="updated"]')).toBeNull();
  });

  it("mobile : changer le select délègue le critère", () => {
    globalStateMock.isMobile = true;
    const { target, onSortField } = mountMenu();
    const select = target.querySelector<HTMLSelectElement>("select")!;

    setSelectValue(select, "created");

    expect(onSortField).toHaveBeenCalledOnce();
    expect(onSortField).toHaveBeenCalledWith("created");
  });
});
