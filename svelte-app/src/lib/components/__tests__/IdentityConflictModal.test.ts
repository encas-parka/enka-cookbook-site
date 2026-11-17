/**
 * @vitest-environment jsdom
 */

/**
 * IdentityConflictModal — la transition d'identité venue d'un autre onglet
 * (ADR 0011 — superviseur unique).
 *
 * Contrat de données (docs/svelte-app-testing.md) :
 *  - deux actions explicites et disjointes : « Recharger » → `onReload`,
 *    « Se déconnecter » → `onLogout` ;
 *  - modale impérative : ni croix, ni retour mobile, ni fermeture par Échap
 *    (le canal window de ModalContainer appelle `onClose`, no-op ici) ;
 *  - l'email du compte externe est affiché quand il est connu.
 *
 * Seam : vrai composant monté ouvert via le helper modale (rendu en place).
 * GlobalState est mocké au niveau de ModalContainer (lecture `isMobile`).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import IdentityConflictModal from "../IdentityConflictModal.svelte";
import { openModal, pressEscape } from "$lib/test/__tests__/modal-harness";
import { cleanupSvelte, getByText } from "$lib/test/mount-svelte";

function mountConflictModal(overrides: Record<string, unknown> = {}) {
  const onReload = vi.fn();
  const onLogout = vi.fn();
  const { target, dialog } = openModal(IdentityConflictModal, {
    onReload,
    onLogout,
    ...overrides,
  });
  return { target, dialog, onReload, onLogout };
}

function button(target: HTMLElement, label: string): HTMLButtonElement {
  return getByText(target, "button", label) as HTMLButtonElement;
}

describe("IdentityConflictModal — deux issues, aucune fermeture", () => {
  afterEach(() => cleanupSvelte());

  it("affiche le compte externe et le choix proposé", () => {
    const { target } = mountConflictModal({
      externalEmail: "autre@dev.local",
    });
    expect(target.textContent).toContain("Compte changé");
    expect(target.textContent).toContain("autre@dev.local");
    expect(target.textContent).toContain("Recharger");
    expect(target.textContent).toContain("Se déconnecter");
  });

  it("sans email connu, le message reste honnête", () => {
    const { target } = mountConflictModal();
    expect(target.textContent).toContain(
      "Un autre compte s'est connecté dans un autre onglet.",
    );
  });

  it("Recharger appelle onReload — et lui seul", () => {
    const { target, onReload, onLogout } = mountConflictModal();
    button(target, "Recharger").click();
    flushSync();
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onLogout).not.toHaveBeenCalled();
  });

  it("Se déconnecter appelle onLogout — et lui seul", () => {
    const { target, onReload, onLogout } = mountConflictModal();
    button(target, "Se déconnecter").click();
    flushSync();
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
  });

  it("Échap ne ferme pas la modale", () => {
    const { target, onReload, onLogout } = mountConflictModal();
    pressEscape();
    flushSync();
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    expect(onReload).not.toHaveBeenCalled();
    expect(onLogout).not.toHaveBeenCalled();
  });

  it("aucun bouton de fermeture n'est rendu", () => {
    const { target } = mountConflictModal();
    const closeButtons = Array.from(
      target.querySelectorAll<HTMLElement>('[aria-label="Retour"]'),
    );
    expect(closeButtons).toHaveLength(0);
  });
});
