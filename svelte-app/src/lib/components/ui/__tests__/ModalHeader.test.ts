/**
 * @vitest-environment happy-dom
 */

/**
 * ModalHeader — la présentation page vs dialogue de l'en-tête de modale,
 * en viewport mobile (`GlobalState.isMobile` mocké à vrai dans ce fichier,
 * isolé du mock desktop de ConfirmModal.test.ts).
 *
 * Contrats :
 *  - mode page (défaut) sur mobile : chevron « Retour » à gauche si
 *    `showBackButton`, aucune croix « Fermer » ;
 *  - mode dialogue sur mobile : croix « Fermer » à droite, aucun bouton
 *    « Retour », même si `showBackButton` est vrai ;
 *  - `dismissible={false}` : aucun des deux boutons, en mode dialogue
 *    comme en mode page.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: true },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import ModalHeader from "../modal/ModalHeader.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function mountHeader(overrides: Record<string, unknown> = {}): {
  target: HTMLElement;
  onClose: ReturnType<typeof vi.fn>;
} {
  const onClose = vi.fn();
  const target = mountSvelte(ModalHeader, {
    title: "Titre de la modale",
    onClose,
    ...overrides,
  });
  return { target, onClose };
}

function headerButton(
  target: HTMLElement,
  ariaLabel: string,
): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    `button[aria-label="${ariaLabel}"]`,
  );
}

describe("ModalHeader — viewport mobile", () => {
  afterEach(() => cleanupSvelte());

  it("mode dialogue : croix « Fermer » présente, aucun chevron « Retour », même avec showBackButton", () => {
    const { target, onClose } = mountHeader({
      presentation: "dialog",
      showBackButton: true,
    });

    const fermer = headerButton(target, "Fermer");
    expect(fermer).not.toBeNull();
    expect(headerButton(target, "Retour")).toBeNull();

    fermer!.click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("mode page (défaut) : chevron « Retour » présent, aucune croix « Fermer »", () => {
    const { target, onClose } = mountHeader();

    const retour = headerButton(target, "Retour");
    expect(retour).not.toBeNull();
    expect(headerButton(target, "Fermer")).toBeNull();

    retour!.click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("dismissible={false} en mode dialogue : ni croix ni chevron", () => {
    const { target } = mountHeader({
      presentation: "dialog",
      dismissible: false,
    });

    expect(headerButton(target, "Fermer")).toBeNull();
    expect(headerButton(target, "Retour")).toBeNull();
  });
});
