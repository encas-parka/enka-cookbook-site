/**
 * @vitest-environment happy-dom
 */

/**
 * ConfirmModal — la modale de confirmation Svelte (jamais le confirm
 * natif : les boutons sont pilotables en happy-dom, convention § Canons).
 *
 * Contrats de données (docs/svelte-app-testing.md) :
 *  - le bouton de confirmation appelle `onConfirm` — et lui seul ;
 *  - « Annuler » et Échap (canal window de ModalContainer) appellent
 *    `onCancel` ;
 *  - le titre et le message passés par l'appelant sont rendus.
 *
 * Les libellés des boutons sont des données d'appel : le harnais les fournit
 * explicitement, aucun test ne dépend du wording par défaut du composant.
 *
 * Seam : vrai composant monté ouvert via le helper modale (rendu en
 * place, requêtes DOM sur la cible). GlobalState est mocké au niveau
 * ModalContainer (lecture isMobile).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import ConfirmModal from "../ConfirmModal.svelte";
import { openModal, pressEscape } from "$lib/test/__tests__/modal-harness";
import { cleanupSvelte, getByText } from "$lib/test/mount-svelte";

interface Handlers {
  onConfirm: ReturnType<typeof vi.fn>;
  onCancel: ReturnType<typeof vi.fn>;
}

function mountConfirmModal(overrides: Record<string, unknown> = {}): {
  target: HTMLElement;
  handlers: Handlers;
} {
  const handlers: Handlers = { onConfirm: vi.fn(), onCancel: vi.fn() };
  const { target } = openModal(ConfirmModal, {
    title: "Supprimer l'achat",
    message: "Cette action est définitive.",
    confirmLabel: "Confirmer",
    cancelLabel: "Annuler",
    ...handlers,
    ...overrides,
  });
  return { target, handlers };
}

function button(target: HTMLElement, label: string): HTMLButtonElement {
  return getByText(target, "button", label) as HTMLButtonElement;
}

describe("ConfirmModal — contrat de callbacks", () => {
  afterEach(() => cleanupSvelte());

  it("rend le titre et le message", () => {
    const { target } = mountConfirmModal();
    expect(target.textContent).toContain("Supprimer l'achat");
    expect(target.textContent).toContain("Cette action est définitive.");
  });

  it("Confirmer appelle onConfirm — et lui seul", () => {
    const { target, handlers } = mountConfirmModal();
    button(target, "Confirmer").click();
    flushSync();
    expect(handlers.onConfirm).toHaveBeenCalledTimes(1);
    expect(handlers.onCancel).not.toHaveBeenCalled();
  });

  it("Annuler appelle onCancel", () => {
    const { target, handlers } = mountConfirmModal();
    button(target, "Annuler").click();
    flushSync();
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });

  it("Échap passe par le canal window et appelle onCancel", () => {
    const { handlers } = mountConfirmModal();
    pressEscape();
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });
});
