/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";

const navigateMock = vi.hoisted(() => vi.fn());
const eventsStoreMock = vi.hoisted(() => ({
  count: 0,
  syncFailed: null as boolean | null,
  loading: false,
  retry: vi.fn(),
  getRsvpStatus: vi.fn(),
}));
const globalStateMock = vi.hoisted(() => ({
  user: { id: "t12user00000001" },
  isMobile: false,
}));

vi.mock("$lib/router", () => ({
  navigate: navigateMock,
  p: (path: string) => path,
}));
vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: eventsStoreMock,
}));
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teamNames: () => ["Team One"] },
}));

import ExternalEventsCard from "../ExternalEventsCard.svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import {
  makeEvent,
  TEST_TEAM_ID,
  TEST_USER_ID,
} from "$lib/stores/__tests__/harness/fixtures";

const EXTERNAL_EVENT = makeEvent({
  id: "t12event00000002",
  name: "Cantine externe",
  teams: [],
  contributors: [
    {
      id: TEST_USER_ID,
      status: "accepted",
      invitedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
});
const TEAM_EVENT = makeEvent({
  id: "t12event00000003",
  name: "Cantine équipe",
  teams: [TEST_TEAM_ID],
  contributors: [],
});
const DECLINED_EVENT = makeEvent({
  id: "t12event00000004",
  name: "Cantine déclinée",
  teams: [],
  contributors: [
    {
      id: TEST_USER_ID,
      status: "declined",
      invitedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
});

function mountCard(events = [EXTERNAL_EVENT, TEAM_EVENT, DECLINED_EVENT]) {
  return mountSvelte(ExternalEventsCard, {
    currentEvents: events,
    userTeamIds: [TEST_TEAM_ID],
    loading: false,
  });
}

beforeEach(() => {
  eventsStoreMock.count = 3;
  eventsStoreMock.syncFailed = false;
  eventsStoreMock.loading = false;
  eventsStoreMock.retry.mockClear();
  eventsStoreMock.getRsvpStatus.mockReset();
  eventsStoreMock.getRsvpStatus.mockImplementation((id: string) => {
    if (id === DECLINED_EVENT.id) return "declined";
    if (id === EXTERNAL_EVENT.id) return "invited";
    return null;
  });
});

afterEach(() => cleanupSvelte());

describe("ExternalEventsCard", () => {
  it("affiche tous les événements et le compte du header", () => {
    const target = mountCard();

    expect(target.textContent).toContain("Tous mes événements");
    expect(target.textContent).toContain("3 événements à venir");
    expect(target.textContent).toContain("Cantine externe");
    expect(target.textContent).toContain("Cantine équipe");
    expect(target.textContent).toContain("Cantine déclinée");
  });

  it("un événement décliné est rendu en ligne compacte avec son badge", () => {
    const target = mountCard();

    const card = target.querySelector<HTMLElement>(
      '[title="Voir les détails de Cantine déclinée"]',
    );

    expect(card?.textContent).toContain("Invitation déclinée");
    expect(card?.querySelector("button")).toBeNull();
  });

  it("le toggle bascule sur les seules invitations externes", () => {
    const target = mountCard();

    const toggle = getByText(
      target,
      "button",
      "Voir les invitations externes uniquement",
    );
    toggle.click();
    flushSync();

    expect(target.textContent).toContain("Invitations externes");
    expect(target.textContent).toContain("2 événements hors équipe");
    expect(target.textContent).toContain("Voir tous mes événements");
    // La disparition effective de la carte d'équipe est visuelle : `EventCard`
    // porte `transition:slide`, dont la sortie ne se termine pas sous jsdom.
    // Le compteur et le titre prouvent le changement de jeu de données.
  });

  it("le CTA de création reste présent dans tous les états", () => {
    const target = mountCard();

    const createLink = target.querySelector<HTMLAnchorElement>(
      'a[href="/dashboard/eventCreate"]',
    );

    expect(createLink).not.toBeNull();
    expect(createLink?.textContent).toContain("Créer un événement");
  });

  it("état vide : l'alerte et le CTA sont rendus", () => {
    eventsStoreMock.count = 0;
    const target = mountCard([]);

    expect(target.textContent).toContain("Aucun événement à venir");
    expect(
      target.querySelector('a[href="/dashboard/eventCreate"]'),
    ).not.toBeNull();
  });

  it("erreur de première passe : la relance est proposée", () => {
    eventsStoreMock.count = 0;
    eventsStoreMock.syncFailed = true;
    const target = mountCard([]);

    expect(target.textContent).toContain(
      "Impossible de charger les événements.",
    );
    expect(target.textContent).toContain("Réessayer");
  });
});
