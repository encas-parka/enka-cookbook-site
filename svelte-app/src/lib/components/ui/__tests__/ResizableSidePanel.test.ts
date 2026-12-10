/**
 * @vitest-environment happy-dom
 */

/**
 * ResizableSidePanel — deux zones, une poignée accessible.
 *
 * happy-dom ne fait pas de layout : les assertions portent sur la structure, la
 * présence de la poignée et la valeur ARIA pilotée au clavier, pas sur les
 * pixels rendus.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createRawSnippet, flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import ResizableSidePanel from "../ResizableSidePanel.svelte";

const main = createRawSnippet(() => ({
  render: () => `<div data-role="main">main</div>`,
}));
const side = createRawSnippet(() => ({
  render: () => `<div data-role="side">side</div>`,
}));

function mountPanel(open: boolean): HTMLElement {
  return mountSvelte(ResizableSidePanel, { open, main, side });
}

function resizer(target: HTMLElement): HTMLElement {
  const handle = target.querySelector<HTMLElement>(
    '[data-role="comparison-resizer"]',
  );
  if (!handle) throw new Error("Poignée introuvable");
  return handle;
}

function press(handle: HTMLElement, key: string): void {
  handle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  flushSync();
}

afterEach(() => cleanupSvelte());

describe("ResizableSidePanel", () => {
  it("fermé : le contenu principal seul est rendu", () => {
    const target = mountPanel(false);

    expect(target.querySelector('[data-role="main"]')).not.toBeNull();
    expect(target.querySelector('[data-role="side"]')).toBeNull();
    expect(target.querySelector('[data-role="comparison-resizer"]')).toBeNull();
  });

  it("ouvert : les deux zones et la poignée sont rendues", () => {
    const target = mountPanel(true);

    expect(target.querySelector('[data-role="main"]')).not.toBeNull();
    expect(target.querySelector('[data-role="side"]')).not.toBeNull();

    const handle = resizer(target);
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("aria-valuenow")).toBe("440");
  });

  it("clavier : flèches, Home et End ajustent la largeur bornée", () => {
    const target = mountPanel(true);
    const handle = resizer(target);

    press(handle, "ArrowLeft");
    expect(handle.getAttribute("aria-valuenow")).toBe("456");

    press(handle, "ArrowRight");
    expect(handle.getAttribute("aria-valuenow")).toBe("440");

    press(handle, "End");
    expect(handle.getAttribute("aria-valuenow")).toBe(
      handle.getAttribute("aria-valuemax"),
    );

    press(handle, "Home");
    expect(handle.getAttribute("aria-valuenow")).toBe(
      handle.getAttribute("aria-valuemin"),
    );
  });
});
