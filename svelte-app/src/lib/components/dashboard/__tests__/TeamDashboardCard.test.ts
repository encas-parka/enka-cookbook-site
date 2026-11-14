/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";
import type { EnrichedEvent } from "$lib/types/events.d";

const TEAM = "t12team00000001";

const teamsStoreMock = vi.hoisted(() => ({
  getTeamMemberNames: vi.fn(() => [] as string[]),
  teamNames: vi.fn(() => [] as string[]),
  getTeamById: vi.fn(),
}));
const materielStoreMock = vi.hoisted(() => ({
  loans: [] as unknown[],
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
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
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));
vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: materielStoreMock,
}));
vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: teamdocsStoreMock,
}));
vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  Object.assign(eventsStoreMock, mockEventsStoreModule().eventsStore);
  return { eventsStore: eventsStoreMock };
});
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { user: null, userId: null, isMobile: false },
}));

import TeamDashboardCard from "../TeamDashboardCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";

function makeTeam(memberCount = 12): EnrichedNativeTeam {
  return {
    id: TEAM,
    name: "Les Marmitons",
    description: "Une équipe de cuisine collective.",
    city: "Lyon",
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    members: Array.from({ length: memberCount }, (_, index) => ({
      id: `membership${index}`,
      userId: `user${index}`,
      name: `Membre ${index + 1}`,
      userEmail: `membre${index + 1}@example.org`,
      roles: index === 0 ? ["owner"] : ["member"],
    })),
  };
}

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
    team?: EnrichedNativeTeam;
    currentEvents?: EnrichedEvent[];
    pastEvents?: EnrichedEvent[];
  } = {},
): HTMLElement {
  return mountSvelte(TeamDashboardCard, {
    team: overrides.team ?? makeTeam(),
    currentEvents: overrides.currentEvents ?? [],
    pastEvents: overrides.pastEvents ?? [],
    loading: false,
  });
}

beforeEach(() => {
  teamsStoreMock.getTeamMemberNames.mockReset();
  teamsStoreMock.getTeamMemberNames.mockReturnValue(
    Array.from({ length: 12 }, (_, index) => `Membre ${index + 1}`),
  );
  teamsStoreMock.teamNames.mockReturnValue(["Les Marmitons"]);
  materielStoreMock.loans = [];
  materielStoreMock.syncFailed = false;
  materielStoreMock.loading = false;
  teamdocsStoreMock.documents = [];
  teamdocsStoreMock.count = 0;
  teamdocsStoreMock.syncFailed = false;
  eventsStoreMock.count = 0;
  eventsStoreMock.syncFailed = false;
  eventsStoreMock.loading = false;
});

afterEach(() => cleanupSvelte());

describe("TeamDashboardCard", () => {
  it("présente l'identité en en-tête et résume les membres", () => {
    const target = mountCard();
    const text = (target.textContent ?? "").replace(/\s+/g, " ").trim();

    expect(text).toContain("12 membres");
    expect(text).toContain("Membre 1, Membre 2, Membre 3, Membre 4 +8");
    expect(text).not.toContain("Membre 5");
    expect(target.querySelector("blockquote")).toBeNull();
    expect(target.querySelector("p.line-clamp-2")?.getAttribute("title")).toBe(
      "Une équipe de cuisine collective.",
    );
  });

  it("plafonne les événements à venir et déplie à la demande", () => {
    const events = Array.from({ length: 6 }, (_, index) =>
      makeTeamEvent(`event${index}`, `Événement ${index + 1}`),
    );
    const target = mountCard({ currentEvents: events });

    expect(target.textContent).toContain("Événement 1");
    expect(target.textContent).toContain("Événement 4");
    expect(target.textContent).not.toContain("Événement 5");

    const expand = target.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    expect(expand).not.toBeNull();
    expect(expand?.textContent).toContain("Voir les 2 autres événements");

    expand!.click();
    flushSync();

    expect(target.textContent).toContain("Événement 5");
    expect(target.textContent).toContain("Événement 6");
    expect(expand?.getAttribute("aria-expanded")).toBe("true");
    expect(expand?.textContent).toContain("Réduire");

    // Les rangées retirées sortent avec la transition `slide` : on vérifie
    // l'état du bouton, pas la disparition immédiate du DOM.
    const collapse = target.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    collapse!.click();
    flushSync();
    expect(collapse?.getAttribute("aria-expanded")).toBe("false");
    expect(collapse?.textContent).toContain("Voir les 2 autres événements");
  });

  it("ne propose pas de dépliage quand le plafond n'est pas atteint", () => {
    const events = Array.from({ length: 4 }, (_, index) =>
      makeTeamEvent(`event${index}`, `Événement ${index + 1}`),
    );
    const target = mountCard({ currentEvents: events });

    expect(target.querySelector("button[aria-expanded]")).toBeNull();
  });

  it("ordonne les sections : événements, matériel, documents", () => {
    const target = mountCard({
      currentEvents: [makeTeamEvent("event1", "Événement 1")],
    });
    const headings = Array.from(target.querySelectorAll("h2, h3"))
      .map((heading) => heading.textContent?.trim() ?? "")
      .filter((label) =>
        ["Événements", "Matériel", "Documents récents"].includes(label),
      );

    expect(headings).toEqual(["Événements", "Matériel", "Documents récents"]);
  });

  it("conserve les liens d'action de la carte", () => {
    const target = mountCard({
      currentEvents: [makeTeamEvent("event1", "Événement 1")],
    });
    const hrefs = Array.from(target.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );

    expect(hrefs).toContain(`/eventList?team=${TEAM}`);
    expect(hrefs).toContain(`/dashboard/eventCreate/${TEAM}`);
    expect(hrefs).toContain(`/dashboard/materiel/${TEAM}`);
    expect(hrefs).toContain(`/documents/${TEAM}`);
  });
});
