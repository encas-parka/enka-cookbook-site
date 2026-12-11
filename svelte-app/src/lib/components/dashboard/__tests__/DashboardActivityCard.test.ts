/**
 * @vitest-environment happy-dom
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
  isAuthenticated: true,
}));
const materielStoreMock = vi.hoisted(() => ({
  loans: [] as unknown[],
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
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
vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: materielStoreMock,
}));
vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const { favoritesStore } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore };
});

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
  materielStoreMock.loans = [];
  materielStoreMock.syncFailed = false;
  materielStoreMock.loading = false;
});

afterEach(() => cleanupSvelte());

describe("DashboardActivityCard", () => {
  it("porte un titre h2 et le lien vers le compte", () => {
    const target = mountCard();
    const titles = target.querySelectorAll("h2");

    expect(titles).toHaveLength(1);

    const account = target.querySelector<HTMLAnchorElement>(
      'a[href="/dashboard/user"]',
    );
    expect(account).not.toBeNull();
  });

  it("ordonne les sections : événements, documents, recettes, réservations, favoris", () => {
    const target = mountCard();
    const sections = Array.from(target.querySelectorAll("[data-section]")).map(
      (section) => section.getAttribute("data-section"),
    );

    expect(sections).toEqual([
      "events",
      "documents",
      "recipes",
      "loans",
      "favorites",
    ]);
  });

  it("transmet les événements et le chargement à la section événements", () => {
    const target = mountCard({
      currentEvents: [makeTeamEvent("event1", "Cantine")],
    });

    expect(target.textContent).toContain("Cantine");
  });
});
