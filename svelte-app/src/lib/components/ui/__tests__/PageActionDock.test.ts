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
import { createRawSnippet } from "svelte";
import { FunnelIcon } from "@lucide/svelte";
import PageActionDock from "../PageActionDock.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";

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
