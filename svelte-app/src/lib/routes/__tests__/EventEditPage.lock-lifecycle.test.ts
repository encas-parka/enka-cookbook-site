/**
 * @vitest-environment happy-dom
 */

/**
 * EventEditPage — cycle de vie du bail et courses d'écriture (T3).
 *
 * Contrats épinglés :
 *  - P14 : un takeover SSE rend le jeton mort, l'autosave n'écrit pas et ne
 *    vole pas le verrou ; un `end()` en cours ferme localement avant le réseau,
 *    donc un autosave concurrent ne voit plus « tenu » ;
 *  - P15 : le wrapper `{#key route.params.id}` libère le bail de A avant
 *    d'ouvrir celui de B, sans souscription ni heartbeat survivant ;
 *  - acquisition en vol puis navigation : l'acquisition périmée rend son propre
 *    verrou, jamais attribué à la nouvelle page ;
 *  - le bail suit le brouillon : pris à la première frappe, rendu dès que le
 *    brouillon redevient propre, y compris après un autosave réussi ;
 *  - autosave : n'écrit que si le brouillon est sale, avec refresh au réveil.
 *
 * Seam : vraie page + vrai eventsStore + vrai pb-sync/transport factice. La
 * route, les stores de session/équipes/recettes/navbar/status bar, le service
 * de verrous et le toast sont doublés — ils portent des contextes hors contrat.
 */

const fixture = vi.hoisted(() => ({
  eventA: "t20eventaaa000001",
  eventB: "t20eventbbb000001",
  userId: "t20user000000001",
  otherUser: "t20user000000002",
  userName: "Aline",
  block: null as null | (() => boolean),
}));

const EVENT_A = fixture.eventA;
const EVENT_B = fixture.eventB;
const USER_ID = fixture.userId;
const OTHER_USER = fixture.otherUser;
const USER_NAME = fixture.userName;
const MEAL = {
  id: "t20meal000000001",
  date: "2026-12-19T12:00:00.000Z",
  guests: 4,
  recipes: [],
};

const AUTOSAVE_DELAY_MS = 5 * 60 * 1000;

