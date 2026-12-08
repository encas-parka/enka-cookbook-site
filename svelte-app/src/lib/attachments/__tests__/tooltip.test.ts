/**
 * @vitest-environment jsdom
 */

/**
 * tooltip — affordance de pointeur daisyUI.
 *
 * Contrat : `data-tip` + la paire `tooltip tooltip-{placement}` sont posés au
 * montage et retirés au démontage ; le placement vaut `top` par défaut ; le
 * texte relu à chaque réattachement suit le libellé du contrôle. Le nom
 * accessible (`aria-label`) reste l'affaire du composant, jamais de la
 * primitive (docs/ui-conventions.md, invariant 11).
 *
 * Seam : attachement réel sur un nœud DOM, sans composant — jsdom sans layout,
 * donc aucune assertion de géométrie (docs/svelte-app-testing.md).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tooltip } from "../tooltip.svelte";

function makeButton(label = "Exporter"): HTMLButtonElement {
  const button = document.createElement("button");
  button.setAttribute("aria-label", label);
  document.body.appendChild(button);
  return button;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("tooltip", () => {
  it("pose data-tip et tooltip-top par défaut", () => {
    const button = makeButton();
    tooltip({ text: "Exporter" })(button);

    expect(button.getAttribute("data-tip")).toBe("Exporter");
    expect(button.classList.contains("tooltip")).toBe(true);
    expect(button.classList.contains("tooltip-top")).toBe(true);
  });

  it("respecte le placement demandé", () => {
    const button = makeButton();
    tooltip({ text: "Exporter", placement: "bottom" })(button);

    expect(button.classList.contains("tooltip-bottom")).toBe(true);
    expect(button.classList.contains("tooltip-top")).toBe(false);
  });

  it("retire ses attributs et classes au démontage", () => {
    const button = makeButton();
    const cleanup = tooltip({ text: "Exporter", placement: "top" })(button);

    cleanup?.();

    expect(button.hasAttribute("data-tip")).toBe(false);
    expect(button.classList.contains("tooltip")).toBe(false);
    expect(button.classList.contains("tooltip-top")).toBe(false);
  });

  it("suit un libellé qui change au réattachement", () => {
    const button = makeButton();
    tooltip({ text: "Ajouter aux favoris", placement: "top" })(button)?.();
    tooltip({ text: "Retirer des favoris", placement: "top" })(button);

    expect(button.getAttribute("data-tip")).toBe("Retirer des favoris");
  });

  it("ne touche pas au nom accessible", () => {
    const button = makeButton("Exporter la recette");
    tooltip({ text: "Exporter", placement: "bottom" })(button);

    expect(button.getAttribute("aria-label")).toBe("Exporter la recette");
  });
});
