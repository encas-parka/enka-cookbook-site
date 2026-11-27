/**
 * @vitest-environment jsdom
 */

/**
 * LeftPanel — déclencheur de panneau dans la barre d'actions mobile.
 *
 * Contrat :
 *  - mobile : plus de bouton propre (le FAB a disparu) ; le déclencheur
 *    `{ icon, label, onOpen }` est enregistré dans `panelTriggerStore` et
 *    retiré au démontage ;
 *  - le drawer s'ouvre par le callback enregistré et le focus revient au
 *    bouton de la barre à la fermeture ;
 *  - desktop : aside intact, aucun enregistrement.
 *
 * Seam : composant réel et vrais stores (singletons du fichier de test),
 * `GlobalState` doublé (`isDesktop`). Aucune géométrie (jsdom sans layout,
 * docs/svelte-app-testing.md).
 *
 * Le démontage suffit à purger l'enregistrement au changement de route : le
 * routeur détruit la page sortante (aucune page à `LeftPanel` ne porte de
 * transition de sortie), et le jeton du store couvre l'ordre inverse (page
 * d'arrivée enregistrée avant le démontage de la sortante). D'où l'absence
 * d'estampille de chemin pour ce store.
 */

const globalStateMock = vi.hoisted(() => ({ isDesktop: false }));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { FunnelIcon, Settings2 } from "@lucide/svelte";
import LeftPanel from "../LeftPanel.svelte";
import PageActionDock from "../PageActionDock.svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";

const content = createRawSnippet(() => ({
  render: () => "<p data-content>Filtres de test</p>",
}));

interface ManualMount {
  target: HTMLElement;
  destroy: () => void;
}

const manualMounts: ManualMount[] = [];

/** Montage démêlable individuellement : simule le démontage d'une page. */
function mountLeftPanel(props: Record<string, unknown> = {}): ManualMount {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const instance = mount(LeftPanel, { target, props });
  flushSync();

  const mounted: ManualMount = {
    target,
    destroy() {
      const index = manualMounts.indexOf(mounted);
      if (index >= 0) manualMounts.splice(index, 1);
      unmount(instance);
      target.remove();
      flushSync();
    },
  };
  manualMounts.push(mounted);
  return mounted;
}

function dockButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    ".page-action-dock__panel button",
  );
  if (!button) throw new Error("Déclencheur de la barre introuvable");
  return button;
}

function drawerDialog(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="dialog"]');
}

beforeEach(() => {
  globalStateMock.isDesktop = false;
  panelTriggerStore.reset();
});

afterEach(() => {
  while (manualMounts.length) manualMounts[manualMounts.length - 1].destroy();
  cleanupSvelte();
  document.body.style.overflow = "";
});

describe("LeftPanel — mobile", () => {
  it("ne rend plus le FAB : aucun bouton propre au panneau", () => {
    const { target } = mountLeftPanel({ children: content });

    expect(target.querySelector("button")).toBeNull();
    expect(target.querySelector(".btn-circle")).toBeNull();
  });

  it("enregistre le déclencheur avec les valeurs par défaut", () => {
    mountLeftPanel();

    const trigger = panelTriggerStore.trigger;
    expect(trigger?.label).toBe("Ouvrir les filtres");
    expect(trigger?.icon).toBe(FunnelIcon);
    expect(typeof trigger?.onOpen).toBe("function");
  });

  it("reprend l'icône et le libellé passés en props", () => {
    mountLeftPanel({
      icon: Settings2,
      label: "Ouvrir les réglages de l'événement",
    });

    expect(panelTriggerStore.trigger?.label).toBe(
      "Ouvrir les réglages de l'événement",
    );
    expect(panelTriggerStore.trigger?.icon).toBe(Settings2);
  });

  it("retire l'enregistrement au démontage", () => {
    const panel = mountLeftPanel();
    expect(panelTriggerStore.trigger).not.toBeNull();

    panel.destroy();

    expect(panelTriggerStore.trigger).toBeNull();
  });

  it("un démontage tardif n'efface pas le déclencheur de la page d'arrivée", () => {
    const outgoing = mountLeftPanel({ label: "Page A" });
    mountLeftPanel({ label: "Page B" });

    outgoing.destroy();

    expect(panelTriggerStore.trigger?.label).toBe("Page B");
  });

  it("panneau sans action : la barre rend le déclencheur compact seul", () => {
    const dock = mountSvelte(PageActionDock, {});
    mountLeftPanel();

    const toolbar = dock.querySelector<HTMLElement>('[role="toolbar"]');
    expect(toolbar).not.toBeNull();
    expect(toolbar?.classList.contains("page-action-dock--panel")).toBe(true);
    expect(dock.querySelector(".page-action-dock__actions")).toBeNull();
    expect(dockButton(dock).textContent?.trim()).toBe("Ouvrir les filtres");
  });

  it("navigation : le démontage du panneau fait disparaître la barre", () => {
    const dock = mountSvelte(PageActionDock, {});
    const panel = mountLeftPanel();
    expect(dock.querySelector('[role="toolbar"]')).not.toBeNull();

    panel.destroy();

    expect(dock.querySelector('[role="toolbar"]')).toBeNull();
  });
});

describe("LeftPanel — ouverture et focus", () => {
  it("ouvre le drawer via le callback enregistré", () => {
    const { target } = mountLeftPanel({ children: content });

    panelTriggerStore.trigger?.onOpen();
    flushSync();

    const dialog = drawerDialog(target);
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain("Filtres de test");
  });

  it("rend le focus au déclencheur de la barre à la fermeture", async () => {
    const dock = mountSvelte(PageActionDock, {});
    mountLeftPanel({ children: content });
    const button = dockButton(dock);
    expect(panelTriggerStore.element).toBe(button);

    panelTriggerStore.trigger?.onOpen();
    flushSync();
    expect(drawerDialog(dock.ownerDocument.body)).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    await vi.waitFor(() => {
      expect(dock.ownerDocument.activeElement).toBe(button);
    });
  });
});

describe("LeftPanel — desktop", () => {
  it("garde l'aside sticky et n'enregistre aucun déclencheur", () => {
    globalStateMock.isDesktop = true;
    const { target } = mountLeftPanel({ sticky: true, children: content });

    expect(panelTriggerStore.trigger).toBeNull();
    expect(target.querySelector("[data-content]")).not.toBeNull();

    const aside = target.querySelector<HTMLElement>("div");
    expect(aside?.className).toContain("sticky top-12");
    expect(target.querySelector("button")).toBeNull();
  });
});
