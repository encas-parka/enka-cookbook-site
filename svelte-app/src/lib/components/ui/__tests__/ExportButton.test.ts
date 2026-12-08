/**
 * @vitest-environment jsdom
 */

/**
 * ExportButton — bouton d'export isolé des pages d'édition.
 *
 * Contrat : la variante porte l'accent (`primary` par défaut, `outline` dans
 * le dock), `dockIcon` pose le marqueur qui masque le libellé dans la barre
 * et `ariaLabel` donne alors le nom accessible ; le clic exécute `onSelect`.
 *
 * Seam : composant réel monté seul, entrée réelle ; aucune assertion de
 * géométrie (jsdom sans layout, docs/svelte-app-testing.md).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { FileText } from "@lucide/svelte";
import { flushSync } from "svelte";
import ExportButton from "../ExportButton.svelte";
import type { ExportEntry } from "../export-entry";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function makeEntry(onSelect: () => void = () => {}): ExportEntry {
  return { id: "markdown", label: "Exporter", icon: FileText, onSelect };
}

function button(target: HTMLElement): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>("button");
  if (!el) throw new Error("Bouton introuvable");
  return el;
}

afterEach(() => cleanupSvelte());

describe("ExportButton", () => {
  it("primary par défaut : accent plein, libellé visible et nom accessible", () => {
    const target = mountSvelte(ExportButton, {
      entry: makeEntry(),
      ariaLabel: "Exporter le document",
    });
    const el = button(target);

    expect(el.classList.contains("btn-primary")).toBe(true);
    expect(el.classList.contains("btn-outline")).toBe(false);
    expect(el.textContent?.trim()).toBe("Exporter");
    expect(el.getAttribute("aria-label")).toBe("Exporter le document");
    expect(el.hasAttribute("title")).toBe(false);
    expect(el.hasAttribute("data-dock-icon")).toBe(false);
  });

  it("outline + dockIcon : variante du dock et marqueur d'icône", () => {
    const target = mountSvelte(ExportButton, {
      entry: makeEntry(),
      variant: "outline",
      dockIcon: true,
      ariaLabel: "Exporter la réservation en Markdown",
    });
    const el = button(target);

    expect(el.classList.contains("btn-outline")).toBe(true);
    expect(el.classList.contains("btn-primary")).toBe(false);
    expect(el.hasAttribute("data-dock-icon")).toBe(true);
    expect(el.getAttribute("aria-label")).toBe(
      "Exporter la réservation en Markdown",
    );
    // Le libellé reste dans le DOM : la barre le masque en CSS.
    expect(el.textContent?.trim()).toBe("Exporter");
  });

  it("iconOnly : cercle outline, libellé hors du DOM, nom par aria-label et title", () => {
    const target = mountSvelte(ExportButton, {
      entry: makeEntry(),
      variant: "outline",
      iconOnly: true,
      ariaLabel: "Exporter la recette en Markdown",
    });
    const el = button(target);

    expect(el.classList.contains("btn-circle")).toBe(true);
    expect(el.classList.contains("btn-outline")).toBe(true);
    expect(el.textContent?.trim()).toBe("");
    expect(el.getAttribute("aria-label")).toBe(
      "Exporter la recette en Markdown",
    );
    expect(el.getAttribute("title")).toBe("Exporter la recette en Markdown");
  });

  it("iconOnly sans ariaLabel : le libellé d'entrée porte le nom et le title", () => {
    const target = mountSvelte(ExportButton, {
      entry: makeEntry(),
      iconOnly: true,
    });
    const el = button(target);

    expect(el.getAttribute("aria-label")).toBe("Exporter");
    expect(el.getAttribute("title")).toBe("Exporter");
  });

  it("disabled désactive le bouton", () => {
    const target = mountSvelte(ExportButton, {
      entry: makeEntry(),
      disabled: true,
    });

    expect(button(target).disabled).toBe(true);
  });

  it("le clic exécute l'action de l'entrée", () => {
    const onSelect = vi.fn();
    const target = mountSvelte(ExportButton, { entry: makeEntry(onSelect) });

    button(target).click();
    flushSync();

    expect(onSelect).toHaveBeenCalledOnce();
  });
});
