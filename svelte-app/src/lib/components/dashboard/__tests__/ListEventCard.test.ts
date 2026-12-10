/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const eventsStoreMock = vi.hoisted(() => ({
  count: 0,
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
  getRsvpStatus: vi.fn(() => null),
}));

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
  navigate: vi.fn(),
}));
vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  Object.assign(eventsStoreMock, mockEventsStoreModule().eventsStore);
  return { eventsStore: eventsStoreMock };
});
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teamNames: () => [] },
}));

import ListEventCard from "../ListEventCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";

const event = makeEvent({
  id: "t12event00000009",
  name: "Cantine en cache",
  teams: [],
  dateStart: "2026-12-01",
  dateEnd: "2026-12-02",
});

beforeEach(() => {
  eventsStoreMock.count = 1;
  eventsStoreMock.syncFailed = false;
  eventsStoreMock.loading = true;
});

afterEach(() => cleanupSvelte());

describe("ListEventCard", () => {
  it("conserve les rangées en cache pendant un resync", () => {
    const target = mountSvelte(ListEventCard, {
      events: [event],
      loading: true,
    });

    expect(target.textContent).toContain("Cantine en cache");
    expect(
      target.querySelectorAll('[data-role="loading-skeleton"]'),
    ).toHaveLength(0);
  });

  it("montre le squelette seulement quand la liste est vide", () => {
    const target = mountSvelte(ListEventCard, { events: [], loading: true });

    expect(
      target.querySelectorAll('[data-role="loading-skeleton"]'),
    ).toHaveLength(3);
  });
});
