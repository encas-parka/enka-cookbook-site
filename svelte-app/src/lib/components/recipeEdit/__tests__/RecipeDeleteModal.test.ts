/**
 * @vitest-environment jsdom
 */

/**
 * RecipeDeleteModal — avertissement de suppression (ADR 0004).
 *
 * Contrat : la modale porte la liste des événements vivants qui référencent
 * la recette avant tout appel, affiche un refus serveur sans se fermer, et
 * émet la confirmation.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import RecipeDeleteModal from "../RecipeDeleteModal.svelte";

const EVENTS = [
  makeEvent({
    id: "event000000001",
    name: "Fête des voisins",
    status: "confirmed",
    dateStart: "2026-12-19",
    dateEnd: "2026-12-19",
  }),
  makeEvent({
    id: "event000000002",
    name: "Marché de Noël",
    status: "proposition",
    dateStart: "2026-12-05",
    dateEnd: "2026-12-06",
  }),
];

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

function mountModal(overrides: Record<string, unknown> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const target = mountSvelte(RecipeDeleteModal, {
    isOpen: true,
    recipeTitle: "Tarte aux pommes",
    referencingEvents: EVENTS,
    onConfirm,
    onCancel,
    ...overrides,
  });
  return { target, onConfirm, onCancel };
}

afterEach(() => cleanupSvelte());

describe("RecipeDeleteModal", () => {
  it("liste les événements référençants avant l'appel", () => {
    const { target } = mountModal();

    const list = target.querySelector('[data-role="referencing-events"]');
    expect(list).not.toBeNull();
    expect(text(list as HTMLElement)).toContain("Fête des voisins");
    expect(text(list as HTMLElement)).toContain("Marché de Noël");
    expect(
      target.querySelectorAll('[data-role="referencing-events"] li'),
    ).toHaveLength(2);
    expect(text(target)).toContain("La suppression sera refusée");
  });

  it("sans événement référençant : avertissement générique", () => {
    const { target } = mountModal({ referencingEvents: [] });

    expect(target.querySelector('[data-role="referencing-events"]')).toBeNull();
    expect(text(target)).toContain("La suppression est définitive");
  });

  it("affiche un refus serveur sans fermer la modale", () => {
    const { target } = mountModal({
      errorMessage:
        "Cette recette est encore utilisée dans le menu d'un événement en cours ou à venir.",
    });

    expect(text(target)).toContain("Cette recette est encore utilisée");
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("confirme la suppression", () => {
    const { target, onConfirm } = mountModal();

    getByText(target, "button", "Supprimer la recette").click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
