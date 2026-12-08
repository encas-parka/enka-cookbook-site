/**
 * @vitest-environment jsdom
 */

/**
 * EventMaterielDockActions — menu « Plus d'actions » de la barre Matériel.
 *
 * Contrat : la barre pleine rend le magnifier puis le menu marqué ; le menu
 * porte, dans cet ordre, l'export Markdown, l'export CSV, l'impression, l'ajout
 * d'item, les ajouts multiples (catalogue) et l'import d'équipe (une ou
 * plusieurs équipes, avec la mention de réservation existante). Chaque choix
 * exécute son handler puis referme le menu. Le slot de recherche est intégré
 * à la barre : le magnifier remplace le contenu par `[←][input]`, et Échap
 * revient au dock en gardant la requête.
 *
 * Seam : la sonde compose la config comme la page (barre pleine, `dockSearch`
 * et composant d'actions réel) et monte la barre réelle à côté. Les assertions
 * portent la structure, les noms accessibles et l'état, jamais la géométrie
 * (jsdom sans layout, docs/svelte-app-testing.md).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import EventMaterielDockProbe, {
  eventMaterielDockProbe,
} from "./EventMaterielDockProbe.svelte";

function toolbar(target: HTMLElement): HTMLElement {
  const el = target.querySelector<HTMLElement>('[role="toolbar"]');
  if (!el) throw new Error("Barre introuvable");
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

function entryLabels(details: HTMLDetailsElement): string[] {
  return menuEntries(details).map((entry) => entry.textContent?.trim() ?? "");
}

function openMenu(details: HTMLDetailsElement): void {
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
}

/** Clique l'entrée dont le libellé satisfait `matches`, puis vérifie la fermeture. */
function choose(
  details: HTMLDetailsElement,
  matches: (label: string) => boolean,
) {
  openMenu(details);
  const entry = menuEntries(details).find((button) =>
    matches(button.textContent?.trim() ?? ""),
  );
  if (!entry) throw new Error("Entrée d'overflow introuvable");
  entry.click();
  flushSync();
  expect(details.open).toBe(false);
}

beforeEach(() => {
  navBarStore.setCurrentPath("/test");
  navBarStore.reset();
  panelTriggerStore.reset();
  eventMaterielDockProbe.teams = [
    { id: "team-cuisine", name: "Cuisine", hasReservation: false },
    { id: "team-salle", name: "Salle", hasReservation: true },
  ];
  eventMaterielDockProbe.canEdit = true;
  eventMaterielDockProbe.exportText = vi.fn();
  eventMaterielDockProbe.exportExcel = vi.fn();
  eventMaterielDockProbe.print = vi.fn();
  eventMaterielDockProbe.addItem = vi.fn();
  eventMaterielDockProbe.openCatalog = vi.fn();
  eventMaterielDockProbe.importTeam = vi.fn();
  eventMaterielDockProbe.search = vi.fn();
});

afterEach(() => cleanupSvelte());

