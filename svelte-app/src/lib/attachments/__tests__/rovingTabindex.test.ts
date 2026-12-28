/**
 * @vitest-environment happy-dom
 */

/**
 * `rovingTabindex` — un seul arrêt Tab par groupe, flèches pour circuler.
 * Contrat observable : le `tabindex` des items et le focus déplacé par
 * clavier ; aucun test de classe ou de style.
 */
import { afterEach, describe, expect, it } from "vitest";
import { rovingTabindex } from "../rovingTabindex.svelte";

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = "";
});

function makeGroup(): { container: HTMLElement; buttons: HTMLButtonElement[] } {
  const container = document.createElement("div");
  container.setAttribute("role", "toolbar");
  container.innerHTML = `
    <button type="button" data-roving-item>A</button>
    <button type="button" data-roving-item disabled>B</button>
    <button type="button" data-roving-item>C</button>
  `;
  document.body.appendChild(container);
  const buttons = Array.from(container.querySelectorAll("button"));
  cleanup = rovingTabindex()(container);
  return { container, buttons };
}

function press(container: HTMLElement, target: HTMLElement, key: string): void {
  target.focus();
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

describe("rovingTabindex", () => {
  it("un seul item tabulable, les items désactivés exclus", () => {
    const { buttons } = makeGroup();
    expect(buttons[0].getAttribute("tabindex")).toBe("0");
    expect(buttons[1].getAttribute("tabindex")).toBeNull();
    expect(buttons[2].getAttribute("tabindex")).toBe("-1");
  });

  it("ArrowRight saute le bouton désactivé et rend le focus au suivant", () => {
    const { container, buttons } = makeGroup();
    press(container, buttons[0], "ArrowRight");
    expect(document.activeElement).toBe(buttons[2]);
    expect(buttons[0].getAttribute("tabindex")).toBe("-1");
    expect(buttons[2].getAttribute("tabindex")).toBe("0");
  });

  it("ArrowLeft revient au premier et Home/End bornent la course", () => {
    const { container, buttons } = makeGroup();
    press(container, buttons[2], "ArrowLeft");
    expect(document.activeElement).toBe(buttons[0]);
    press(container, buttons[0], "End");
    expect(document.activeElement).toBe(buttons[2]);
    press(container, buttons[2], "Home");
    expect(document.activeElement).toBe(buttons[0]);
  });
});
