/**
 * @vitest-environment jsdom
 */

/**
 * tooltip — primitive en top layer.
 *
 * Contrat : une bulle `popover="manual"` unique (singleton module), `aria-hidden`
 * et `pointer-events: none`, créée au premier affichage et retirée quand plus
 * aucun déclencheur n'en porte. Survol pointeur fin après 300 ms, focus
 * `:focus-visible` immédiat, masquage sur sortie, blur, Échap, scroll, resize et
 * `pointerdown`/clic. Le nom accessible (`aria-label`) reste l'affaire du
 * composant, jamais de la primitive (docs/ui-conventions.md, invariant 11).
 *
 * Seam : attachement réel sur un nœud DOM, sans composant — jsdom sans layout,
 * donc la géométrie n'est assertée qu'avec des rectangles simulés et une frame
 * synchrone (docs/svelte-app-testing.md).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tooltip, type TooltipOptions } from "../tooltip.svelte";

function makeButton(label = "Exporter"): HTMLButtonElement {
  const button = document.createElement("button");
  button.setAttribute("aria-label", label);
  document.body.appendChild(button);
  return button;
}

function rect(
  top: number,
  left: number,
  width: number,
  height: number,
): DOMRect {
  return {
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function bubbleEl(): HTMLDivElement | null {
  return document.querySelector<HTMLDivElement>(".floating-tooltip");
}

const cleanups: Array<() => void> = [];

function attach(node: HTMLElement, options: TooltipOptions): void {
  const cleanup = tooltip(options)(node);
  if (typeof cleanup === "function") cleanups.push(cleanup);
}

function hover(button: HTMLElement): void {
  button.dispatchEvent(new Event("pointerenter"));
  vi.advanceTimersByTime(300);
}

beforeEach(() => {
  document.body.innerHTML = "";
  vi.useFakeTimers();
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("tooltip", () => {
  it("crée la bulle au survol après 300 ms, en top layer", () => {
    const button = makeButton();
    attach(button, { text: "Exporter" });

    expect(bubbleEl()).toBeNull();

    button.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(299);
    expect(bubbleEl()).toBeNull();

    vi.advanceTimersByTime(1);
    const bubble = bubbleEl();
    expect(bubble).not.toBeNull();
    expect(bubble!.textContent).toBe("Exporter");
    expect(bubble!.classList.contains("floating-tooltip")).toBe(true);
    expect(bubble!.getAttribute("popover")).toBe("manual");
    expect(bubble!.getAttribute("aria-hidden")).toBe("true");
    expect(bubble!.hasAttribute("role")).toBe(false);
    expect(button.hasAttribute("data-tip")).toBe(false);
    expect(button.classList.contains("tooltip")).toBe(false);
  });

  it("positionne la bulle selon le placement demandé, centrée sur le déclencheur", () => {
    const button = makeButton();
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
      rect(300, 100, 44, 44),
    );
    vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockReturnValue(
      rect(0, 0, 120, 40),
    );
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });

    attach(button, { text: "Exporter", placement: "bottom" });
    hover(button);

    const bubble = bubbleEl();
    expect(bubble!.style.position).toBe("fixed");
    // bottom : sous le déclencheur (300 + 44 + 6), centré horizontalement.
    expect(bubble!.style.top).toBe("350px");
    expect(bubble!.style.left).toBe("62px");
    expect(bubble!.style.right).toBe("auto");
    expect(bubble!.style.bottom).toBe("auto");
  });

  it("affiche immédiatement au focus :focus-visible", () => {
    const button = makeButton();
    const matches = button.matches.bind(button);
    vi.spyOn(button, "matches").mockImplementation((selector: string) =>
      selector === ":focus-visible" ? true : matches(selector),
    );

    attach(button, { text: "Exporter" });
    button.dispatchEvent(new FocusEvent("focusin"));

    expect(bubbleEl()?.textContent).toBe("Exporter");
  });

  it("n'affiche pas au focus sans :focus-visible", () => {
    const button = makeButton();
    attach(button, { text: "Exporter" });

    button.dispatchEvent(new FocusEvent("focusin"));

    expect(bubbleEl()).toBeNull();
  });

  it("n'affiche pas quand le survol est interrompu avant le délai", () => {
    const button = makeButton();
    attach(button, { text: "Exporter" });

    button.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(200);
    button.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(500);

    expect(bubbleEl()).toBeNull();
  });

  it("masque sur sortie, blur, Échap, scroll, resize et pointerdown", () => {
    const button = makeButton();
    attach(button, { text: "Exporter" });

    hover(button);
    button.dispatchEvent(new Event("pointerleave"));
    expect(bubbleEl()?.style.display).toBe("none");

    hover(button);
    button.dispatchEvent(new FocusEvent("focusout"));
    expect(bubbleEl()?.style.display).toBe("none");

    hover(button);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(bubbleEl()?.style.display).toBe("none");

    hover(button);
    window.dispatchEvent(new Event("scroll"));
    expect(bubbleEl()?.style.display).toBe("none");

    hover(button);
    window.dispatchEvent(new Event("resize"));
    expect(bubbleEl()?.style.display).toBe("none");

    hover(button);
    document.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(bubbleEl()?.style.display).toBe("none");
  });

  it("ne montre qu'un tooltip à la fois (singleton)", () => {
    const first = makeButton("Premier");
    const second = makeButton("Second");
    attach(first, { text: "Premier" });
    attach(second, { text: "Second" });

    hover(first);
    expect(bubbleEl()?.textContent).toBe("Premier");

    hover(second);
    expect(document.querySelectorAll(".floating-tooltip")).toHaveLength(1);
    expect(bubbleEl()?.textContent).toBe("Second");
    expect(bubbleEl()?.style.display).toBe("block");
  });

  it("n'affiche rien au pointeur grossier, l'aria-label reste seul", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query === "(hover: none)",
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    const button = makeButton("Exporter la recette");

    attach(button, { text: "Exporter" });
    button.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(400);

    expect(bubbleEl()).toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Exporter la recette");
  });

  it("suit un libellé qui change au réattachement", () => {
    const button = makeButton();
    const cleanup = tooltip({
      text: "Ajouter aux favoris",
      placement: "top",
    })(button);
    if (typeof cleanup === "function") cleanup();

    attach(button, { text: "Retirer des favoris", placement: "top" });
    hover(button);

    expect(bubbleEl()?.textContent).toBe("Retirer des favoris");
  });

  it("ne touche pas au nom accessible", () => {
    const button = makeButton("Exporter la recette");
    attach(button, { text: "Exporter", placement: "bottom" });

    expect(button.getAttribute("aria-label")).toBe("Exporter la recette");
  });

  it("retire la bulle du DOM au démontage du dernier déclencheur", () => {
    const button = makeButton();
    const cleanup = tooltip({ text: "Exporter" })(button);
    if (typeof cleanup !== "function") throw new Error("Cleanup attendu");

    hover(button);
    expect(bubbleEl()).not.toBeNull();

    cleanup();
    expect(bubbleEl()).toBeNull();
    expect(() => window.dispatchEvent(new Event("scroll"))).not.toThrow();
  });
});