describe("EventMaterielDockActions — overflow Plus d'actions", () => {
  it("rend une barre pleine et un déclencheur marqué, nommé", () => {
    const target = mountSvelte(EventMaterielDockProbe);
    const summary = overflow(target).querySelector("summary");

    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.hasAttribute("data-dock-icon")).toBe(true);
    expect(summary?.hasAttribute("data-dock-overflow")).toBe(true);
    expect(
      toolbar(target).querySelector(".page-action-dock__actions")
        ?.lastElementChild,
    ).toBe(overflow(target));
  });

  it("porte les six portes d'entrée dans l'ordre, équipes multiples", () => {
    const target = mountSvelte(EventMaterielDockProbe);
    const details = overflow(target);
    const labels = entryLabels(details);

    expect(labels.slice(0, 5)).toEqual([
      "Exporter en Markdown",
      "Exporter en CSV (Excel)",
      "Imprimer",
      "Ajouter un item",
      "Ajouts multiples (catalogue)",
    ]);
    expect(details.querySelector(".menu-title")?.textContent?.trim()).toBe(
      "Importer depuis",
    );
    expect(labels.slice(5)).toHaveLength(2);
    expect(labels[5]).toBe("Cuisine");
    expect(labels[6]).toContain("Salle");
    expect(labels[6]).toContain("(résa.)");
  });

  it("chaque entrée exécute son handler et referme le menu", () => {
    const target = mountSvelte(EventMaterielDockProbe);
    const details = overflow(target);

    choose(details, (label) => label === "Exporter en Markdown");
    expect(eventMaterielDockProbe.exportText).toHaveBeenCalledOnce();

    choose(details, (label) => label === "Exporter en CSV (Excel)");
    expect(eventMaterielDockProbe.exportExcel).toHaveBeenCalledOnce();

    choose(details, (label) => label === "Imprimer");
    expect(eventMaterielDockProbe.print).toHaveBeenCalledOnce();

    choose(details, (label) => label === "Ajouter un item");
    expect(eventMaterielDockProbe.addItem).toHaveBeenCalledOnce();

    choose(details, (label) => label === "Ajouts multiples (catalogue)");
    expect(eventMaterielDockProbe.openCatalog).toHaveBeenCalledOnce();

    choose(details, (label) => label === "Cuisine");
    expect(eventMaterielDockProbe.importTeam).toHaveBeenCalledWith(
      "team-cuisine",
    );

    choose(details, (label) => label.startsWith("Salle"));
    expect(eventMaterielDockProbe.importTeam).toHaveBeenCalledWith(
      "team-salle",
    );

    expect(eventMaterielDockProbe.importTeam).toHaveBeenCalledTimes(2);
  });

  it("mono-équipe : une entrée nommée, import sans identifiant explicite", () => {
    eventMaterielDockProbe.teams = [
      { id: "team-cuisine", name: "Cuisine", hasReservation: false },
    ];
    const target = mountSvelte(EventMaterielDockProbe);
    const details = overflow(target);

    expect(entryLabels(details).slice(5)).toEqual(["Importer depuis Cuisine"]);

    choose(details, (label) => label === "Importer depuis Cuisine");
    expect(eventMaterielDockProbe.importTeam).toHaveBeenCalledWith(undefined);
  });

  it("sans équipe : aucune entrée d'import", () => {
    eventMaterielDockProbe.teams = [];
    const target = mountSvelte(EventMaterielDockProbe);
    const details = overflow(target);

    expect(entryLabels(details)).toHaveLength(5);
    expect(details.querySelector(".menu-title")).toBeNull();
  });

  it("sans droit d'édition : seules les actions sans écriture restent visibles", () => {
    eventMaterielDockProbe.canEdit = false;
    const target = mountSvelte(EventMaterielDockProbe);
    const details = overflow(target);

    // Exports et impression ne créent rien : ils restent ouverts à tous.
    expect(entryLabels(details)).toEqual([
      "Exporter en Markdown",
      "Exporter en CSV (Excel)",
      "Imprimer",
    ]);
    expect(details.querySelector(".menu-title")).toBeNull();

    choose(details, (label) => label === "Exporter en Markdown");
    expect(eventMaterielDockProbe.exportText).toHaveBeenCalledOnce();
    expect(eventMaterielDockProbe.addItem).not.toHaveBeenCalled();
    expect(eventMaterielDockProbe.openCatalog).not.toHaveBeenCalled();
    expect(eventMaterielDockProbe.importTeam).not.toHaveBeenCalled();
  });
});

describe("EventMaterielDockActions — recherche intégrée", () => {
  const magnifier = (root: ParentNode) =>
    root.querySelector<HTMLButtonElement>(
      'button[aria-label="Rechercher dans le matériel"]',
    );

  it("le magnifier remplace le dock par [←][input] ; Échap revient en gardant la requête", async () => {
    const target = mountSvelte(EventMaterielDockProbe);
    const bar = toolbar(target);
    const trigger = magnifier(bar);
    expect(trigger).not.toBeNull();

    trigger!.click();
    flushSync();

    const row = target.querySelector<HTMLElement>(".page-action-dock__search");
    expect(row).not.toBeNull();
    // Le contenu normal (déclencheur, actions) est remplacé.
    expect(target.querySelector(".page-action-dock__actions")).toBeNull();
    expect(
      row!.querySelector('button[aria-label="Quitter la recherche"]'),
    ).not.toBeNull();
    const input = row!.querySelector<HTMLInputElement>("input");
    expect(input?.getAttribute("placeholder")).toBe("Rechercher du matériel…");

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(input);
    });

    input!.value = "ampoule";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(eventMaterielDockProbe.search).toHaveBeenCalledWith("ampoule");

    input!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();

    expect(target.querySelector(".page-action-dock__search")).toBeNull();
    // Requête conservée : le magnifier revient actif, focus rendu.
    const restored = magnifier(bar);
    expect(restored?.getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(restored);
    });
    expect(target.querySelector(".page-action-dock__actions")).not.toBeNull();
  });

  it("← quitte le mode recherche en gardant la requête", async () => {
    const target = mountSvelte(EventMaterielDockProbe);
    magnifier(target)!.click();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      ".page-action-dock__search input",
    );
    input!.value = "casserole";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    const back = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Quitter la recherche"]',
    );
    expect(back).not.toBeNull();
    back!.click();
    flushSync();

    expect(target.querySelector(".page-action-dock__search")).toBeNull();
    const restored = magnifier(target);
    expect(restored?.getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(restored);
    });
  });

  it("X efface la saisie sans quitter le mode recherche", () => {
    const target = mountSvelte(EventMaterielDockProbe);
    magnifier(target)!.click();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      ".page-action-dock__search input",
    );
    input!.value = "ampoule";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    const clear = target.querySelector<HTMLButtonElement>(
      '[data-action="clear-search"]',
    );
    expect(clear).not.toBeNull();
    clear!.click();
    flushSync();

    expect(eventMaterielDockProbe.search).toHaveBeenLastCalledWith("");
    // On reste dans le mode recherche, champ vide.
    expect(target.querySelector(".page-action-dock__search")).not.toBeNull();
    expect(
      target.querySelector<HTMLInputElement>(".page-action-dock__search input")
        ?.value,
    ).toBe("");
  });
});
