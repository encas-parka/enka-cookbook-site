/**
 * @vitest-environment jsdom
 */

/**
 * ExportMenu — menu d'export alimenté par le modèle `ExportEntry`.
 *
 * Contrat : les entrées rendues suivent l'ordre du modèle et chaque choix
 * exécute son `onSelect` puis referme le menu ; `extra` s'ajoute après les
 * exports. Le déclencheur dépend de `label` : icône + « Exporter » sans nom
 * accessible (header), bouton « … » nommé quand `label` est fourni (dock).
 *
 * Seam : composant réel monté seul ; `extra` est un snippet brut comme dans
 * `ActionMenu.test.ts`. Aucune assertion de géométrie (jsdom sans layout).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { FileSpreadsheet, FileText, Printer } from "@lucide/svelte";
import { createRawSnippet, flushSync } from "svelte";
import ExportMenu from "../ExportMenu.svelte";
import type { ExportEntry } from "../export-entry";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

const extra = createRawSnippet(() => ({
  render: () =>
    '<li><button type="button" data-action="extra">Imprimer</button></li>',
}));

function makeEntries(onSelect = vi.fn()): ExportEntry[] {
  return [
    {
      id: "markdown",
      label: "Texte (Markdown)",
      icon: FileText,
      onSelect,
    },
    {
      id: "csv",
      label: "CSV (Excel)",
      icon: FileSpreadsheet,
      onSelect,
    },
  ];
}

function details(target: HTMLElement): HTMLDetailsElement {
  const el = target.querySelector<HTMLDetailsElement>("details");
  if (!el) throw new Error("Menu introuvable");
  return el;
}

function entries(details: HTMLDetailsElement): HTMLButtonElement[] {
  return [
    ...details.querySelectorAll<HTMLButtonElement>(".dropdown-content button"),
  ];
}

function openMenu(el: HTMLDetailsElement): void {
  el.open = true;
  el.dispatchEvent(new Event("toggle"));
  flushSync();
}

afterEach(() => cleanupSvelte());

describe("ExportMenu — déclencheur", () => {
  it("header sans label : icône + « Exporter », sans nom accessible redondant", () => {
    const target = mountSvelte(ExportMenu, {
      entries: makeEntries(),
      triggerClass: "btn btn-primary btn-sm",
    });
    const summary = details(target).querySelector("summary");

    expect(summary?.textContent?.trim()).toBe("Exporter");
    expect(summary?.getAttribute("aria-label")).toBeNull();
    expect(summary?.classList.contains("btn-primary")).toBe(true);
  });

  it("dock avec label : bouton « … » nommé et marqueurs de barre", () => {
    const target = mountSvelte(ExportMenu, {
      entries: makeEntries(),
      label: "Plus d'actions",
      triggerAttrs: { "data-dock-icon": "", "data-dock-overflow": "" },
    });
    const summary = details(target).querySelector("summary");

    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.textContent?.trim()).toBe("");
    expect(summary?.hasAttribute("data-dock-icon")).toBe(true);
    expect(summary?.hasAttribute("data-dock-overflow")).toBe(true);
  });
});

describe("ExportMenu — entrées", () => {
  it("rend les entrées dans l'ordre du modèle", () => {
    const target = mountSvelte(ExportMenu, { entries: makeEntries() });

    expect(
      entries(details(target)).map((el) => el.textContent?.trim()),
    ).toEqual(["Texte (Markdown)", "CSV (Excel)"]);
  });

  it("place `extra` après les entrées d'export", () => {
    const target = mountSvelte(ExportMenu, {
      entries: makeEntries(),
      extra,
    });

    expect(
      entries(details(target)).map((el) => el.textContent?.trim()),
    ).toEqual(["Texte (Markdown)", "CSV (Excel)", "Imprimer"]);
  });

  it("chaque choix exécute son action et referme le menu", () => {
    const first = vi.fn();
    const second = vi.fn();
    const target = mountSvelte(ExportMenu, {
      entries: [
        {
          id: "markdown",
          label: "Texte (Markdown)",
          icon: FileText,
          onSelect: first,
        },
        {
          id: "csv",
          label: "CSV (Excel)",
          icon: FileSpreadsheet,
          onSelect: second,
        },
      ],
    });
    const menu = details(target);

    openMenu(menu);
    entries(menu)[0].click();
    flushSync();

    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    expect(menu.open).toBe(false);
  });
});
