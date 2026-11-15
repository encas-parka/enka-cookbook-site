/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { EnrichedEvent } from "$lib/types/events.d";

const TEAM = "t12team00000001";

const eventsStoreMock = vi.hoisted(() => ({
  count: 0,
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
  getRsvpStatus: vi.fn(() => null),
}));
const globalStateMock = vi.hoisted(() => ({
  user: { id: "t12user00000001", name: "Test" },
  userId: "t12user00000001",
  userName: "Test",
  isMobile: false,
}));
const teamsStoreMock = vi.hoisted(() => ({
  teamNames: vi.fn(() => ["Les Marmitons"]),
  getTeamById: vi.fn(),
}));
const recipesStoreMock = vi.hoisted(() => ({
  isInitialized: true,
  count: 0,
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
  recipesIndex: [] as unknown[],
}));
const teamdocsStoreMock = vi.hoisted(() => ({
  isInitialized: true,
  count: 0,
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
  documents: [] as unknown[],
  getTeamDocuments: vi.fn(() => [] as unknown[]),
  initialize: vi.fn(() => Promise.resolve()),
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
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
}));
vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: teamdocsStoreMock,
}));

import DashboardActivityCard from "../DashboardActivityCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";

function makeTeamEvent(id: string, name: string): EnrichedEvent {
  return makeEvent({
    id,
    name,
    teams: [TEAM],
    dateStart: "2026-12-01",
    dateEnd: "2026-12-02",
  });
}

function mountCard(
  overrides: {
    currentEvents?: EnrichedEvent[];
    userTeamIds?: string[];
    loading?: boolean;
  } = {},
): HTMLElement {
  return mountSvelte(DashboardActivityCard, {
    currentEvents: overrides.currentEvents ?? [],
    userTeamIds: overrides.userTeamIds ?? [TEAM],
    loading: overrides.loading ?? false,
  });
}

beforeEach(() => {
  eventsStoreMock.count = 0;
  eventsStoreMock.syncFailed = false;
  eventsStoreMock.loading = false;
  recipesStoreMock.count = 0;
  recipesStoreMock.syncFailed = false;
  recipesStoreMock.recipesIndex = [];
  teamdocsStoreMock.count = 0;
  teamdocsStoreMock.syncFailed = false;
  teamdocsStoreMock.documents = [];
});

afterEach(() => cleanupSvelte());

describe("DashboardActivityCard", () => {
  it("porte l'en-tête « Vos activités » et le lien vers le compte", () => {
    const target = mountCard();

    expect(target.querySelector("h2")?.textContent?.trim()).toBe(
      "Vos activités",
    );
    const account = target.querySelector<HTMLAnchorElement>(
      'a[href="/dashboard/user"]',
    );
    expect(account).not.toBeNull();
    expect(account?.textContent).toContain("Mon compte");
  });

  it("ordonne les sections : événements, documents, recettes", () => {
    const target = mountCard();
    const headings = Array.from(target.querySelectorAll("h3")).map(
      (heading) => heading.textContent?.trim() ?? "",
    );

    expect(headings).toEqual([
      "Tous vos événements",
      "Documents récents",
      "Vos dernières recettes",
    ]);
  });

  it("transmet les événements et le chargement à la section événements", () => {
    const target = mountCard({
      currentEvents: [makeTeamEvent("event1", "Cantine")],
    });

    expect(target.textContent).toContain("Cantine");
  });
});
