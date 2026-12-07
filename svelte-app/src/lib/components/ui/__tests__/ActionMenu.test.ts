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

const customTrigger = createRawSnippet(() => ({
  render: () => '<span data-trigger="custom">Onglets</span>',
}));

function mountMenu(overrides: Record<string, unknown> = {}): HTMLElement {
  return mountSvelte(ActionMenu, {
    label: "Plus d'actions",
    items,
    ...overrides,
  });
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

  it("accepte un déclencheur personnalisé sans aria-label", () => {
    const target = mountMenu({ trigger: customTrigger, label: undefined });
    const summary = target.querySelector("summary");

    expect(target.querySelector('[data-trigger="custom"]')).not.toBeNull();
    expect(summary?.hasAttribute("aria-label")).toBe(false);
  });

  it("applique l'ancrage et la classe du menu", () => {
    const target = mountMenu({ align: "center", menuClass: "w-48" });

    expect(
      target.querySelector("details")?.classList.contains("dropdown-center"),
    ).toBe(true);
    expect(target.querySelector("ul")?.classList.contains("w-48")).toBe(true);
  });

  it("menu de dock (marqueur data-dock-overflow) : popover manual, is-open piloté par l'ouverture", () => {
    const target = mountMenu({ triggerAttrs: { "data-dock-overflow": "" } });
    const menu = target.querySelector<HTMLUListElement>("ul");

    // Le popover est demandé ; jsdom n'implémente pas l'API, l'état équivalent
    // reste `is-open` (jamais `:popover-open` asserté en dur).
    expect(menu?.getAttribute("popover")).toBe("manual");
    expect(menu?.classList.contains("is-open")).toBe(false);

    openMenu(target);
    expect(menu?.classList.contains("is-open")).toBe(true);

    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    flushSync();
    expect(menu?.classList.contains("is-open")).toBe(false);
  });

  it("menu du header (sans marqueur) : pas de popover, ancrage relatif préservé", () => {
    const target = mountMenu();
    const menu = target.querySelector<HTMLUListElement>("ul");

    expect(menu?.hasAttribute("popover")).toBe(false);

    const details = openMenu(target);
    expect(details.classList.contains("dropdown-end")).toBe(true);
    expect(menu?.classList.contains("is-open")).toBe(false);
  });
});
