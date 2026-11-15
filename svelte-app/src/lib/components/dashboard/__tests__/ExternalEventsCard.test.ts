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
vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  // Le test mute les scalaires du mock entre deux cas : les méthodes de
  // contrat sont fusionnées dans l'objet hoisted pour garder son identité
  // (une copie figerait count/syncFailed à leur valeur d'import).
  Object.assign(eventsStoreMock, mockEventsStoreModule().eventsStore);
  return { eventsStore: eventsStoreMock };
});
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teamNames: () => ["Team One"] },
}));

import ExternalEventsCard from "../ExternalEventsCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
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

/** Le compteur d'en-tête dérivé du jeu de données affiché. */
function counter(target: HTMLElement): string {
  return target.querySelector("[data-subtitle]")?.textContent?.trim() ?? "";
}

function toggleButton(target: HTMLElement): HTMLButtonElement {
  const toggle = target.querySelector<HTMLButtonElement>("button[data-scope]");
  if (!toggle) throw new Error("Toggle du jeu de données introuvable");
  return toggle;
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
  it("rend son titre en h3 sous le titre de la carte", () => {
    const target = mountCard();

    expect(target.querySelector("h3")?.textContent).toContain(
      "Tous vos événements",
    );
    expect(target.querySelector("h2")).toBeNull();
  });

  it("rend tous les événements et leur compte", () => {
    const target = mountCard();

    expect(counter(target)).toMatch(/^3\b/);
    expect(target.textContent).toContain("Cantine externe");
    expect(target.textContent).toContain("Cantine équipe");
    expect(target.textContent).toContain("Cantine déclinée");
  });

  it("un événement décliné est rendu compact, sans action", () => {
    const target = mountCard();

    const declined = target.querySelector<HTMLElement>(
      `[data-event-id="${DECLINED_EVENT.id}"]`,
    );

    expect(declined).not.toBeNull();
    expect(declined?.querySelector("[data-action]")).toBeNull();
  });

  it("le toggle restreint le jeu de données aux invitations externes", () => {
    const target = mountCard();
    const toggle = toggleButton(target);

    expect(toggle.dataset.scope).toBe("all");
    expect(counter(target)).toMatch(/^3\b/);

    toggle.click();
    flushSync();

    expect(toggle.dataset.scope).toBe("external");
    expect(counter(target)).toMatch(/^2\b/);
    // La disparition effective de la carte d'équipe est visuelle : `EventCard`
    // porte `transition:slide`, dont la sortie ne se termine pas sous jsdom.
    // Le marqueur de jeu de données et le compteur prouvent le changement.
  });

  it("le CTA de création reste présent dans tous les états", () => {
    const target = mountCard();

    expect(
      target.querySelector('a[href="/dashboard/eventCreate"]'),
    ).not.toBeNull();
  });

  it("état vide : l'alerte et le CTA sont rendus", () => {
    eventsStoreMock.count = 0;
    const target = mountCard([]);

    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(
      target.querySelector('a[href="/dashboard/eventCreate"]'),
    ).not.toBeNull();
  });

  it("erreur de première passe : la relance est proposée", () => {
    eventsStoreMock.count = 0;
    eventsStoreMock.syncFailed = true;
    const target = mountCard([]);

    const retry = target.querySelector<HTMLButtonElement>("button");
    if (!retry) throw new Error("Bouton de relance introuvable");
    retry.click();

    expect(eventsStoreMock.retry).toHaveBeenCalledTimes(1);
  });
});
