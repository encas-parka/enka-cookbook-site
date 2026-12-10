/**
 * @vitest-environment happy-dom
 */

/**
 * PanelTriggerStore — déclencheur unique rendu dans la barre d'actions mobile.
 *
 * Contrat : un enregistrement expose `{ icon, label, onOpen }`, un second le
 * remplace, le nettoyage d'un enregistrement périmé n'efface pas le courant,
 * `reset()` démonte tout, et `element` (posé par la barre) sert au retour de
 * focus.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { FunnelIcon } from "@lucide/svelte";
import { panelTriggerStore } from "../PanelTriggerStore.svelte";

function makeConfig(overrides: Record<string, unknown> = {}) {
  return {
    icon: FunnelIcon,
    label: "Ouvrir les filtres",
    onOpen: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => panelTriggerStore.reset());

describe("PanelTriggerStore — enregistrement", () => {
  it("expose l'icône, le libellé et le callback enregistrés", () => {
    const config = makeConfig();
    panelTriggerStore.register(config);

    expect(panelTriggerStore.trigger?.icon).toBe(FunnelIcon);
    expect(panelTriggerStore.trigger?.label).toBe("Ouvrir les filtres");
    expect(panelTriggerStore.trigger?.onOpen).toBe(config.onOpen);
    expect(panelTriggerStore.element).toBeNull();
  });

  it("un second enregistrement remplace le premier (un seul actif)", () => {
    panelTriggerStore.register(makeConfig({ label: "Filtres" }));
    panelTriggerStore.register(makeConfig({ label: "Réglages" }));

    expect(panelTriggerStore.trigger?.label).toBe("Réglages");
  });

  it("le nettoyage du déclencheur courant le retire", () => {
    const cleanup = panelTriggerStore.register(makeConfig());
    expect(panelTriggerStore.trigger).not.toBeNull();

    cleanup();

    expect(panelTriggerStore.trigger).toBeNull();
  });

  it("le nettoyage d'un déclencheur remplacé n'efface pas le courant", () => {
    const staleCleanup = panelTriggerStore.register(makeConfig({ label: "A" }));
    panelTriggerStore.register(makeConfig({ label: "B" }));

    staleCleanup();

    expect(panelTriggerStore.trigger?.label).toBe("B");
  });

  it("reset démonte le déclencheur", () => {
    panelTriggerStore.register(makeConfig());
    panelTriggerStore.reset();

    expect(panelTriggerStore.trigger).toBeNull();
  });

  it("expose un callback d'ouverture appelable", () => {
    const onOpen = vi.fn();
    panelTriggerStore.register(makeConfig({ onOpen }));

    panelTriggerStore.trigger?.onOpen();

    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe("PanelTriggerStore — élément de focus", () => {
  it("expose l'élément posé par la barre", () => {
    panelTriggerStore.register(makeConfig());
    const button = document.createElement("button");

    panelTriggerStore.setElement(button);

    expect(panelTriggerStore.element).toBe(button);
  });

  it("clearElement ne vide que l'élément courant", () => {
    panelTriggerStore.register(makeConfig());
    const current = document.createElement("button");
    const foreign = document.createElement("button");
    panelTriggerStore.setElement(current);

    panelTriggerStore.clearElement(foreign);
    expect(panelTriggerStore.element).toBe(current);

    panelTriggerStore.clearElement(current);
    expect(panelTriggerStore.element).toBeNull();
  });

  it("un nouvel enregistrement repart sans élément", () => {
    panelTriggerStore.register(makeConfig());
    panelTriggerStore.setElement(document.createElement("button"));

    panelTriggerStore.register(makeConfig({ label: "Autre" }));

    expect(panelTriggerStore.element).toBeNull();
  });
});
