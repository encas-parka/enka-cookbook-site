/**
 * @vitest-environment jsdom
 */

/**
 * InfoCollapse — divulgation accessible.
 *
 * Contrats :
 *  - le bouton expose `aria-expanded` et pilote `aria-controls` ;
 *  - le contenu fermé est `inert` (hors focus et hors arbre d'accessibilité) ;
 *  - cliquer dans le contenu ne referme pas le panneau ;
 *  - deux instances ont des ids distincts ;
 *  - `defaultOpen` ouvre d'emblée.
 */

import { describe, it, expect, afterEach } from "vitest";
import { flushSync, createRawSnippet } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import InfoCollapse from "../InfoCollapse.svelte";

function helpContent() {
  return createRawSnippet(() => ({
    render: () => '<p data-testid="help-content">Contenu d’aide</p>',
  }));
}

/**
 * Svelte affecte `inert` par la propriété DOM. jsdom ne l'implémente pas et
 * ne la reflète donc pas en attribut : on teste la propriété, qui est le
 * contrat réel dans le navigateur.
 */
function contentWrapper(target: HTMLElement): HTMLElement & { inert: boolean } {
  return target.querySelector('[role="region"] > div') as HTMLElement & {
    inert: boolean;
  };
}

describe("InfoCollapse — divulgation accessible", () => {
  afterEach(() => cleanupSvelte());

  it("expose aria-expanded et bascule l'inertie du contenu", () => {
    const target = mountSvelte(InfoCollapse, {
      title: "Aide",
      summary: "Résumé de l'aide.",
      children: helpContent(),
    });
    const button = target.querySelector("button");
    expect(button).not.toBeNull();

    const contentId = button!.getAttribute("aria-controls");
    expect(contentId).toBeTruthy();
    expect(document.getElementById(contentId!)).not.toBeNull();
    expect(button!.getAttribute("aria-labelledby")).toBeTruthy();
    expect(button!.getAttribute("aria-describedby")).toBeTruthy();
    expect(button!.getAttribute("aria-expanded")).toBe("false");
    expect(contentWrapper(target).inert).toBe(true);

    button!.click();
    flushSync();

    expect(button!.getAttribute("aria-expanded")).toBe("true");
    expect(contentWrapper(target).inert).toBe(false);
  });

  it("ne referme pas le panneau quand on clique dans le contenu", () => {
    const target = mountSvelte(InfoCollapse, {
      defaultOpen: true,
      children: helpContent(),
    });
    const button = target.querySelector("button")!;
    expect(button.getAttribute("aria-expanded")).toBe("true");

    target.querySelector<HTMLElement>('[data-testid="help-content"]')!.click();
    flushSync();

    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("génère des ids uniques pour deux instances", () => {
    const first = mountSvelte(InfoCollapse, { children: helpContent() });
    const second = mountSvelte(InfoCollapse, { children: helpContent() });

    const firstId = first
      .querySelector("button")!
      .getAttribute("aria-controls");
    const secondId = second
      .querySelector("button")!
      .getAttribute("aria-controls");

    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);
  });
});
