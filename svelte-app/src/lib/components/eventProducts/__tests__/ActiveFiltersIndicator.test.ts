/**
 * @vitest-environment jsdom
 */

/**
 * ActiveFiltersIndicator — reset des filtres depuis le chrome bas.
 *
 * Contrat : l'indicateur n'existe que si un filtre ou une recherche est actif ;
 * son bouton efface la recherche quand elle est active, sinon tous les filtres ;
 * il flotte au-dessus de la barre d'actions (offset du jeton `--dock-h`) et ne
 * s'imprime pas.
 *
 * Seam : composant réel + store doublé. Le store est l'owner du reset
 * (`clearFilters` / `setSearchQuery`) et ses effets sont couverts par
 * `stores/__tests__/products-store-url-filters.test.ts` ; ici on épingle le
 * câblage du bouton et ses deux branches.
 */

const storeState = vi.hoisted(() => ({
  activeFiltersDescription: [] as string[],
  isSearchActive: false,
  filters: { searchQuery: "" },
  clearFilters: vi.fn(),
  setSearchQuery: vi.fn(),
}));

vi.mock("$lib/stores/ProductsStore.svelte", () => ({
  productsStore: storeState,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({ globalState: {} }));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import ActiveFiltersIndicator from "../ActiveFiltersIndicator.svelte";

function resetButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>("button");
  if (!button) throw new Error("Bouton de reset introuvable");
  return button;
}

beforeEach(() => {
  storeState.activeFiltersDescription = [];
  storeState.isSearchActive = false;
  storeState.filters.searchQuery = "";
  storeState.clearFilters.mockReset();
  storeState.setSearchQuery.mockReset();
});

afterEach(() => cleanupSvelte());

describe("ActiveFiltersIndicator — reset", () => {
  it("sans filtre ni recherche : ne rend rien", () => {
    const target = mountSvelte(ActiveFiltersIndicator);

    expect(target.querySelector("button")).toBeNull();
    expect(target.textContent?.trim()).toBe("");
  });

  it("filtres actifs : le clic efface tous les filtres, pas la recherche", () => {
    storeState.activeFiltersDescription = ["Manquants", "Sans magasin"];
    const target = mountSvelte(ActiveFiltersIndicator);

    expect(target.textContent).toContain("Manquants");
    expect(resetButton(target).getAttribute("aria-label")).toBe(
      "Effacer tous les filtres",
    );
    resetButton(target).click();

    expect(storeState.clearFilters).toHaveBeenCalledTimes(1);
    expect(storeState.setSearchQuery).not.toHaveBeenCalled();
  });

  it("recherche active : le clic efface la recherche, pas les filtres", () => {
    storeState.isSearchActive = true;
    storeState.filters.searchQuery = "eau";
    const target = mountSvelte(ActiveFiltersIndicator);

    expect(target.textContent).toContain("eau");
    expect(resetButton(target).getAttribute("aria-label")).toBe(
      "Effacer la recherche",
    );
    resetButton(target).click();

    expect(storeState.setSearchQuery).toHaveBeenCalledWith("");
    expect(storeState.clearFilters).not.toHaveBeenCalled();
  });

  it("flotte au-dessus de la barre, s'ancre à gauche sous lg et ne s'imprime pas", () => {
    storeState.activeFiltersDescription = ["Manquants"];
    const target = mountSvelte(ActiveFiltersIndicator);

    const wrapper = target.firstElementChild as HTMLElement | null;
    expect(wrapper).not.toBeNull();
    expect(
      wrapper!.classList.contains("bottom-[calc(var(--dock-h)+2.5rem)]"),
    ).toBe(true);
    expect(wrapper!.classList.contains("print:hidden")).toBe(true);
    // Crochet de l'ancrage bas-gauche sous `lg` (styles de composant) ; la
    // géométrie réelle se vérifie au click-through.
    expect(wrapper!.classList.contains("active-filters-indicator")).toBe(true);
  });
});
