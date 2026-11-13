/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";

const EVENT = makeEvent({
  name: "Cantine déclinée",
  dateStart: "2026-11-20",
  dateEnd: "2026-11-21",
});

beforeEach(() => {
  navigateMock.mockClear();
});

afterEach(() => cleanupSvelte());

describe("EventCard", () => {
  it("compact + décliné : titre et aucune action", () => {
    const target = mountSvelte(EventCard, {
      event: EVENT,
      variant: "row",
      contributorStatus: "declined",
      compact: true,
    });

    expect(target.textContent).toContain("Cantine déclinée");
    expect(target.querySelector("button")).toBeNull();
  });

  it("complet : les actions sont rendues et l'édition navigue sans propager le clic", () => {
    const target = mountSvelte(EventCard, {
      event: EVENT,
      variant: "row",
      contributorStatus: null,
    });

    const edit = target.querySelector<HTMLButtonElement>(
      'button[data-action="edit"]',
    );
    if (!edit) throw new Error("Action d'édition introuvable");
    edit.click();

    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(`/event/${EVENT.id}`);
  });

  it("invité : la carte garde ses actions (variante complète)", () => {
    const target = mountSvelte(EventCard, {
      event: EVENT,
      variant: "row",
      contributorStatus: "invited",
    });

    expect(target.querySelector('button[data-action="edit"]')).not.toBeNull();
  });

  it("clic carte : navigation vers le détail", () => {
    const target = mountSvelte(EventCard, { event: EVENT, variant: "row" });

    target.querySelector<HTMLElement>('[role="button"]')?.click();

    expect(navigateMock).toHaveBeenCalledWith(`/event/${EVENT.id}`);
  });
});
