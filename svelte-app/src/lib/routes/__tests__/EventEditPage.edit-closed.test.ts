/**
 * @vitest-environment happy-dom
 */

/**
 * EventEditPage — événement clôturé : le cycle de vie (statut, invitations,
 * minimum de participants) se fige, le contenu reste éditable.
 *
 * Contrat (docs/svelte-app.md § Événement clôturé) : à partir du surlendemain
 * de `dateEnd` (jour local), les boutons de statut sont désactivés et les
 * surfaces d'invitation disparaissent ; le titre et les repas — donc les
 * dates — restent éditables, si bien qu'une nouvelle date rouvre l'événement.
 *
 * Seam : même harnais que `EventEditPage.public-event.test.ts` (vraies page,
 * eventsStore, pb-sync et Dexie sur le transport PocketBase factice, horloge
 * figée).
 */

const EVENT_ID = "t06evedit0000001";
const USER_ID = "t06user000000001";

const globalUi = vi.hoisted(() => ({ desktop: false }));

vi.mock("$lib/router", () => ({
  route: { params: { id: "t06evedit0000001" } },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t06user000000001",
    userName: "Camille",
    userEmail: "camille@enka.test",
    userTeams: [],
    isAuthenticated: true,
    isMobile: false,
    get isDesktop() {
      return globalUi.desktop;
    },
  },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [],
    getTeamById: () => undefined,
    teamNames: (ids: string[]) => ids,
  },
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    getRecipeIndexByUuid: () => null,
    searchRecipes: () => [],
    getAllRecipes: () => [],
  },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { useFixtureClock } from "$lib/stores/__tests__/harness/fixture-clock";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import EventEditPage from "../EventEditPage.svelte";

const MEAL = {
  id: "t06meal00000001",
  date: "2026-12-19T12:00:00.000Z",
  guests: 4,
  recipes: [],
};

async function seedEvent(
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: "Fête du village",
    status: "confirmed",
    createdBy: USER_ID,
    dateStart: "2026-12-19 12:00:00.000Z",
    dateEnd: "2026-12-19 12:00:00.000Z",
    meals: [MEAL] as never,
    ...overrides,
  } as never);
  currentFakePb().seed("events", [record]);
  await db.events.put(record);
  await waitForTick(3);
}

async function mountPage(): Promise<HTMLElement> {
  const target = mountSvelte(EventEditPage);
  await waitForCondition(
    () => target.textContent?.includes("Fête du village") === true,
    "événement rendu",
    400,
    flushSync,
  );
  return target;
}

describe("EventEditPage — événement clôturé", () => {
  beforeEach(async () => {
    useFixtureClock();
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore],
      sessionStorage: true,
    });
    // Vue bureau : le panneau de gauche (statut, participants) est rendu.
    globalUi.desktop = true;
    await eventsStore.loadCache();
  });

  afterEach(() => {
    cleanupSvelte();
    vi.useRealTimers();
    globalUi.desktop = false;
  });

  it("clôturé : statut figé, invitations et minimum fermés, contenu toujours éditable", async () => {
    // dateEnd deux jours avant l'horloge figée (2026-12-10) : clôturé.
    await seedEvent({ dateEnd: "2026-12-02 12:00:00.000Z" });
    const target = await mountPage();

    const cancelButton = getByText(
      target,
      "button",
      "Annuler l'événement",
    ) as HTMLButtonElement;
    expect(cancelButton.disabled).toBe(true);
    expect(target.textContent).toContain(
      "Événement clôturé : le statut est figé.",
    );
    expect(queryByText(target, "button", "Inviter des participant·es")).toBe(
      null,
    );
    expect(target.textContent).not.toContain("Lien de partage");

    // Le contenu reste éditable : titre et repas (donc dates) rouvrent l'événement.
    const titleButton = target.querySelector<HTMLButtonElement>(
      '[data-action="edit-title"]',
    );
    expect(titleButton?.disabled).toBe(false);
    const addMealButton = target.querySelector<HTMLButtonElement>(
      '[data-action="add-meal"]',
    );
    expect(addMealButton?.disabled).toBe(false);
  });

  it("non clôturé : statut et invitations restent disponibles", async () => {
    // dateEnd neuf jours après l'horloge figée : ouvert.
    await seedEvent();
    const target = await mountPage();

    const cancelButton = getByText(
      target,
      "button",
      "Annuler l'événement",
    ) as HTMLButtonElement;
    expect(cancelButton.disabled).toBe(false);
    expect(target.textContent).not.toContain("Événement clôturé");
    expect(
      queryByText(target, "button", "Inviter des participant·es"),
    ).not.toBeNull();
  });
});
