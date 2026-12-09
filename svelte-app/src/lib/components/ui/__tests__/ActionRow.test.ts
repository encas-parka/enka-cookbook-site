/**
 * @vitest-environment jsdom
 */

/**
 * ActionRow / ActionList — contrat de sémantique des actions découvrables.
 *
 * Un seul rendu visuel, deux cibles : `<a href>` réel pour une destination,
 * bouton superposé nommé par `aria-labelledby`/`aria-describedby` pour un
 * déclencheur. La flèche et l'icône sont décoratives ; la coque porte la
 * surface et les séparateurs.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { createRawSnippet } from "svelte";
import { CalendarPlus } from "@lucide/svelte";
import ActionList from "../ActionList.svelte";
import ActionRow from "../ActionRow.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

describe("ActionRow — sémantique", () => {
  afterEach(() => cleanupSvelte());

  it("href : un lien réel, nommé par le titre et la description", () => {
    const target = mountSvelte(ActionRow, {
      icon: CalendarPlus,
      title: "Créer un événement",
      description: "Organisez un nouvel événement.",
      href: "/dashboard/eventCreate",
    });

    const link = target.querySelector("a");
    expect(link).toBeTruthy();
    expect(link?.getAttribute("href")).toBe("/dashboard/eventCreate");
    expect(target.querySelector("button")).toBeNull();
    expect(link?.textContent).toContain("Créer un événement");
    expect(link?.textContent).toContain("Organisez un nouvel événement.");
  });

  it("onActivate : un bouton superposé, nommé et décrit par la rangée", () => {
    const onActivate = vi.fn();
    const target = mountSvelte(ActionRow, {
      icon: CalendarPlus,
      title: "Créer une équipe",
      description: "Invitez des membres.",
      onActivate,
    });

    const button = target.querySelector("button");
    expect(button).toBeTruthy();
    expect(target.querySelector("a")).toBeNull();

    const titleId = button?.getAttribute("aria-labelledby") ?? "";
    const descriptionId = button?.getAttribute("aria-describedby") ?? "";
    expect(target.querySelector(`#${titleId}`)?.textContent).toBe(
      "Créer une équipe",
    );
    expect(target.querySelector(`#${descriptionId}`)?.textContent).toBe(
      "Invitez des membres.",
    );

    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onActivate).toHaveBeenCalledOnce();
  });

  it("sans description : pas d'aria-describedby orphelin", () => {
    const target = mountSvelte(ActionRow, {
      icon: CalendarPlus,
      title: "Créer une recette",
      onActivate: () => {},
    });

    const button = target.querySelector("button");
    expect(button?.hasAttribute("aria-describedby")).toBe(false);
  });

  it("la flèche et l'icône sont décoratives", () => {
    const target = mountSvelte(ActionRow, {
      icon: CalendarPlus,
      title: "Créer une recette",
      href: "/recipe/new",
    });

    const svgs = Array.from(target.querySelectorAll("svg"));
    expect(svgs).toHaveLength(2);
    for (const svg of svgs) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
    }
  });
});

describe("ActionList — surface", () => {
  afterEach(() => cleanupSvelte());

  it("porte la surface N1 et les séparateurs des rangées", () => {
    const children = createRawSnippet(() => ({
      render: () => '<div data-testid="row"></div>',
    }));

    const target = mountSvelte(ActionList, { children });

    const surface = target.firstElementChild;
    expect(surface?.className).toContain("divide-y");
    expect(surface?.className).toContain("divide-line");
    expect(surface?.className).toContain("rounded-box");
    expect(surface?.querySelector('[data-testid="row"]')).toBeTruthy();
  });
});