vi.mock("$lib/router", async () => {
  const { routeState } = await import("./harness/reactive-route.svelte");
  return {
    route: {
      get params() {
        return { id: routeState.id };
      },
      pathname: "/event",
    },
    navigate: vi.fn(),
    navigateTo: vi.fn(),
    p: (path: string) => path,
    searchParams: { get: () => null, set: () => {} },
    blockNavigation: vi.fn((callback: () => boolean) => {
      fixture.block = callback;
      return vi.fn();
    }),
  };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: fixture.userId,
    userName: fixture.userName,
    userEmail: "aline@enka.test",
    userTeams: [],
    isAuthenticated: true,
    isMobile: true,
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

vi.mock("$lib/services/pb-locks", async () => {
  const { mockLocksModule } = await import("./harness/locks-control");
  return mockLocksModule();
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
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { toastStub } from "$lib/test/toast-stub";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { routeState } from "./harness/reactive-route.svelte";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import {
  locksControl,
  deferred,
  makeLock,
  type TestLock,
} from "./harness/locks-control";
import EventEditPage from "../EventEditPage.svelte";
import EventEditRoute from "../EventEditRoute.svelte";

const resource = (id: string) => `event_${id}`;
const mine = (id: string): TestLock =>
  makeLock(resource(id), USER_ID, USER_NAME);

/** Déclencheur de l'autosave capturé lors de son armement (5 min réelles). */
let autoSaveFirer: (() => void) | null = null;

async function seedEvent(id: string, name: string): Promise<void> {
  const record = makeEvent({
    id,
    name,
    status: "confirmed",
    createdBy: USER_ID,
    meals: [MEAL] as never,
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
  navActions = mountNavActionsProbe();
  return target;
}

/** Le conteneur du snippet d'actions, monté par `mountPage`. */
let navActions: HTMLElement;

function titleButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'button[data-action="edit-title"]',
  );
  if (!button) throw new Error("Titre introuvable");
  return button;
}

function titleInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Nom de l\'événement"]',
  );
  if (!input) throw new Error("Champ titre introuvable");
  return input;
}

/** Ouvre le champ titre, saisit une valeur et attend l'acquisition du bail. */
async function beginEditing(
  target: HTMLElement,
  newValue = "Fête du hameau",
): Promise<void> {
  const title = titleButton(target);
  await waitForCondition(
    () => title.disabled === false,
    "titre actionnable",
    400,
    flushSync,
  );
  title.click();
  flushSync();
  const input = titleInput(target);
  input.focus();
  flushSync();
  setInputValue(input, newValue);
  await waitForCondition(
    () => locksControl.acquireLock.mock.calls.length > 0,
    "acquisition lancée",
    400,
    flushSync,
  );
  await waitForCondition(
    () => target.querySelector('[data-editing="true"]') !== null,
    "bail tenu (mode édition)",
    400,
    flushSync,
  );
}

describe("EventEditPage — cycle de vie du verrou (T3)", () => {
  const nativeSetTimeout = window.setTimeout.bind(window);

  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({ stores: [eventsStore], sessionStorage: true });
    currentFakePb().reset();
    locksControl.reset();
    autoSaveFirer = null;
    routeState.id = EVENT_A;
    await eventsStore.loadCache();

    // L'armement de l'autosave est capturé sans attendre 5 minutes : les autres
    // setTimeout (toasts, ticks) restent réels.
    vi.spyOn(window, "setTimeout").mockImplementation(
      (fn: TimerHandler, ms?: number, ...args: unknown[]) => {
        if (ms === AUTOSAVE_DELAY_MS) {
          autoSaveFirer = fn as () => void;
          return 1 as unknown as ReturnType<typeof setTimeout>;
        }
        return nativeSetTimeout(fn as () => void, ms, ...args);
      },
    );
  });

  afterEach(async () => {
    cleanupSvelte();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("P14 — takeover : l'autosave après `other` n'écrit ni ne reprend le verrou", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);
    setInputValue(titleInput(target), "Fête du hameau");

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    const acquireCallsBefore = locksControl.acquireLock.mock.calls.length;

    locksControl.emitLock(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    flushSync();
    await waitForCondition(
      () => target.textContent?.includes("Bob") === true,
      "takeover affiché",
      400,
      flushSync,
    );

    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();
    await waitForTick(5);
    flushSync();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(acquireCallsBefore);
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("P14 — `end()` en cours : l'autosave concurrent ne voit pas un état encore tenu", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);
    setInputValue(titleInput(target), "Fête du hameau");
    await waitForCondition(
      () =>
        navActions.querySelector<HTMLButtonElement>(
          'button[data-action="save"]',
        )?.disabled === false,
      "état dirty",
      400,
      flushSync,
    );

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    const release = deferred<unknown>();
    locksControl.releaseLock.mockReturnValue(release.promise);

    // Sortie sans sauvegarde via le guard : la page ferme le bail (`end()`)
    // sans attendre la réponse réseau, exactement comme une navigation.
    vi.spyOn(window, "confirm").mockReturnValue(true);
    if (!fixture.block) throw new Error("Guard de navigation absent");
    fixture.block();
    flushSync();

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release en cours",
      400,
      flushSync,
    );
    // Le bail est déjà localement idle alors que le réseau n'a pas répondu.
    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();
    await waitForTick(5);
    flushSync();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).toHaveBeenCalledTimes(1);
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    release.resolve({ ok: true, freed: true });
  });

  it("P15 — A→B : le bail de A est rendu avant B ; souscription et heartbeat de A meurent", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const lockEvents: string[] = [];
    locksControl.acquireLock.mockImplementation(async (resourceId: string) => {
      lockEvents.push(`acquire:${resourceId}`);
      return makeLock(resourceId, USER_ID, USER_NAME);
    });
    locksControl.releaseLock.mockImplementation(async (resourceId: string) => {
      lockEvents.push(`release:${resourceId}`);
      return { ok: true, freed: true };
    });

    await seedEvent(EVENT_A, "Fête du village");
    await seedEvent(EVENT_B, "Fête du hameau");
    const wrapper = mountSvelte(EventEditRoute);
    await beginEditing(wrapper);
    expect(lockEvents).toEqual([`acquire:${resource(EVENT_A)}`]);
    expect(locksControl.unsubscribes).toHaveLength(1);

    const unsubscribeA = locksControl.unsubscribes[0];
    routeState.id = EVENT_B;
    flushSync();
    await waitForTick(3);

    expect(unsubscribeA).toHaveBeenCalledTimes(1);
    expect(lockEvents).toContain(`release:${resource(EVENT_A)}`);
    expect(wrapper.querySelector('[data-editing="false"]')).not.toBeNull();

    // Aucun heartbeat de A ne survit au remontage.
    vi.advanceTimersByTime(240_000);
    await waitForTick(3);
    flushSync();
    expect(
      lockEvents.filter((event) => event === `acquire:${resource(EVENT_A)}`),
    ).toHaveLength(1);

    const title = titleButton(wrapper);
    await waitForCondition(
      () => title.disabled === false,
      "titre de B actionnable",
      400,
      flushSync,
    );
    title.click();
    flushSync();
    const inputB = titleInput(wrapper);
    inputB.focus();
    flushSync();
    setInputValue(inputB, "Nouveau nom B");
    await waitForCondition(
      () => lockEvents.includes(`acquire:${resource(EVENT_B)}`),
      "bail de B ouvert",
      400,
      flushSync,
    );

    expect(lockEvents.indexOf(`release:${resource(EVENT_A)}`)).toBeLessThan(
      lockEvents.indexOf(`acquire:${resource(EVENT_B)}`),
    );
  });

  it("acquisition en vol + navigation : A rend son verrou, jamais posé comme celui de B", async () => {
    const pending = deferred<TestLock>();
    const lockEvents: string[] = [];
    locksControl.acquireLock.mockImplementation((resourceId: string) => {
      lockEvents.push(`acquire:${resourceId}`);
      if (resourceId === resource(EVENT_A)) return pending.promise;
      return Promise.resolve(makeLock(resourceId, USER_ID, USER_NAME));
    });
    locksControl.releaseLock.mockImplementation(async (resourceId: string) => {
      lockEvents.push(`release:${resourceId}`);
      return { ok: true, freed: true };
    });

    await seedEvent(EVENT_A, "Fête du village");
    await seedEvent(EVENT_B, "Fête du hameau");
    const wrapper = mountSvelte(EventEditRoute);
    const titleA = titleButton(wrapper);
    titleA.click();
    flushSync();
    const inputA = titleInput(wrapper);
    inputA.focus();
    flushSync();
    setInputValue(inputA, "Fête du hameau");
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition de A en vol",
      400,
      flushSync,
    );

    routeState.id = EVENT_B;
    flushSync();
    pending.resolve(mine(EVENT_A));
    await waitForTick(5);
    flushSync();

    expect(lockEvents).toContain(`release:${resource(EVENT_A)}`);
    expect(wrapper.querySelector('[data-editing="false"]')).not.toBeNull();

    const titleB = titleButton(wrapper);
    await waitForCondition(
      () => titleB.disabled === false,
      "titre de B actionnable",
      400,
      flushSync,
    );
    titleB.click();
    flushSync();
    const inputB2 = titleInput(wrapper);
    inputB2.focus();
    flushSync();
    setInputValue(inputB2, "Fête du village B");
    await waitForCondition(
      () => lockEvents.includes(`acquire:${resource(EVENT_B)}`),
      "bail de B ouvert",
      400,
      flushSync,
    );
    expect(lockEvents.indexOf(`release:${resource(EVENT_A)}`)).toBeLessThan(
      lockEvents.indexOf(`acquire:${resource(EVENT_B)}`),
    );
    expect(
      lockEvents.filter((event) => event === `acquire:${resource(EVENT_A)}`),
    ).toHaveLength(1);
  });

  it("autosave réussi : écriture puis bail rendu (le brouillon redevient propre)", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();

    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "autosave écrit",
      400,
      flushSync,
    );
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "bail rendu après autosave réussi",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("autosave sur brouillon propre : aucune écriture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);
    // Revenir à la valeur persistée rend le brouillon propre et le bail ; le
    // compteur déjà armé n'est pas désarmé par la sortie de la période sale.
    setInputValue(titleInput(target), "Fête du village");
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "bail rendu",
      400,
      flushSync,
    );

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();
    await waitForTick(3);
    flushSync();

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("M3 — autosave après réveil (bail stale) : refresh avant l'écriture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);
    setInputValue(titleInput(target), "Fête du hameau");

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    // Onglet resté caché au-delà du heartbeat : le bail local est encore
    // `held`, mais le TTL serveur a pu expirer et un autre éditeur reprendre.
    const realNow = Date.now.bind(Date);
    const nowSpy = vi
      .spyOn(Date, "now")
      .mockImplementation(() => realNow() + 10 * 60 * 1000);
    const acquireCallsBefore = locksControl.acquireLock.mock.calls.length;

    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();

    await waitForCondition(
      () =>
        locksControl.acquireLock.mock.calls.length === acquireCallsBefore + 1,
      "refresh de réveil avant écriture",
      400,
      flushSync,
    );
    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "autosave après refresh",
      400,
      flushSync,
    );
    nowSpy.mockRestore();
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "bail rendu après autosave",
      400,
      flushSync,
    );
  });

  it("takeover pendant un brouillon sale : brouillon rétabli, aucune écriture possible", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    locksControl.emitLock(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    flushSync();

    await waitForCondition(
      () => titleInput(target).value === "Fête du village",
      "brouillon rétabli depuis currentEvent",
      400,
      flushSync,
    );
    expect(target.textContent).toContain("Bob");
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    // Les contrôles restent désactivés (canEdit faux après takeover).
    expect(titleInput(target).disabled).toBe(true);
    expect(updateSpy).not.toHaveBeenCalled();

    if (!autoSaveFirer) throw new Error("Autosave non armé");
    autoSaveFirer();
    await waitForTick(3);
    flushSync();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("refus d'acquisition après une frappe : toast, brouillon rétabli, reprise explicite", async () => {
    locksControl.acquireLock.mockResolvedValue(
      makeLock(resource(EVENT_A), OTHER_USER, "Bob"),
    );
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();

    const title = titleButton(target);
    await waitForCondition(
      () => title.disabled === false,
      "titre actionnable",
      400,
      flushSync,
    );
    title.click();
    flushSync();
    setInputValue(titleInput(target), "Fête du hameau");

    await waitForCondition(
      () => target.textContent?.includes("Bob") === true,
      "refus affiché",
      400,
      flushSync,
    );
    expect(toastStub.warning).toHaveBeenCalledWith(
      "Cet événement est en cours de modification par Bob",
    );
    expect(titleInput(target).value).toBe("Fête du village");
    // La saisie reste ouverte mais verrouillée : canEdit est faux (refus).
    expect(titleInput(target).disabled).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>(
        'button[data-action="retry-lock"]',
      ),
    ).not.toBeNull();
  });

  it("focus puis blur sans frappe : aucun réseau de verrou, aucun autosave armé", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();

    titleButton(target).click();
    flushSync();
    const input = titleInput(target);
    input.focus();
    flushSync();
    input.dispatchEvent(new FocusEvent("blur"));
    flushSync();

    expect(locksControl.acquireLock).not.toHaveBeenCalled();
    expect(autoSaveFirer).toBeNull();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("carte devenue disabled : repli sans écriture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    // Un bail ouvert par la frappe sur le titre arme l'observation SSE ; la
    // carte peut ensuite être ouverte sans acquérir elle-même de bail.
    await beginEditing(target);

    const card = target.querySelector<HTMLElement>(
      "#meal-card-t20meal000000001",
    );
    if (!card) throw new Error("Carte repas introuvable");
    const pencil = card.querySelector<HTMLButtonElement>(
      'button[title="Éditer"]',
    );
    if (!pencil) throw new Error("Crayon introuvable");
    pencil.click();
    flushSync();
    expect(card.querySelector('input[type="date"]')).not.toBeNull();

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    // Takeover : la carte devient disabled (canEdit faux) et doit se replier
    // sans tenter d'écrire.
    locksControl.emitLock(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector(
          '#meal-card-t20meal000000001 input[type="date"]',
        ) === null,
      "carte repliée sur disable",
      400,
      flushSync,
    );
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
