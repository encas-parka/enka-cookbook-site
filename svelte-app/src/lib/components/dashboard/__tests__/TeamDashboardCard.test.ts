/**
 * @vitest-environment happy-dom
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
const contactRequestsStoreMock = vi.hoisted(() => ({
  items: vi.fn(() => [] as unknown[]),
  newCount: vi.fn(() => 0),
  isLoaded: vi.fn(() => true),
  isLoading: vi.fn(() => false),
  readError: vi.fn(() => null as string | null),
  load: vi.fn(() => Promise.resolve()),
  setIdentity: vi.fn(),
}));
const globalStateMock = vi.hoisted(() => ({
  user: null,
  userId: "t12user00000001" as string | null,
  isMobile: false,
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
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/ContactRequestsStore.svelte", () => ({
  contactRequestsStore: contactRequestsStoreMock,
}));

import TeamDashboardCard from "../TeamDashboardCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";

function makeTeam(memberCount = 12): EnrichedNativeTeam {
  return {
    id: TEAM,
    name: "Les Marmitons",
    description: "Une équipe de cuisine collective.",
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
  contactRequestsStoreMock.items.mockReset();
  contactRequestsStoreMock.items.mockReturnValue([]);
  contactRequestsStoreMock.newCount.mockReset();
  contactRequestsStoreMock.newCount.mockReturnValue(0);
  contactRequestsStoreMock.isLoaded.mockReset();
  contactRequestsStoreMock.isLoaded.mockReturnValue(true);
  contactRequestsStoreMock.isLoading.mockReset();
  contactRequestsStoreMock.isLoading.mockReturnValue(false);
  contactRequestsStoreMock.readError.mockReset();
  contactRequestsStoreMock.readError.mockReturnValue(null);
  contactRequestsStoreMock.load.mockReset();
  contactRequestsStoreMock.load.mockResolvedValue(undefined);
  contactRequestsStoreMock.setIdentity.mockReset();
  globalStateMock.userId = "t12user00000001";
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

    const description = target.querySelector('[data-role="team-description"]');
    expect(description?.textContent?.trim()).toBe(
      "Une équipe de cuisine collective.",
    );
    expect(description?.getAttribute("title")).toBe(
      "Une équipe de cuisine collective.",
    );
  });

  it("plafonne les événements à venir et déplie à la demande", () => {
    const events = Array.from({ length: 6 }, (_, index) =>
      makeTeamEvent(`event${index}`, `Événement ${index + 1}`),
    );
    const target = mountCard({ currentEvents: events });
    const rows = () => target.querySelectorAll("[data-event-id]").length;

    expect(rows()).toBe(4);

    const toggle = target.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");

    toggle!.click();
    flushSync();

    expect(rows()).toBe(6);
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");

    toggle!.click();
    flushSync();

    expect(rows()).toBe(4);
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  });

  it("état vide : aucune rangée et aucun repli", () => {
    const target = mountCard();

    expect(target.querySelectorAll("[data-event-id]")).toHaveLength(0);
    expect(target.querySelector("button[aria-expanded]")).toBeNull();
  });

  it("ne propose pas de dépliage quand le plafond n'est pas atteint", () => {
    const events = Array.from({ length: 4 }, (_, index) =>
      makeTeamEvent(`event${index}`, `Événement ${index + 1}`),
    );
    const target = mountCard({ currentEvents: events });

    expect(target.querySelector("button[aria-expanded]")).toBeNull();
  });

  it("ordonne les sections : événements, demandes de contact, matériel, documents", () => {
    const target = mountCard({
      currentEvents: [makeTeamEvent("event1", "Événement 1")],
    });
    const sections = Array.from(target.querySelectorAll("[data-section]")).map(
      (section) => section.getAttribute("data-section"),
    );

    expect(sections).toEqual([
      "events",
      "contact-requests",
      "materiel",
      "documents",
    ]);
    expect(target.querySelectorAll("h2")).toHaveLength(1);
  });

  it("demandes de contact : compteur new exact, 3 dernières et lien vers la liste", () => {
    const items = Array.from({ length: 5 }, (_, index) => ({
      id: `req${index + 1}`,
      senderName: `Visiteur ${index + 1}`,
      senderEmail: `visiteur${index + 1}@example.test`,
      message: "Bonjour",
      subject: "",
      status: index < 2 ? "new" : "read",
      created: "2026-12-24 09:00:00.000Z",
      updated: `2026-12-${String(24 - index).padStart(2, "0")} 09:00:00.000Z`,
      messages: [],
    }));
    contactRequestsStoreMock.items.mockReturnValue(items);
    contactRequestsStoreMock.newCount.mockReturnValue(2);

    const target = mountCard();
    const section = target.querySelector('[data-section="contact-requests"]');
    expect(section).not.toBeNull();

    const rows = section!.querySelectorAll('[data-role="contact-preview-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("Visiteur 1");
    expect(rows[2]?.textContent).toContain("Visiteur 3");
    expect(section!.textContent).not.toContain("Visiteur 4");

    const count = section!.querySelector('[data-role="contact-new-count"]');
    expect(count?.textContent?.replace(/\s+/g, " ").trim()).toBe("2 nouvelles");

    const hrefs = Array.from(section!.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toContain(`/dashboard/teams/${TEAM}/contact`);
    expect(hrefs).toContain(`/dashboard/teams/${TEAM}/contact/req1`);
    expect(contactRequestsStoreMock.load).toHaveBeenCalledWith(TEAM);
    expect(contactRequestsStoreMock.setIdentity).toHaveBeenCalledWith(
      globalStateMock.userId,
    );
  });

  it("demandes de contact : états chargement, vide et erreur avec relance", () => {
    contactRequestsStoreMock.isLoaded.mockReturnValue(false);
    contactRequestsStoreMock.isLoading.mockReturnValue(true);
    const loadingTarget = mountCard();

    expect(
      loadingTarget.querySelector('[data-role="contact-loading"]'),
    ).not.toBeNull();
    expect(
      loadingTarget.querySelector('[data-role="contact-empty"]'),
    ).toBeNull();
    cleanupSvelte();

    contactRequestsStoreMock.isLoading.mockReturnValue(false);
    contactRequestsStoreMock.isLoaded.mockReturnValue(true);
    const emptyTarget = mountCard();
    expect(
      emptyTarget.querySelector('[data-role="contact-empty"]')?.textContent,
    ).toContain("Aucune demande de contact");
    cleanupSvelte();

    contactRequestsStoreMock.isLoaded.mockReturnValue(false);
    contactRequestsStoreMock.readError.mockReturnValue("réseau indisponible");
    const errorTarget = mountCard();
    const section = errorTarget.querySelector(
      '[data-section="contact-requests"]',
    );
    expect(section?.textContent).toContain("Impossible de charger");
    const retryButton = Array.from(section!.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Réessayer"),
    );
    retryButton!.click();
    flushSync();
    expect(contactRequestsStoreMock.load).toHaveBeenCalledWith(TEAM, {
      force: true,
    });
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

  it("Page publique mène à la page de configuration, Gérer ouvre le modal sur Membres", () => {
    const team = makeTeam();
    teamsStoreMock.getTeamById.mockReturnValue(team);
    const target = mountCard({ team });

    const pageLink = target.querySelector<HTMLAnchorElement>(
      '[data-action="public-page"]',
    );
    expect(pageLink?.textContent).toContain("Page publique");
    expect(pageLink?.getAttribute("href")).toBe(
      `/dashboard/teams/${TEAM}/page-publique`,
    );
    expect(target.textContent).not.toContain("Inviter");

    const manage = target.querySelector<HTMLButtonElement>(
      '[data-action="manage-team"]',
    );
    expect(manage?.textContent?.trim()).toBe("Gérer");
    manage!.click();
    flushSync();

    expect(modalDialog(target)).not.toBeNull();
    const active = target.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    );
    expect(active?.textContent).toContain("Membres");
  });
});
