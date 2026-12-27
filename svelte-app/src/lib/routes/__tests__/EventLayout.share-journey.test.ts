/**
 * @vitest-environment happy-dom
 */

/**
 * EventLayout — parcours d'invitation partagée (layout → barre → modale).
 *
 * Contrats :
 *  - un éditeur voit « Inviter » dans la barre, sur une page qui n'expose
 *    aucune autre action ;
 *  - le clic ouvre la modale, qui récupère le lien de l'événement (créé par
 *    `getOrEnsureShareLinks` s'il manque) et l'affiche ;
 *  - un non-éditeur ne voit ni bouton ni barre.
 *
 * Seam : vrai layout de route + vraie barre + vrai store + vrai service
 * d'invitation contre le transport PB factice ; la sous-page est inerte, la
 * route et la session sont doublées.
 */

const EVENT_ID = "t03evshare000001";
const USER_ID = "t03user000000001";
const OTHER_USER = "t03user000000002";

vi.mock("$lib/router", () => ({
  route: {
    params: { id: "t03evshare000001" },
    pathname: "/event/t03evshare000001",
  },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t03user000000001",
    userName: "Camille",
    userEmail: "camille@enka.test",
    userTeams: [],
    isAuthenticated: true,
    isMobile: false,
  },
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
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { useFixtureClock } from "$lib/stores/__tests__/harness/fixture-clock";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
import ShareJourneyProbe from "./ShareJourneyProbe.svelte";

/** Sème l'événement côté serveur ET dans Dexie (bridge liveQuery → store). */
async function seedEvent(createdBy: string): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: "Fête du village",
    status: "confirmed",
    createdBy,
  } as never);
  currentFakePb().seed("events", [record]);
  await db.events.put(record);
  await waitForTick(3);
}

function inviteButton(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    'button[aria-label="Inviter"]',
  );
}

beforeEach(async () => {
  await resetSessionRealtime("logout");
  await resetTestState({ stores: [eventsStore], sessionStorage: true });
  navBarStore.setCurrentPath("/event/t03evshare000001");
  navBarStore.reset();
  panelTriggerStore.reset();
  eventShareStore.reset();
  await eventsStore.loadCache();
});

afterEach(() => {
  cleanupSvelte();
  vi.useRealTimers();
});

describe("EventLayout — invitation partagée", () => {
  it("un éditeur voit Inviter sur une page sans action ; le clic charge le lien", async () => {
    await seedEvent(USER_ID);
    const target = mountSvelte(ShareJourneyProbe);

    await waitForCondition(
      () => inviteButton(target) !== null,
      "bouton Inviter rendu dans la barre",
      400,
      flushSync,
    );
    inviteButton(target)!.click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[role="dialog"]') !== null,
      "modale d'invitation ouverte",
      100,
      flushSync,
    );
    await waitForCondition(
      () => (target.textContent ?? "").includes("/join/"),
      "lien de partage chargé et affiché",
      400,
      flushSync,
    );

    // La garantie « chaque événement porte son lien » a créé le premier.
    expect(currentFakePb().records("share_links")).toHaveLength(1);
  });

  it("un non-éditeur ne voit ni Inviter ni barre", async () => {
    await seedEvent(OTHER_USER);
    const target = mountSvelte(ShareJourneyProbe);

    await waitForCondition(
      () => eventsStore.getEventById(EVENT_ID) !== null,
      "événement propagé au store",
      400,
      flushSync,
    );
    // Absence : budget de ticks borné pour laisser le temps d'un faux positif.
    await waitForTick(3);
    flushSync();

    expect(inviteButton(target)).toBeNull();
    expect(target.querySelector('[role="toolbar"]')).toBeNull();
  });

  it("événement clôturé : Inviter n'est plus proposé à un éditeur", async () => {
    useFixtureClock();
    // dateEnd deux jours avant l'horloge figée : édition clôturée.
    const record = makeEvent({
      id: EVENT_ID,
      name: "Fête du village",
      status: "confirmed",
      createdBy: USER_ID,
      dateEnd: "2026-12-02",
    } as never);
    currentFakePb().seed("events", [record]);
    await db.events.put(record);
    await waitForTick(3);

    const target = mountSvelte(ShareJourneyProbe);

    await waitForCondition(
      () => eventsStore.getEventById(EVENT_ID) !== null,
      "événement propagé au store",
      400,
      flushSync,
    );
    // Absence : budget de ticks borné pour laisser le temps d'un faux positif.
    await waitForTick(3);
    flushSync();

    expect(eventShareStore.active).toBe(false);
    expect(inviteButton(target)).toBeNull();
  });
});
