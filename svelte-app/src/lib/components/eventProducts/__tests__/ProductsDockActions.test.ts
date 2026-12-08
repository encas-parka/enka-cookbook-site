/**
 * @vitest-environment jsdom
 */

/**
 * ProductsDockActions — bascule de vue et overflow de la barre Produits.
 *
 * Contrat : le toggle de la barre est une bascule (`aria-pressed`), son
 * icône reflète le mode courant et son nom accessible annonce l'action ; le
 * menu « Plus d'actions » porte les trois entrées libellées (Markdown, CSV,
 * impression) et chaque choix exécute son handler puis ferme le menu.
 *
 * Seam : la sonde compose la config comme la page (barre pleine, composant
 * d'actions réel) et monte la barre réelle à côté — jamais le montage complet
 * de la page (finding 26-11-27_debt_eventproducts-journey-composite). Les
 * assertions portent la structure, les noms accessibles et l'état, jamais la
 * géométrie (jsdom sans layout, docs/svelte-app-testing.md).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import ProductsDockProbe, {
  productsDockProbe,
} from "./ProductsDockProbe.svelte";

function toolbar(target: HTMLElement): HTMLElement {
  const el = target.querySelector<HTMLElement>('[role="toolbar"]');
  if (!el) throw new Error("Barre introuvable");
  return el;
}

function viewToggle(target: HTMLElement): HTMLButtonElement {
  const el = toolbar(target).querySelector<HTMLButtonElement>(
    "button[data-dock-icon][aria-pressed]",
  );
  if (!el) throw new Error("Bascule de vue introuvable");
  return el;
}

function overflow(target: HTMLElement): HTMLDetailsElement {
  const el =
    toolbar(target).querySelector<HTMLDetailsElement>("details.dropdown");
  if (!el) throw new Error("Menu d'overflow introuvable");
  return el;
}

function menuEntries(details: HTMLDetailsElement): HTMLButtonElement[] {
  return [
    ...details.querySelectorAll<HTMLButtonElement>(".dropdown-content button"),
  ];
}

beforeEach(() => {
  navBarStore.setCurrentPath("/test");
  navBarStore.reset();
  panelTriggerStore.reset();
  productsDockProbe.exportText = vi.fn();
  productsDockProbe.exportExcel = vi.fn();
  productsDockProbe.print = vi.fn();
});

afterEach(() => cleanupSvelte());

describe("ProductsDockActions — bascule carte / compact", () => {
  it("reflète le mode courant et annonce l'action, en barre pleine", () => {
    const target = mountSvelte(ProductsDockProbe);
    const toggle = viewToggle(target);

    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe("Passer en vue compacte");
    // Icône seule du dock : tooltip vers le haut, pas de `title` natif.
    expect(toggle.getAttribute("data-tip")).toBe("Passer en vue compacte");
    expect(toggle.classList.contains("tooltip-top")).toBe(true);
    expect(toggle.hasAttribute("title")).toBe(false);
  });

  it("le clic bascule l'état et le nom accessible", () => {
    const target = mountSvelte(ProductsDockProbe);
    const toggle = viewToggle(target);

    toggle.click();
    flushSync();

    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Passer en vue cartes");

    toggle.click();
    flushSync();

    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe("Passer en vue compacte");
  });
});

describe("ProductsDockActions — overflow Plus d'actions", () => {
  it("porte le déclencheur marqué et les trois entrées libellées dans l'ordre", () => {
    const target = mountSvelte(ProductsDockProbe);
    const details = overflow(target);
    const summary = details.querySelector("summary");

    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.hasAttribute("data-dock-icon")).toBe(true);
    expect(summary?.hasAttribute("data-dock-overflow")).toBe(true);
    expect(summary?.getAttribute("data-tip")).toBe("Plus d'actions");
    expect(summary?.classList.contains("tooltip-top")).toBe(true);
    // Le burger est le dernier item et poussé au bord droit.
    const actionsRegion = toolbar(target).querySelector(
      ".page-action-dock__actions",
    );
    expect(actionsRegion?.lastElementChild).toBe(details);
    expect(
      menuEntries(details).map((entry) => entry.textContent?.trim()),
    ).toEqual(["Exporter en Markdown", "Exporter en CSV (Excel)", "Imprimer"]);
  });

  it("chaque entrée exécute son handler et referme le menu", () => {
    const target = mountSvelte(ProductsDockProbe);
    const details = overflow(target);

    const choose = (label: string) => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
      flushSync();
      const entry = menuEntries(details).find(
        (button) => button.textContent?.trim() === label,
      );
      if (!entry) throw new Error(`Entrée « ${label} » introuvable`);
      entry.click();
      flushSync();
      expect(details.open).toBe(false);
    };

    choose("Exporter en Markdown");
    expect(productsDockProbe.exportText).toHaveBeenCalledOnce();

    choose("Exporter en CSV (Excel)");
    expect(productsDockProbe.exportExcel).toHaveBeenCalledOnce();

    choose("Imprimer");
    expect(productsDockProbe.print).toHaveBeenCalledOnce();

    expect(productsDockProbe.exportText).toHaveBeenCalledOnce();
    expect(productsDockProbe.exportExcel).toHaveBeenCalledOnce();
  });
});
