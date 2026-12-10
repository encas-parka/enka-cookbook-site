/**
 * @vitest-environment happy-dom
 */

/**
 * NavBarStore — garde anti-périmé de la config de navbar.
 *
 * `setConfig` estampille la config avec le chemin courant poussé par
 * `setCurrentPath`. `actions` reste indisponible tant que l'estampille diffère
 * du chemin courant : la config d'une page précédente ne fuit pas sur la
 * suivante. Aucun import du routeur ici (cycle runtime).
 */

import { beforeEach, describe, expect, it } from "vitest";
import { createRawSnippet } from "svelte";
import { navBarStore } from "../NavBarStore.svelte";

function makeActions(text = "Action") {
  return createRawSnippet(() => ({
    render: () => `<button type="button">${text}</button>`,
  }));
}

beforeEach(() => {
  // `reset()` ne touche pas au chemin (il appartient à la coquille).
  navBarStore.setCurrentPath(null);
  navBarStore.reset();
});

describe("NavBarStore — configuration de base", () => {
  it("expose le titre avec un repli", () => {
    expect(navBarStore.title).toBe("ENKA Cookbook");

    navBarStore.setConfig({ title: "Dashboard" });
    expect(navBarStore.title).toBe("Dashboard");
  });

  it("remplace toute la config et expose les actions", () => {
    const actions = makeActions();
    navBarStore.setConfig({ title: "Page", actions });

    expect(navBarStore.actions).toBe(actions);
    expect(navBarStore.hasUnsavedChanges).toBe(false);

    navBarStore.setConfig({ actions: makeActions("Autre") });
    expect(navBarStore.title).toBe("ENKA Cookbook");
    expect(navBarStore.hasUnsavedChanges).toBe(false);
  });

  it("réfléchit hasUnsavedChanges", () => {
    navBarStore.setConfig({ hasUnsavedChanges: true });
    expect(navBarStore.hasUnsavedChanges).toBe(true);
  });

  it("reset retire le titre et les actions", () => {
    navBarStore.setConfig({ title: "Page", actions: makeActions() });

    navBarStore.reset();

    expect(navBarStore.title).toBe("ENKA Cookbook");
    expect(navBarStore.actions).toBeUndefined();
  });
});

describe("NavBarStore — garde anti-périmé", () => {
  it("rend les actions tant que l'estampille correspond au chemin", () => {
    const actions = makeActions();
    navBarStore.setCurrentPath("/event/1/materiel");
    navBarStore.setConfig({ actions });

    expect(navBarStore.actions).toBe(actions);
  });

  it("masque les actions quand le chemin change sans nouvelle config", () => {
    const actions = makeActions();
    navBarStore.setCurrentPath("/a");
    navBarStore.setConfig({ actions });

    navBarStore.setCurrentPath("/b");

    expect(navBarStore.actions).toBeUndefined();
  });

  it("réaffiche les actions d'une config posée sur le nouveau chemin", () => {
    navBarStore.setCurrentPath("/a");
    navBarStore.setConfig({ actions: makeActions("A") });

    navBarStore.setCurrentPath("/b");
    expect(navBarStore.actions).toBeUndefined();

    const next = makeActions("B");
    navBarStore.setConfig({ actions: next });
    expect(navBarStore.actions).toBe(next);
  });

  it("rend les actions d'une config posée sans chemin connu", () => {
    const actions = makeActions();
    navBarStore.setConfig({ actions });

    expect(navBarStore.actions).toBe(actions);
  });

  it("masque les actions d'une config posée avant tout chemin dès qu'un chemin arrive", () => {
    const actions = makeActions();
    navBarStore.setConfig({ actions });

    navBarStore.setCurrentPath("/dashboard");

    expect(navBarStore.actions).toBeUndefined();
  });
});
