/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeMaterielSelect — sélecteur « Matériel nécessaire » d'une recette.
 *
 * Seam : vrai composant monté en happy-dom, `selected` liée par un proxy
 * `$state` (bindableProps), sans store ni transport. Contrat épinglé : la
 * saisie ajoute à la sélection liée en rattachant exactement (nom normalisé ou
 * alias) une entrée catalogue ou un besoin générique, sinon `ref: ""` ;
 * l'action libre n'apparaît que hors correspondance exacte ; le rendu
 * affiche le nom courant de la source pour un `ref` résolu.
 */

import { describe, it, expect, afterEach } from "vitest";
import { flushSync } from "svelte";
import type { RecipeMaterielRef } from "$lib/types/recipes.types";
import RecipeMaterielSelect from "../RecipeMaterielSelect.svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  getByText,
} from "$lib/test/mount-svelte";

function mountSelect(selected: RecipeMaterielRef[] = []) {
  const holder = bindableProps({ selected, disabled: false });
  const target = mountSvelte(RecipeMaterielSelect, holder as never);
  const input = target.querySelector<HTMLInputElement>('input[type="text"]');
  if (!input) throw new Error("Champ de recherche introuvable");
  return { target, holder, input };
}

function addFreeButton(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-action="add-free-materiel"]');
}

function suggestionNames(target: HTMLElement): string[] {
  return [
    ...target.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]'),
  ].map((button) => button.querySelector("span")?.textContent?.trim() ?? "");
}

describe("RecipeMaterielSelect — ajout depuis la sélection liée", () => {
  afterEach(() => cleanupSvelte());

  it("saisie libre hors catalogue : ajoute { ref: '', name } et libelle « Ajouter »", () => {
    const { target, holder, input } = mountSelect();

    setInputValue(input, "Machine à raclette");
    const addFree = addFreeButton(target);
    if (!addFree) throw new Error("Action d'ajout libre introuvable");
    expect(addFree.textContent).toContain("Ajouter");
    expect(addFree.textContent).not.toContain("Créer");

    addFree.click();
    flushSync();

    expect(holder.selected).toEqual([{ ref: "", name: "Machine à raclette" }]);
  });

  it("un alias catalogue exact se choisit en suggestion, sans action libre", () => {
    const { target, holder, input } = mountSelect();

    setInputValue(input, "Marmitte");
    expect(addFreeButton(target)).toBeNull();
    getByText(target, "button", "Gamelle").click();
    flushSync();

    expect(holder.selected).toEqual([{ ref: "gamelle", name: "Gamelle" }]);
  });

  it("Entrée ajoute la correspondance exacte sans action libre", () => {
    const { target, holder, input } = mountSelect();

    setInputValue(input, "Four");
    expect(addFreeButton(target)).toBeNull();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();

    expect(holder.selected).toEqual([{ ref: "four", name: "Four" }]);
  });
});

describe("RecipeMaterielSelect — suggestions et rendu", () => {
  afterEach(() => cleanupSvelte());

  it("suggère le besoin générique et l'ajout sélectionné porte sa référence", () => {
    const { target, holder, input } = mountSelect();

    setInputValue(input, "four");
    getByText(target, "button", "Four").click();
    flushSync();

    expect(holder.selected).toEqual([{ ref: "four", name: "Four" }]);
  });

  it("les familles du catalogue sont proposées en suggestions", () => {
    const { target, input } = mountSelect();

    setInputValue(input, "gastro 1/1");

    const names = suggestionNames(target);
    expect(names).toContain("Gastro 1/1 (5cm)");
    expect(names).toContain("Gastro 1/1 (20cm)");
  });

  it("affiche le nom courant du catalogue, pas l'instantané", () => {
    const { target } = mountSelect([{ ref: "gamelle", name: "Marmite" }]);

    expect(target.textContent).toContain("Gamelle");
    expect(target.textContent).not.toContain("Marmite");
  });

  it("retire une chip de la sélection liée", () => {
    const { target, holder } = mountSelect([
      { ref: "gamelle", name: "Marmite" },
    ]);

    const remove = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Retirer Gamelle"]',
    );
    if (!remove) throw new Error("Bouton de retrait introuvable");
    remove.click();
    flushSync();

    expect(holder.selected).toEqual([]);
  });
});
