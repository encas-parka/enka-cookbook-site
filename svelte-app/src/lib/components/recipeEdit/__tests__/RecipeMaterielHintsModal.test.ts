/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeMaterielHintsModal — modale de suggestions de matériel au save.
 *
 * Contrat de données : toutes les cases sont décochées par défaut ; `Valider`
 * résout toujours un tableau (`[]` si rien n'est coché → sauvegarde sans
 * ajout) ; `Retour au formulaire`, Échap et démontage résolvent `null` ; la
 * résolution est unique (un démontage après décision n'ajoute pas de `null`).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import RecipeMaterielHintsModal from "../RecipeMaterielHintsModal.svelte";
import { pressEscape } from "$lib/test/__tests__/modal-harness";
import { cleanupSvelte, getByText, mountSvelte } from "$lib/test/mount-svelte";

const SUGGESTIONS = [
  { ref: "four", name: "Four" },
  { ref: "robocoupe", name: "Robocoupe" },
];

function mountHintsModal() {
  const onResolve = vi.fn();
  const target = mountSvelte(RecipeMaterielHintsModal, {
    suggestions: SUGGESTIONS,
    onResolve,
  });
  const dialog = target.querySelector<HTMLElement>('[role="dialog"]');
  if (!dialog) throw new Error("Modale non rendue");
  const checkboxes = Array.from(
    dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  );
  return { target, dialog, onResolve, checkboxes };
}

function button(dialog: HTMLElement, label: string): HTMLButtonElement {
  return getByText(dialog, "button", label) as HTMLButtonElement;
}

afterEach(() => cleanupSvelte());

describe("RecipeMaterielHintsModal — contrat de résolution", () => {
  it("toutes les cases sont décochées par défaut ; Valider résout []", () => {
    const { dialog, onResolve, checkboxes } = mountHintsModal();

    expect(checkboxes).toHaveLength(2);
    expect(checkboxes.every((box) => box.checked === false)).toBe(true);

    button(dialog, "Valider").click();
    flushSync();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith([]);
  });

  it("Valider résout uniquement les cases cochées", () => {
    const { dialog, onResolve, checkboxes } = mountHintsModal();

    checkboxes[0].click();
    flushSync();
    button(dialog, "Valider").click();
    flushSync();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith([SUGGESTIONS[0]]);
  });

  it("décocher une case la retire de la sélection", () => {
    const { dialog, onResolve, checkboxes } = mountHintsModal();

    checkboxes[0].click();
    checkboxes[1].click();
    checkboxes[0].click();
    flushSync();
    button(dialog, "Valider").click();
    flushSync();

    expect(onResolve).toHaveBeenCalledWith([SUGGESTIONS[1]]);
  });

  it("Retour au formulaire résout null", () => {
    const { dialog, onResolve } = mountHintsModal();

    button(dialog, "Retour au formulaire").click();
    flushSync();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith(null);
  });

  it("Échap résout null", () => {
    const { onResolve } = mountHintsModal();

    pressEscape();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith(null);
  });

  it("un démontage sans décision résout null", () => {
    const { onResolve } = mountHintsModal();

    cleanupSvelte();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith(null);
  });

  it("la résolution est unique : un démontage après Valider n'ajoute pas de null", () => {
    const { dialog, onResolve } = mountHintsModal();

    button(dialog, "Valider").click();
    flushSync();
    cleanupSvelte();

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith([]);
  });
});
