/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeSearchCard — recherche et sélection d'une recette à ajouter (docs/svelte-app-testing.md, D).
 *
 * Seam : vrai composant monté en happy-dom ; le catalogue (`recipesStore`) est
 * remplacé par deux listes pilotées par le test (`searchRecipes` /
 * `getAllRecipes`), l'index n'est pas en jeu ici.
 *
 * Contrats épinglés :
 *  - moins de 2 caractères : aucune liste proposée
 *  - 2 caractères et plus : les résultats de recherche s'affichent
 *  - clic sur un résultat : onSelect(recette, type, parts) puis reset du champ
 *  - chevron : la liste complète s'ouvre sans saisie
 *  - Entrée sur un champ vide : onEmptySubmit (canal clavier)
 *  - disabled : champ verrouillé
 *  - les options nomment la recette « titre — libellé » ; sans libellé,
 *    titre seul
 */

const h = vi.hoisted(() => ({
  search: [] as unknown[],
  all: [] as unknown[],
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    searchRecipes: () => h.search,
    getAllRecipes: () => h.all,
    getRecipeIndexByUuid: () => null,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import RecipeSearchCard from "../RecipeSearchCard.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { makeRecipeIndexEntry } from "$lib/stores/__tests__/harness/fixtures";

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[role="combobox"]',
  );
  if (!input) throw new Error("Champ de recherche introuvable");
  return input;
}

function options(target: HTMLElement): NodeListOf<HTMLElement> {
  return target.querySelectorAll<HTMLElement>('[role="option"]');
}

function mountCard(extra: Record<string, unknown> = {}) {
  const onSelect = vi.fn();
  const onEmptySubmit = vi.fn();
  const target = mountSvelte(RecipeSearchCard, {
    onSelect,
    defaultPlates: 100,
    onEmptySubmit,
    ...extra,
  });
  return { target, onSelect, onEmptySubmit };
}

beforeEach(() => {
  h.search = [];
  h.all = [];
});
afterEach(() => cleanupSvelte());

describe("RecipeSearchCard — recherche", () => {
  it("moins de 2 caractères : aucune liste proposée", () => {
    const { target } = mountCard();

    setInputValue(searchInput(target), "t");

    expect(options(target)).toHaveLength(0);
  });

  it("2 caractères et plus : les résultats de recherche s'affichent", () => {
    h.search = [makeRecipeIndexEntry({ title: "Tarte aux pommes" })];
    const { target } = mountCard();

    setInputValue(searchInput(target), "ta");

    expect(options(target)).toHaveLength(1);
    expect(options(target)[0].textContent).toContain("Tarte aux pommes");
  });

  it("le libellé de version suit le titre sous la forme canonique", () => {
    h.search = [
      makeRecipeIndexEntry({
        title: "Tarte aux pommes",
        versionLabel: "Camille",
      }),
    ];
    const { target } = mountCard();

    setInputValue(searchInput(target), "ta");

    expect(options(target)[0].textContent).toContain(
      "Tarte aux pommes — Camille",
    );
    expect(options(target)[0].textContent).not.toContain("(");
  });

  it("option sans libellé : titre seul, sans parenthèses ni séparateur", () => {
    h.search = [makeRecipeIndexEntry({ title: "Tarte aux pommes" })];
    const { target } = mountCard();

    setInputValue(searchInput(target), "ta");

    expect(options(target)[0].textContent).toContain("Tarte aux pommes");
    expect(options(target)[0].textContent).not.toContain("(");
    expect(options(target)[0].textContent).not.toContain(" — ");
  });

  it("clic sur un résultat : onSelect(recette, type, parts) puis reset du champ", () => {
    h.search = [
      makeRecipeIndexEntry({ title: "Tarte aux pommes", typeR: "dessert" }),
    ];
    const { target, onSelect } = mountCard();

    setInputValue(searchInput(target), "ta");
    options(target)[0].click();
    flushSync();

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Tarte aux pommes" }),
      "dessert",
      100,
    );
    expect(searchInput(target).value).toBe("");
    expect(options(target)).toHaveLength(0);
  });

  it("chevron : la liste complète s'ouvre sans saisie", () => {
    h.all = [
      makeRecipeIndexEntry({ id: "recipeA", title: "Soupe" }),
      makeRecipeIndexEntry({ id: "recipeB", title: "Tarte" }),
    ];
    const { target } = mountCard();

    const toggle = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Ouvrir le menu"]',
    );
    if (!toggle) throw new Error("Chevron d'ouverture introuvable");
    toggle.click();
    flushSync();

    expect(options(target)).toHaveLength(2);
  });

  it("Entrée sur un champ vide : onEmptySubmit", () => {
    const { target, onEmptySubmit } = mountCard();

    searchInput(target).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    expect(onEmptySubmit).toHaveBeenCalledTimes(1);
  });

  it("disabled : champ de recherche verrouillé", () => {
    const { target } = mountCard({ disabled: true });

    expect(searchInput(target).disabled).toBe(true);
  });
});
