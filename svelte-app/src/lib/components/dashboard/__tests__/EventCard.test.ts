/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { formatDateRange } from "$lib/utils/date-helpers";

const navigateMock = vi.hoisted(() => vi.fn());
const teamsStoreMock = vi.hoisted(() => ({
  teamNames: vi.fn(() => ["Team One"]),
}));

vi.mock("$lib/router", () => ({ navigate: navigateMock }));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

import EventCard from "../EventCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  makeEvent,
  TEST_USER_ID,
} from "$lib/stores/__tests__/harness/fixtures";

const TEAM_ID = "t12team00000001";
const EVENT = makeEvent({
  name: "Cantine déclinée",
  dateStart: "2026-11-20",
  dateEnd: "2026-11-21",
});

function overlay(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'button[aria-label="Voir les détails de Cantine déclinée"]',
  );
  if (!button) throw new Error("Bouton d'ouverture introuvable");
  return button;
}

function openMenu(target: HTMLElement): HTMLDetailsElement {
  const details = target.querySelector<HTMLDetailsElement>("details");
  if (!details) throw new Error("Menu introuvable");

  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
  return details;
}

beforeEach(() => {
  navigateMock.mockClear();
  teamsStoreMock.teamNames.mockReturnValue(["Team One"]);
});

afterEach(() => cleanupSvelte());

describe("EventCard", () => {
  it("compact + décliné : titre, ouverture, aucune action", () => {
    const target = mountSvelte(EventCard, {
      event: EVENT,
      variant: "row",
      contributorStatus: "declined",
      compact: true,
    });

    expect(target.textContent).toContain("Cantine déclinée");
    expect(overlay(target)).not.toBeNull();
    expect(target.querySelector("[data-action]")).toBeNull();
  });

  it("n'expose plus role=button sur le conteneur", () => {
    const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });

    expect(target.querySelector('[role="button"]')).toBeNull();
    expect(overlay(target)).not.toBeNull();
  });

  it("affiche la plage de dates sans dépendre des repas", () => {
    const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });
    const date = target.querySelector('[data-role="event-date"]');

    expect(date?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      formatDateRange("2026-11-20", "2026-11-21"),
    );
  });

  it("replie sur les dates des repas quand l'événement n'en porte pas", () => {
    const event = makeEvent({
      name: "Cantine sans dates",
      meals: [
        { date: "2026-12-03", guests: 10, recipes: [] },
        { date: "2026-12-05", guests: 10, recipes: [] },
      ],
    });

    const target = mountSvelte(EventCard, { event, variant: "row" });
    const date = target.querySelector('[data-role="event-date"]');

    expect(date?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      formatDateRange("2026-12-03", "2026-12-05"),
    );
  });

  it("n'affiche pas de badge de date quand l'événement n'a pas de date", () => {
    const target = mountSvelte(EventCard, {
      event: makeEvent({ name: "Sans date" }),
      variant: "row",
    });

    expect(target.querySelector('[data-role="event-date"]')).toBeNull();
  });

  it("rend les métadonnées sur la ligne d'identité", () => {
    const event = makeEvent({
      name: "Cantine",
      teams: [TEAM_ID],
      contributors: [
        {
          id: TEST_USER_ID,
          status: "accepted",
          invitedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      minContrib: 2,
    });

    const target = mountSvelte(EventCard, { event, variant: "row" });
    const text = target.textContent ?? "";

    expect(text).toContain("Team One");
    expect(text).toContain("1 participant");
    expect(text).toContain("(2 requis)");
    expect(text).toContain("0 repas");
  });

  it("ne rend pas « requis » quand minContrib est absent", () => {
    const event = makeEvent({
      name: "Cantine",
      contributors: [
        {
          id: TEST_USER_ID,
          status: "accepted",
          invitedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    const target = mountSvelte(EventCard, { event, variant: "row" });

    expect(target.textContent).not.toContain(" requis)");
  });

  it("les actions visibles naviguent vers leur sous-page", () => {
    const cases = [
      { action: "recipes", suffix: "recipes" },
      { action: "products", suffix: "products" },
      { action: "todos", suffix: "todos" },
      { action: "materiel", suffix: "materiel" },
      { action: "posters", suffix: "posters" },
      { action: "documents", suffix: "documents" },
    ];

    for (const { action, suffix } of cases) {
      navigateMock.mockClear();
      const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });

      // Hors `<details>` : l'action plate, pas l'entrée du burger mobile.
      const flatButton = [
        ...target.querySelectorAll<HTMLButtonElement>(
          `[data-action="${action}"]`,
        ),
      ].find((el) => !el.closest("details"));

      flatButton?.click();

      expect(navigateMock).toHaveBeenCalledWith(`/event/${EVENT.id}/${suffix}`);
      cleanupSvelte();
    }
  });

  it("le menu Plus contient Affiches et Documents et se ferme après une action", () => {
    const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });
    const details = openMenu(target);

    expect(details.querySelector('[data-action="posters"]')).not.toBeNull();
    expect(details.querySelector('[data-action="documents"]')).not.toBeNull();

    details
      .querySelector<HTMLButtonElement>('[data-action="posters"]')
      ?.click();
    flushSync();

    expect(navigateMock).toHaveBeenCalledWith(`/event/${EVENT.id}/posters`);
    expect(details.open).toBe(false);
  });

  it("clic carte : navigation vers le détail", () => {
    const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });

    overlay(target).click();

    expect(navigateMock).toHaveBeenCalledWith(`/event/${EVENT.id}`);
  });
});
