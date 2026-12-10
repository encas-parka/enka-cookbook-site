/**
 * @vitest-environment happy-dom
 */

/**
 * EventRecipeShareBanner — option de partage de la création contextualisée
 * (docs/svelte-app-testing.md, P1).
 *
 * Seam : composant monté en happy-dom, propriété `checked` bindable remontée par
 * `bindableProps`. Le contrat est l'intention portée par l'événement (id) et
 * l'option pré-cochée, désactivable.
 */

import { describe, it, expect, afterEach } from "vitest";
import { flushSync } from "svelte";
import EventRecipeShareBanner from "../EventRecipeShareBanner.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";

const EVENT_ID = "event0000000001";
const EVENT_NAME = "Fête du village";

afterEach(() => cleanupSvelte());

describe("EventRecipeShareBanner", () => {
  it("pré-cochée, nomme l'événement et porte son id", () => {
    const target = mountSvelte(EventRecipeShareBanner, {
      eventId: EVENT_ID,
      eventName: EVENT_NAME,
    });

    const banner = target.querySelector('[data-role="event-share-banner"]');
    expect(banner?.getAttribute("data-event")).toBe(EVENT_ID);

    const checkbox = target.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    if (!checkbox) throw new Error("Option de partage introuvable");
    expect(checkbox.checked).toBe(true);

    expect(target.textContent).toContain(EVENT_NAME);
    expect(target.textContent).toContain(
      "Les participants de cet événement pourront modifier cette recette",
    );
  });

  it("désactivable : la valeur remonte par le binding", () => {
    const holder = bindableProps({
      eventId: EVENT_ID,
      eventName: EVENT_NAME,
      checked: true,
    });
    const target = mountSvelte(EventRecipeShareBanner, holder);

    const checkbox = target.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    if (!checkbox) throw new Error("Option de partage introuvable");

    checkbox.click();
    flushSync();

    expect(holder.checked).toBe(false);
    expect(checkbox.checked).toBe(false);
  });
});
