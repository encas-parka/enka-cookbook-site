/**
 * @vitest-environment happy-dom
 */

/**
 * PrintButton — utilitaire d'impression du header et de la barre d'actions.
 * Contrat : nom accessible porté par `label`, marqueur `data-dock-icon`
 * uniquement dans la barre, et clic délégué à l'appelant.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import PrintButton from "../PrintButton.svelte";

function button(target: HTMLElement): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>("button");
  if (!el) throw new Error("Bouton introuvable");
  return el;
}

afterEach(cleanupSvelte);

describe("PrintButton", () => {
  it("cercle du header : nom accessible, sans marqueur de barre", () => {
    const onclick = vi.fn();
    const target = mountSvelte(PrintButton, {
      label: "Imprimer le document",
      onclick,
    });
    const el = button(target);

    expect(el.getAttribute("aria-label")).toBe("Imprimer le document");
    expect(el.hasAttribute("data-dock-icon")).toBe(false);
    el.click();
    flushSync();
    expect(onclick).toHaveBeenCalledOnce();
  });

  it("dockIcon : marqueur de barre et même nom accessible", () => {
    const target = mountSvelte(PrintButton, {
      label: "Imprimer le document",
      dockIcon: true,
      onclick: vi.fn(),
    });
    const el = button(target);

    expect(el.hasAttribute("data-dock-icon")).toBe(true);
    expect(el.getAttribute("aria-label")).toBe("Imprimer le document");
  });
});
