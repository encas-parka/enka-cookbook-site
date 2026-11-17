/**
 * @vitest-environment jsdom
 */

/**
 * EventTodosPage — une initialisation qui échoue ne fige pas la page.
 *
 * Critères du ticket 11 : un seul essai réseau (pas de boucle d'effet), la
 * page n'est jamais définitivement vide (action « Réessayer »), et le retour
 * du réseau rétablit sans navigation.
 *
 * Seam : vraie page + vrai store + vrai pb-sync + transport factice ; seules
 * la route et les stores de session sont doublés (docs/svelte-app-testing.md).
 */

vi.mock("$lib/router", () => ({
  route: { params: { id: "t11evtodosfailure1" } },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({ getEventById: () => undefined });
});

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t11user000000001",
    userName: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import type { FakePocketBase } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
import type { EventTodoRecord } from "$lib/types/pb";
import EventTodosPage from "../EventTodosPage.svelte";

const EVENT_ID = "t11evtodosfailure1";
const TODO_ID = "t11todofailure0001";

function makeTodoRecord(): EventTodoRecord {
  return {
    id: TODO_ID,
    created: pbDate(new Date("2026-11-03T10:00:00.000Z")),
    updated: pbDate(new Date("2026-11-03T10:00:00.000Z")),
    eventId: EVENT_ID,
    task: "Acheter du pain",
    taskDescription: null,
    dueDate: null,
    priority: null,
    status: "todo",
    taskOn: "beforeEvent",
    requiredPeopleNb: 1,
    assignedTo: [],
    locked: false,
  };
}

/** Réseau coupé sur `event_todos` ; le compteur journalise chaque départ. */
function rejectTodoFetches(fakePb: FakePocketBase): {
  calls(): number;
  restore(): void;
} {
  const originalCollection = fakePb.collection;
  let calls = 0;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === "event_todos") {
      collection.getFullList = () => {
        calls++;
        return Promise.reject(new TypeError("réseau indisponible"));
      };
    }
    return collection;
  } as typeof fakePb.collection;
  return {
    calls: () => calls,
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

describe("EventTodosPage — initialisation en échec", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await eventTodosStore.destroy();
    await clearDexie();
    vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
      id === EVENT_ID ? makeEvent({ id: EVENT_ID }) : null,
    );
  });

  afterEach(async () => {
    cleanupSvelte();
    await eventTodosStore.destroy();
  });

  it("affiche Réessayer, n'essaie qu'une fois, puis rétablit sans navigation", async () => {
    const fake = currentFakePb();
    const offline = rejectTodoFetches(fake);
    const target = mountSvelte(EventTodosPage);

    try {
      await waitForCondition(
        () => target.textContent?.includes("Réessayer") === true,
        "action Réessayer rendue",
        200,
        flushSync,
      );

      // L'échec est stable : aucun re-run de l'effet n'a relancé la passe.
      const attempts = offline.calls();
      expect(attempts).toBe(1);
      await waitForTick(20);
      flushSync();
      expect(offline.calls()).toBe(attempts);
      // La page dit qu'elle n'a pas de cache au lieu de rester muette.
      expect(target.textContent).toContain("aucune copie locale");
    } finally {
      offline.restore();
    }

    // Le réseau revient : le clic relance et le contenu arrive sans navigation.
    fake.seed("event_todos", [makeTodoRecord()]);
    const retryGate = fake.deferFetch("event_todos");
    (getByText(target, "button", "Réessayer") as HTMLButtonElement).click();
    flushSync();

    // Une relance en vol verrouille le bouton : pas de double relance.
    expect(
      (getByText(target, "button", "Réessayer") as HTMLButtonElement).disabled,
    ).toBe(true);

    retryGate.release();

    await waitForCondition(
      () => target.textContent?.includes("Acheter du pain") === true,
      "contenu rendu après le retry",
      200,
      flushSync,
    );
    expect(target.textContent).not.toContain("aucune copie locale");
  });
});
