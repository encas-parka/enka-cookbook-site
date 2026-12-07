/**
 * @vitest-environment jsdom
 */

/**
 * PageActionDock — règles de rendu de la barre d'actions mobile.
 *
 * Seam composant avec les vrais stores (singletons) : on configure les sources
 * avant le montage. Les assertions portent la structure, les noms accessibles
 * et la variante « panneau seul » ; jamais la géométrie (jsdom sans layout,
 * docs/svelte-app-testing.md).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRawSnippet, flushSync } from "svelte";
import { FunnelIcon } from "@lucide/svelte";
import PageActionDock from "../PageActionDock.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
import DockOverflowProbe, {
  dockOverflowProbe,
} from "./DockOverflowProbe.svelte";

const oneAction = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" aria-label="Enregistrer">Enregistrer</button></div>',
}));

const twoActions = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" aria-label="Exporter">Exporter</button><button type="button" class="btn" aria-label="Imprimer">Imprimer</button></div>',
}));

const pendingActions = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" aria-label="Exporter">Exporter</button><button type="button" class="btn" aria-label="Enregistrer" disabled><span class="loading loading-spinner"></span><span>Enregistrer</span></button></div>',
}));

const markedUtility = createRawSnippet(() => ({
  render: () =>
    '<div class="flex items-center gap-2"><button type="button" class="btn" data-dock-icon aria-label="Exporter"><span>Exporter</span></button><button type="button" class="btn" aria-label="Enregistrer">Enregistrer</button></div>',
}));

function registerPanel(label = "Filtres") {
  const onOpen = vi.fn();
  panelTriggerStore.register({ icon: FunnelIcon, label, onOpen });
  return onOpen;
}

function toolbar(target: HTMLElement): HTMLElement {
  const el = target.querySelector<HTMLElement>('[role="toolbar"]');
  if (!el) throw new Error("Barre introuvable");
  return el;
}

beforeEach(() => {
  navBarStore.setCurrentPath("/test");
  navBarStore.reset();
  panelTriggerStore.reset();
});

afterEach(() => cleanupSvelte());

describe("PageActionDock — surfaces", () => {
  it("ne rend rien sans action ni panneau", () => {
    const target = mountSvelte(PageActionDock, {});

    expect(target.querySelector('[role="toolbar"]')).toBeNull();
  });

  it("rend une barre nommée, masquée en impression et au-dessus du breakpoint", () => {
    navBarStore.setConfig({ actions: oneAction });
    const target = mountSvelte(PageActionDock, {});
    const bar = toolbar(target);

    expect(bar.getAttribute("aria-label")).toBe("Actions de la page");
    expect(bar.classList.contains("page-action-dock")).toBe(true);
    expect(bar.classList.contains("print:hidden")).toBe(true);
    expect(bar.classList.contains("lg:hidden")).toBe(true);
    expect(bar.classList.contains("page-action-dock--panel")).toBe(false);
  });

  it("rend chaque action du snippet avec son nom accessible", () => {
    navBarStore.setConfig({ actions: twoActions });
    const target = mountSvelte(PageActionDock, {});

    expect(target.querySelector('[aria-label="Exporter"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Imprimer"]')).not.toBeNull();
  });

  it("snippet à deux boutons : ordre DOM préservé, second désactivé avec spinner", () => {
    navBarStore.setConfig({ actions: pendingActions });
    const target = mountSvelte(PageActionDock, {});
    const buttons = [
      ...toolbar(target).querySelectorAll<HTMLButtonElement>("button"),
    ];

    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Exporter",
      "Enregistrer",
    ]);
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[1].querySelector(".loading.loading-spinner")).not.toBeNull();
  });
});

describe("PageActionDock — sources", () => {
  it("dockActions alimente la barre, sans repli sur actions", () => {
    navBarStore.setConfig({ actions: oneAction, dockActions: twoActions });
    const target = mountSvelte(PageActionDock, {});

    expect(target.querySelector('[aria-label="Exporter"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Imprimer"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Enregistrer"]')).toBeNull();
  });

  it("sans dockActions, la barre reprend actions", () => {
    navBarStore.setConfig({ actions: oneAction });
    const target = mountSvelte(PageActionDock, {});

    expect(target.querySelector('[aria-label="Enregistrer"]')).not.toBeNull();
  });
});

describe("PageActionDock — mode compact", () => {
  it("pilule ancrée à gauche, panneau en tête, nom accessible conservé", () => {
    registerPanel("Affiche");
    navBarStore.setConfig({ actions: twoActions, dockMode: "compact" });
    const target = mountSvelte(PageActionDock, {});
    const bar = toolbar(target);
    const panel = bar.querySelector(".page-action-dock__panel");
    const actionsRegion = bar.querySelector(".page-action-dock__actions");

    expect(bar.classList.contains("page-action-dock--compact")).toBe(true);
    expect(bar.classList.contains("page-action-dock--panel")).toBe(false);
    expect(panel).not.toBeNull();
    expect(actionsRegion).not.toBeNull();
    expect(
      panel!.compareDocumentPosition(actionsRegion!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(panel!.querySelector("button")?.getAttribute("aria-label")).toBe(
      "Affiche",
    );
  });

  it("mode par défaut : pas de classe compact", () => {
    navBarStore.setConfig({ actions: oneAction });
    const target = mountSvelte(PageActionDock, {});

    expect(
      toolbar(target).classList.contains("page-action-dock--compact"),
    ).toBe(false);
  });
});

describe("PageActionDock — item utilitaire marqué", () => {
  it("porte le marqueur, garde son nom accessible et son libellé textuel", () => {
    navBarStore.setConfig({ actions: markedUtility });
    const target = mountSvelte(PageActionDock, {});
    const marked = target.querySelector<HTMLButtonElement>(
      "button[data-dock-icon]",
    );

    expect(marked).not.toBeNull();
    expect(marked!.getAttribute("aria-label")).toBe("Exporter");
    // Le libellé reste dans le DOM (masqué au visuel par la portée de la
    // barre) : le nom accessible survit à la transformation en carré.
    expect(marked!.textContent?.trim()).toBe("Exporter");
    expect(
      target
        .querySelector('[aria-label="Enregistrer"]')
        ?.hasAttribute("data-dock-icon"),
    ).toBe(false);
  });
});

describe("PageActionDock — overflow Plus d'actions", () => {
  it("rend le menu et ses entrées actionnables ; le déclencheur est marqué", () => {
    dockOverflowProbe.onPrint = vi.fn();
    dockOverflowProbe.onExport = vi.fn();
    const target = mountSvelte(DockOverflowProbe);
    const bar = toolbar(target);
    const details = bar.querySelector<HTMLDetailsElement>("details.dropdown");
    expect(details).not.toBeNull();

    const summary = details!.querySelector("summary");
    expect(summary?.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(summary?.hasAttribute("data-dock-icon")).toBe(true);

    const content = details!.querySelector(".dropdown-content");
    expect(content).not.toBeNull();
    const entries = [
      ...content!.querySelectorAll<HTMLButtonElement>("button"),
    ].map((button) => button.textContent?.trim());
    expect(entries).toEqual(["Imprimer", "Exporter"]);

    details!.open = true;
    details!.dispatchEvent(new Event("toggle"));
    flushSync();
    expect(details!.open).toBe(true);

    const print = [
      ...content!.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent?.trim() === "Imprimer");
    print!.click();
    flushSync();

    expect(dockOverflowProbe.onPrint).toHaveBeenCalledOnce();
    expect(details!.open).toBe(false);
  });
});

describe("PageActionDock — slot de recherche", () => {
  it("révèle l'input au-dessus de la barre ; Échap referme et rend le focus", async () => {
    const onInput = vi.fn();
    navBarStore.setConfig({
      actions: oneAction,
      dockSearch: {
        placeholder: "Rechercher une recette",
        value: () => "",
        onInput,
      },
    });
    const target = mountSvelte(PageActionDock, {});
    const magnifier = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Rechercher"]',
    );
    expect(magnifier).not.toBeNull();

    magnifier!.click();
    flushSync();

    const row = target.querySelector<HTMLElement>(".page-action-dock__search");
    expect(row).not.toBeNull();
    const input = row!.querySelector<HTMLInputElement>("input");
    expect(input?.getAttribute("placeholder")).toBe("Rechercher une recette");

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(input);
    });

    input!.value = "quiche";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(onInput).toHaveBeenCalledWith("quiche");

    input!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();

    expect(target.querySelector(".page-action-dock__search")).toBeNull();
    expect(document.activeElement).toBe(magnifier);
  });

  it("se referme à la navigation, même de recherche à recherche", () => {
    const makeSearch = () => ({
      placeholder: "Rechercher",
      value: () => "",
      onInput: vi.fn(),
    });
    navBarStore.setConfig({ actions: oneAction, dockSearch: makeSearch() });
    const target = mountSvelte(PageActionDock, {});
    const magnifier = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Rechercher"]',
    );
    expect(magnifier).not.toBeNull();

    magnifier!.click();
    flushSync();
    expect(target.querySelector(".page-action-dock__search")).not.toBeNull();

    // Le transitoire `undefined` et le nouveau slot tombent dans le même
    // flush : seule la comparaison de chemin referme la ligne.
    navBarStore.setCurrentPath("/autre");
    navBarStore.setConfig({ actions: oneAction, dockSearch: makeSearch() });
    flushSync();

    expect(target.querySelector(".page-action-dock__search")).toBeNull();
  });
});

describe("PageActionDock — panneau", () => {
  it("panneau seul : variante compacte, déclencheur nommé, pas de zone d'actions", () => {
    registerPanel("Filtres");
    const target = mountSvelte(PageActionDock, {});
    const bar = toolbar(target);
    const panelButton = bar.querySelector<HTMLButtonElement>(
      ".page-action-dock__panel button",
    );

    expect(bar.classList.contains("page-action-dock--panel")).toBe(true);
    expect(panelButton?.textContent?.trim()).toBe("Filtres");
    expect(target.querySelector(".page-action-dock__actions")).toBeNull();
  });

  it("panneau + actions : le déclencheur précède les actions", () => {
    registerPanel();
    navBarStore.setConfig({ actions: oneAction });
    const target = mountSvelte(PageActionDock, {});
    const bar = toolbar(target);
    const panel = bar.querySelector(".page-action-dock__panel");
    const actionsRegion = bar.querySelector(".page-action-dock__actions");

    expect(panel).not.toBeNull();
    expect(actionsRegion).not.toBeNull();
    expect(
      panel!.compareDocumentPosition(actionsRegion!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(bar.classList.contains("page-action-dock--panel")).toBe(false);
  });

  // Le libellé du déclencheur est masqué au visuel dans les deux modes de la
  // barre (voir `<style>`), pas la variante panneau seul. Le nom accessible
  // reste porté par `aria-label` : c'est ce contrat-là qui se vérifie ici
  // (jsdom ne calcule pas les styles, docs/svelte-app-testing.md).
  it("déclencheur de panneau : nom accessible conservé en barre pleine largeur", () => {
    registerPanel("Réglages");
    navBarStore.setConfig({ actions: oneAction });
    const target = mountSvelte(PageActionDock, {});
    const bar = toolbar(target);
    const panelButton = bar.querySelector<HTMLButtonElement>(
      ".page-action-dock__panel button",
    );

    expect(bar.classList.contains("page-action-dock--compact")).toBe(false);
    expect(panelButton?.getAttribute("aria-label")).toBe("Réglages");
    expect(
      panelButton?.querySelector(".page-action-dock__label")?.textContent,
    ).toBe("Réglages");
  });

  it("expose l'élément du déclencheur et ouvre le panneau au clic", () => {
    const onOpen = registerPanel();
    const target = mountSvelte(PageActionDock, {});
    const panelButton = target.querySelector<HTMLButtonElement>(
      ".page-action-dock__panel button",
    );

    expect(panelTriggerStore.element).toBe(panelButton);

    panelButton!.click();
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
