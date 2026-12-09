/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach, vi } from "vitest";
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

  it("applique rootClass au conteneur details", () => {
    const target = mountMenu({ rootClass: "test-root" });
    const details = target.querySelector("details");

    expect(details?.classList.contains("test-root")).toBe(true);
  });

  it("déclencheur nommé sans tooltip daisyUI : la primitive porte la bulle", () => {
    const target = mountMenu();
    const summary = target.querySelector("summary");

    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.hasAttribute("data-tip")).toBe(false);
    expect(summary?.classList.contains("tooltip")).toBe(false);
  });

  it("au survol, la bulle suit tooltipPlacement : top en dock, bottom en header", () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(
        HTMLDivElement.prototype,
        "getBoundingClientRect",
      ).mockReturnValue({
        top: 0,
        left: 0,
        width: 200,
        height: 40,
        right: 200,
        bottom: 40,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      vi.spyOn(window, "requestAnimationFrame").mockImplementation(
        (callback) => {
          callback(0);
          return 1;
        },
      );
      const triggerRect = {
        top: 300,
        left: 100,
        width: 44,
        height: 44,
        right: 144,
        bottom: 344,
        x: 100,
        y: 300,
        toJSON: () => ({}),
      };

      const dock = mountMenu({ tooltipPlacement: "top" });
      const dockSummary = dock.querySelector("summary");
      if (!dockSummary) throw new Error("Déclencheur introuvable");
      vi.spyOn(dockSummary, "getBoundingClientRect").mockReturnValue(
        triggerRect,
      );
      dockSummary.dispatchEvent(new Event("pointerenter"));
      vi.advanceTimersByTime(300);

      const dockBubble =
        document.querySelector<HTMLElement>(".floating-tooltip");
      expect(dockBubble?.textContent).toBe("Plus d'actions");
      // top : au-dessus du déclencheur (300 - 6 - 40).
      expect(dockBubble?.style.top).toBe("254px");

      dockSummary.dispatchEvent(new Event("pointerleave"));
      cleanupSvelte();

      const header = mountMenu({ tooltipPlacement: "bottom" });
      const headerSummary = header.querySelector("summary");
      if (!headerSummary) throw new Error("Déclencheur introuvable");
      vi.spyOn(headerSummary, "getBoundingClientRect").mockReturnValue(
        triggerRect,
      );
      headerSummary.dispatchEvent(new Event("pointerenter"));
      vi.advanceTimersByTime(300);

      const headerBubble =
        document.querySelector<HTMLElement>(".floating-tooltip");
      expect(headerBubble?.textContent).toBe("Plus d'actions");
      // bottom : sous le déclencheur (300 + 44 + 6).
      expect(headerBubble?.style.top).toBe("350px");

      headerSummary.dispatchEvent(new Event("pointerleave"));
    } finally {
      cleanupSvelte();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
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
    expect(menu?.hasAttribute("data-dock-anchor")).toBe(false);

    const details = openMenu(target);
    expect(details.classList.contains("dropdown-end")).toBe(true);
    expect(menu?.classList.contains("is-open")).toBe(false);
  });

  it('anchor="trigger" : top layer, marqueur d\'ancrage et fermeture extérieure', () => {
    const target = mountMenu({ anchor: "trigger", align: "start" });
    const menu = target.querySelector<HTMLUListElement>("ul");

    expect(menu?.getAttribute("popover")).toBe("manual");
    expect(menu?.getAttribute("data-dock-anchor")).toBe("trigger");

    openMenu(target);
    expect(menu?.classList.contains("is-open")).toBe(true);

    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    flushSync();
    expect(menu?.classList.contains("is-open")).toBe(false);
  });

  it('anchor="trigger" : pose les coordonnées viewport du déclencheur au rAF', async () => {
    const target = mountMenu({ anchor: "trigger", align: "start" });
    const details = target.querySelector("details");
    const summary = details?.querySelector("summary");
    const menu = details?.querySelector<HTMLUListElement>("ul");
    if (!details || !summary || !menu) throw new Error("Menu introuvable");

    vi.spyOn(summary, "getBoundingClientRect").mockReturnValue({
      top: 600,
      left: 100,
      width: 44,
      height: 44,
      right: 144,
      bottom: 644,
      x: 100,
      y: 600,
      toJSON: () => ({}),
    });
    vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
      top: 0,
      left: 0,
      width: 200,
      height: 120,
      right: 200,
      bottom: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    openMenu(target);
    // L'attachment mesure après `showPopover`, au rAF suivant.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );

    expect(menu.style.position).toBe("fixed");
    expect(menu.style.left).toBe("100px");
    expect(menu.style.top).toBe("476px");
    expect(menu.style.right).toBe("auto");
    expect(menu.style.bottom).toBe("auto");
  });
});
