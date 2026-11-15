/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from "vitest";
import { createRawSnippet, flushSync } from "svelte";
import ActionMenu from "../ActionMenu.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

const items = createRawSnippet(() => ({
  render: () =>
    '<li><button type="button" data-action="test">Tester</button></li>',
}));

function mountMenu(): HTMLElement {
  return mountSvelte(ActionMenu, { label: "Plus d'actions", items });
}

function openMenu(target: HTMLElement): HTMLDetailsElement {
  const details = target.querySelector<HTMLDetailsElement>("details");
  if (!details) throw new Error("Menu introuvable");

  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
  return details;
}

afterEach(() => cleanupSvelte());

describe("ActionMenu", () => {
  it("rend un déclencheur accessible et les entrées", () => {
    const target = mountMenu();

    expect(
      target.querySelector('summary[aria-label="Plus d\'actions"]'),
    ).not.toBeNull();
    expect(target.querySelector('[data-action="test"]')).not.toBeNull();
  });

  it("ferme sur un clic extérieur", () => {
    const target = mountMenu();
    const details = openMenu(target);
    expect(details.open).toBe(true);

    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    flushSync();

    expect(details.open).toBe(false);
  });

  it("ferme sur Échap et rend le focus au déclencheur", () => {
    const target = mountMenu();
    const details = openMenu(target);
    const summary = details.querySelector("summary");
    target.querySelector<HTMLButtonElement>('[data-action="test"]')?.focus();

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();

    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
  });
});
