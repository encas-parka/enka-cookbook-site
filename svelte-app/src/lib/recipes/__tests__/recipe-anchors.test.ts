/** @vitest-environment happy-dom */

/**
 * scrollToAnchor — défilement commun des liens internes de la fiche recette.
 *
 * Contrats : la cible présente est atteinte avec un défilement animé et
 * l'événement est consommé ; sans cible, l'événement reste au navigateur
 * (repli natif) ; `prefers-reduced-motion` coupe l'animation.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { scrollToAnchor } from "../recipe-anchors";

let target: HTMLElement | null = null;

function appendTarget(id: string): HTMLElement {
  const element = document.createElement("div");
  element.id = id;
  document.body.appendChild(element);
  target = element;
  return element;
}

afterEach(() => {
  target?.remove();
  target = null;
  vi.restoreAllMocks();
});

describe("scrollToAnchor", () => {
  it("défile jusqu'à la cible et consomme l'événement", () => {
    const destination = appendTarget("recipe-estimates");
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    const event = new MouseEvent("click", { cancelable: true });

    scrollToAnchor("recipe-estimates", event);

    expect(event.defaultPrevented).toBe(true);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.instances[0]).toBe(destination);
    expect(scrollSpy).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("laisse l'événement au natif quand la cible est absente", () => {
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    const event = new MouseEvent("click", { cancelable: true });

    scrollToAnchor("ancre-introuvable", event);

    expect(event.defaultPrevented).toBe(false);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("respecte prefers-reduced-motion en coupant l'animation", () => {
    appendTarget("recipe-estimates");
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);

    scrollToAnchor(
      "recipe-estimates",
      new MouseEvent("click", { cancelable: true }),
    );

    expect(scrollSpy).toHaveBeenCalledWith({
      behavior: "auto",
      block: "start",
    });
  });
});
