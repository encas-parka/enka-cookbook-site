/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeEventContextBand — encart de contexte event de l'éditeur (ADR 0018).
 *
 * Contrat : visible seulement pour un événement vivant (proposition/confirmé,
 * `dateEnd` aujourd'hui ou plus tard) et une recette liée, dans le brouillon ou
 * en persisté. Cinq états, dont l'avertissement « lié sans menu » ; l'ancre
 * vise `#recipe-sharing`.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { addCalendarDays, todayInputDate } from "$lib/utils/date-helpers";
import type { EnrichedEvent } from "$lib/types/events.d";
import RecipeEventContextBand from "../RecipeEventContextBand.svelte";

const RECIPE_ID = "recipe00000001";
const EVENT_ID = "event000000001";
const TODAY = todayInputDate();

function event(overrides: Partial<EnrichedEvent> = {}): EnrichedEvent {
  return makeEvent({
    id: EVENT_ID,
    name: "Fête des voisins",
    status: "confirmed",
    dateStart: TODAY,
    dateEnd: TODAY,
    meals: [],
    ...overrides,
  });
}

function mealReferencing(recipeId: string) {
  return {
    id: "meal0000000001",
    date: "",
    guests: 2,
    recipes: [{ recipeUuid: recipeId, plates: 2, typeR: "plat" as const }],
  };
}

function mountBand(overrides: Record<string, unknown> = {}) {
  return mountSvelte(RecipeEventContextBand, {
    eventContext: event(),
    recipeId: RECIPE_ID,
    persistedEventIds: [EVENT_ID],
    draftEventIds: [EVENT_ID],
    isAuthor: true,
    ...overrides,
  });
}

function band(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="event-context-band"]');
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

afterEach(() => cleanupSvelte());

describe("RecipeEventContextBand — les cinq états", () => {
  it("lié dans les deux états et au menu : l'audience peut modifier", () => {
    const target = mountBand({
      eventContext: event({ meals: [mealReferencing(RECIPE_ID)] }),
    });

    const el = band(target);
    expect(el?.getAttribute("data-state")).toBe("in-menu");
    expect(text(target)).toContain("Au menu de Fête des voisins");
    expect(text(target)).toContain("peuvent modifier cette recette");
  });

  it("lié dans les deux états mais absent du menu : avertissement", () => {
    const target = mountBand();

    const el = band(target);
    expect(el?.getAttribute("data-state")).toBe("linked-without-menu");
    expect(text(target)).toContain("n'est plus au menu");
    expect(text(target)).toContain("Le droit d'édition reste actif");
  });

  it("ajout en brouillon : annonce le partage et l'ajout au menu", () => {
    const target = mountBand({ persistedEventIds: [] });

    const el = band(target);
    expect(el?.getAttribute("data-state")).toBe("draft-add");
    expect(text(target)).toContain("sera appliqué à l'enregistrement");
    expect(text(target)).toContain("ajoutée au menu");
  });

  it("retrait en brouillon : annonce le retrait et le menu conservé", () => {
    const target = mountBand({
      draftEventIds: [],
      eventContext: event({ meals: [mealReferencing(RECIPE_ID)] }),
    });

    const el = band(target);
    expect(el?.getAttribute("data-state")).toBe("draft-remove");
    expect(text(target)).toContain("retrait du partage");
    expect(text(target)).toContain("L'entrée de menu reste");
  });

  it("non lié dans les deux états : aucun encart", () => {
    const target = mountBand({
      persistedEventIds: [],
      draftEventIds: [],
      eventContext: event({ meals: [mealReferencing(RECIPE_ID)] }),
    });

    expect(band(target)).toBeNull();
  });
});

describe("RecipeEventContextBand — condition événement vivant", () => {
  it("un événement passé n'affiche rien", () => {
    const target = mountBand({
      eventContext: event({ dateEnd: addCalendarDays(TODAY, -1) }),
    });

    expect(band(target)).toBeNull();
  });

  it("un événement annulé ou archivé n'affiche rien", () => {
    const canceled = mountBand({
      eventContext: event({ status: "canceled" }),
    });
    expect(band(canceled)).toBeNull();
    cleanupSvelte();

    const archived = mountBand({ eventContext: event({ status: "archive" }) });
    expect(band(archived)).toBeNull();
  });

  it("un événement sans date de fin n'affiche rien", () => {
    const target = mountBand({ eventContext: event({ dateEnd: null }) });

    expect(band(target)).toBeNull();
  });

  it("un événement à venir est vivant", () => {
    const target = mountBand({
      eventContext: event({ dateEnd: addCalendarDays(TODAY, 10) }),
    });

    expect(band(target)).not.toBeNull();
  });
});

describe("RecipeEventContextBand — ancre vers la gouvernance", () => {
  it("auteur : « Gérer les droits » vers #recipe-sharing", () => {
    const target = mountBand();
    const anchor = target.querySelector<HTMLAnchorElement>(
      '[data-action="sharing-anchor"]',
    );
    if (!anchor) throw new Error("Ancre de gouvernance introuvable");

    expect(anchor.getAttribute("href")).toBe("#recipe-sharing");
    expect(text(anchor)).toBe("Gérer les droits");
  });

  it("non-auteur : « Voir les droits »", () => {
    const target = mountBand({ isAuthor: false });
    const anchor = target.querySelector<HTMLAnchorElement>(
      '[data-action="sharing-anchor"]',
    );
    if (!anchor) throw new Error("Ancre de gouvernance introuvable");

    expect(text(anchor)).toBe("Voir les droits");
  });

  it("le clic descend vers #recipe-sharing", () => {
    const destination = document.createElement("div");
    destination.id = "recipe-sharing";
    document.body.appendChild(destination);
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");

    const target = mountBand();
    target
      .querySelector<HTMLAnchorElement>('[data-action="sharing-anchor"]')!
      .click();
    flushSync();

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.instances[0]).toBe(destination);
    scrollSpy.mockRestore();
    destination.remove();
  });
});
