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
  desktop: false,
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
const MEAL_B = {
  id: "t20meal000000002",
  date: "2026-12-20T12:00:00.000Z",
  guests: 6,
  recipes: [],
};
const MEAL_C = {
  id: "t20meal000000003",
  date: "2026-12-21T12:00:00.000Z",
  guests: 8,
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
    get isDesktop() {
      return fixture.desktop;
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
  getByText,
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

async function seedEvent(
  id: string,
  name: string,
  options: { meals?: unknown[]; status?: string } = {},
): Promise<void> {
  const record = makeEvent({
    id,
    name,
    status: (options.status ?? "confirmed") as never,
    createdBy: USER_ID,
    meals: (options.meals ?? [MEAL]) as never,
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

/** Le bouton Annuler de la barre d'actions, absent hors brouillon sale. */
function cancelButton(actions: HTMLElement): HTMLButtonElement | null {
  return actions.querySelector<HTMLButtonElement>(
    'button[data-action="cancel"]',
  );
}

function mealCard(target: HTMLElement, mealId: string): HTMLElement {
  const card = target.querySelector<HTMLElement>(`#meal-card-${mealId}`);
  if (!card) throw new Error(`Repas ${mealId} introuvable`);
  return card;
}

function cardAction(card: HTMLElement, action: string): HTMLButtonElement {
  const button = card.querySelector<HTMLButtonElement>(
    `button[data-action="${action}"]`,
  );
  if (!button) throw new Error(`Bouton « ${action} » introuvable sur la carte`);
  return button;
}

function cardIsEditing(card: HTMLElement): boolean {
  return card.querySelector('[data-meal-editing="true"]') !== null;
}

function openCard(target: HTMLElement, mealId: string): void {
  cardAction(mealCard(target, mealId), "edit-meal").click();
  flushSync();
}

function dirtyCard(target: HTMLElement, mealId: string, value = "80"): void {
  const guests = mealCard(target, mealId).querySelector<HTMLInputElement>(
    '[data-field="meal-guests"]',
  );
  if (!guests) throw new Error("Couverts de la carte introuvables");
  setInputValue(guests, value);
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
    toastStub.reset();
    autoSaveFirer = null;
    fixture.desktop = false;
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
    fixture.desktop = false;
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
    // Budget de 5 ticks (refresh + gardes de `performAutoSave`) pour borner
    // l'assertion d'absence d'écriture après takeover.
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
    // Budget de 5 ticks pour borner l'absence d'écriture d'un autosave concurrent.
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
    // Budget de 3 ticks (faux timer + résolution de promesse) pour borner
    // l'absence de ré-acquisition de A.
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

  it("autosave sur brouillon propre : aucune écriture, même bail encore tenu", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    await beginEditing(target);

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    if (!autoSaveFirer) throw new Error("Autosave non armé");
    // Revenir à la valeur persistée sans flush : le brouillon est propre et le
    // bail encore tenu au moment où le compteur échoit (l'effet de libération
    // ne s'est pas encore joué). Seule la garde `!isDirty` empêche l'écriture.
    const input = titleInput(target);
    input.value = "Fête du village";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    autoSaveFirer();
    // Budget de 3 ticks pour borner l'absence d'écriture de cet autosave.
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
    // Budget de 3 ticks pour borner l'absence d'écriture après takeover.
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
    expect(toastStub.warning).toHaveBeenCalled();
    expect(toastStub.warning.mock.calls[0]?.[0]).toEqual(expect.any(String));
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

  it("carte devenue disabled : la page vide l'état d'édition, repli sans écriture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    // Un bail ouvert par la frappe sur le titre arme l'observation SSE ; la
    // carte peut ensuite être ouverte sans acquérir elle-même de bail.
    await beginEditing(target);

    const card = mealCard(target, MEAL.id);
    openCard(target, MEAL.id);
    expect(cardIsEditing(card)).toBe(true);

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    // Takeover : la carte devient disabled (canEdit faux) et doit se replier
    // sans tenter d'écrire. La carte ne mute jamais son état d'édition : c'est
    // le marqueur issu de la prop page qui bascule à `false`.
    locksControl.emitLock(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    flushSync();

    await waitForCondition(
      () => cardIsEditing(card) === false,
      "carte repliée par la page sur disable",
      400,
      flushSync,
    );
    expect(card.querySelector('[data-meal-editing="false"]')).not.toBeNull();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("libération pendant une acquisition en vol : pas de toast de refus", async () => {
    const pending = deferred<TestLock>();
    locksControl.acquireLock.mockReturnValueOnce(pending.promise);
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
    const input = titleInput(target);
    setInputValue(input, "Fête du hameau");
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );

    // Retour à la valeur persistée : la libération annule l'acquisition en vol.
    setInputValue(input, "Fête du village");
    pending.resolve(mine(EVENT_A));
    // Budget de 3 ticks (résolution de la promesse annulée) pour borner
    // l'absence de toast.
    await waitForTick(3);
    flushSync();

    expect(toastStub.warning).not.toHaveBeenCalled();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("acquisition annulée puis brouillon redevenu sale : l'acquisition est relancée", async () => {
    const pending = deferred<TestLock>();
    locksControl.acquireLock
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(mine(EVENT_A));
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
    const input = titleInput(target);
    setInputValue(input, "Fête du hameau");
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );

    // Propre (libération, acquisition annulée) puis sale avant le règlement de
    // la promesse périmée.
    setInputValue(input, "Fête du village");
    setInputValue(input, "Fête du hameau");
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);

    pending.resolve(mine(EVENT_A));
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 2,
      "acquisition relancée au règlement de la promesse périmée",
      400,
      flushSync,
    );
    await waitForCondition(
      () => autoSaveFirer !== null,
      "bail relancé tenu (autosave armé)",
      400,
      flushSync,
    );
    expect(toastStub.warning).not.toHaveBeenCalled();
  });

  it("double clic sur valider : une seule écriture, carte repliée après succès", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    openCard(target, MEAL.id);
    dirtyCard(target, MEAL.id);
    const pending = deferred<unknown>();
    const updateSpy = vi
      .spyOn(eventsStore, "updateEvent")
      .mockImplementation(() => pending.promise as never);

    const finish = cardAction(mealCard(target, MEAL.id), "finish-meal");
    finish.click();
    finish.click();
    flushSync();

    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "écriture lancée",
      400,
      flushSync,
    );
    // Budget de 3 ticks : un second save concurrent ne doit pas partir.
    await waitForTick(3);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    pending.resolve({} as never);
    await waitForCondition(
      () => !cardIsEditing(mealCard(target, MEAL.id)),
      "carte repliée après succès",
      400,
      flushSync,
    );
    // Budget de 3 ticks pour borner l'absence de seconde écriture après succès.
    await waitForTick(3);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("valider pendant un autosave en vol : aucune seconde écriture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    openCard(target, MEAL.id);
    dirtyCard(target, MEAL.id);
    await waitForCondition(
      () => autoSaveFirer !== null,
      "autosave armé",
      400,
      flushSync,
    );

    const pending = deferred<unknown>();
    const updateSpy = vi
      .spyOn(eventsStore, "updateEvent")
      .mockImplementation(() => pending.promise as never);
    autoSaveFirer!();
    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "autosave en vol",
      400,
      flushSync,
    );

    cardAction(mealCard(target, MEAL.id), "finish-meal").click();
    flushSync();
    // Budget de 3 ticks : valider pendant l'autosave ne lance aucune écriture.
    await waitForTick(3);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    pending.resolve({} as never);
    // Budget de 3 ticks pour borner l'absence de seconde écriture après résolution.
    await waitForTick(3);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("clic sur une carte B puis C pendant l'attente : une seule écriture, B ouverte", async () => {
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village", {
      meals: [MEAL, MEAL_B, MEAL_C],
    });
    const target = await mountPage();
    openCard(target, MEAL.id);
    dirtyCard(target, MEAL.id);
    const pending = deferred<unknown>();
    const updateSpy = vi
      .spyOn(eventsStore, "updateEvent")
      .mockImplementation(() => pending.promise as never);

    cardAction(mealCard(target, MEAL_B.id), "edit-meal").click();
    flushSync();
    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "save de A en vol",
      400,
      flushSync,
    );
    cardAction(mealCard(target, MEAL_C.id), "edit-meal").click();
    flushSync();

    pending.resolve({} as never);
    await waitForCondition(
      () => cardIsEditing(mealCard(target, MEAL_B.id)),
      "B ouverte après succès",
      400,
      flushSync,
    );
    expect(cardIsEditing(mealCard(target, MEAL.id))).toBe(false);
    expect(cardIsEditing(mealCard(target, MEAL_C.id))).toBe(false);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("refus d'acquisition sur suppression d'un repas : brouillon rétabli, toast", async () => {
    locksControl.acquireLock.mockResolvedValue(
      makeLock(resource(EVENT_A), OTHER_USER, "Bob"),
    );
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    openCard(target, MEAL.id);
    const updateSpy = vi.spyOn(eventsStore, "updateEvent");

    cardAction(mealCard(target, MEAL.id), "delete-meal").click();
    flushSync();

    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition tentée après suppression",
      400,
      flushSync,
    );
    await waitForCondition(
      () => target.querySelector(`#meal-card-${MEAL.id}`) !== null,
      "repas rétabli depuis la valeur persistée",
      400,
      flushSync,
    );
    expect(toastStub.warning).toHaveBeenCalled();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("addMeal : acquiert avant de muter, rien au refus", async () => {
    const pending = deferred<TestLock>();
    locksControl.acquireLock.mockReturnValueOnce(pending.promise);
    await seedEvent(EVENT_A, "Fête du village");
    const target = await mountPage();
    const addButton = target.querySelector<HTMLButtonElement>(
      'button[data-action="add-meal"]',
    );
    if (!addButton) throw new Error("Bouton Ajouter un repas introuvable");
    await waitForCondition(
      () => addButton.disabled === false,
      "ajout actionnable",
      400,
      flushSync,
    );
    const cardsBefore = target.querySelectorAll('[id^="meal-card-"]').length;

    addButton.click();
    flushSync();
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );
    expect(target.querySelectorAll('[id^="meal-card-"]').length).toBe(
      cardsBefore,
    );

    pending.resolve(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    await waitForCondition(
      () => toastStub.warning.mock.calls.length > 0,
      "refus signalé",
      400,
      flushSync,
    );
    expect(target.querySelectorAll('[id^="meal-card-"]').length).toBe(
      cardsBefore,
    );
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("changement de statut : acquiert avant de muter, rien au refus", async () => {
    fixture.desktop = true;
    const pending = deferred<TestLock>();
    locksControl.acquireLock.mockReturnValueOnce(pending.promise);
    await seedEvent(EVENT_A, "Fête du village", { status: "proposition" });
    const target = await mountPage();
    const confirm = getByText(
      target,
      "button",
      "Confirmez l'événement",
    ) as HTMLButtonElement;
    await waitForCondition(
      () => confirm.disabled === false,
      "statut actionnable",
      400,
      flushSync,
    );
    confirm.click();
    flushSync();
    getByText(target, "button", "Confirmer").click();
    flushSync();

    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();

    pending.resolve(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    await waitForCondition(
      () => toastStub.warning.mock.calls.length > 0,
      "refus signalé",
      400,
      flushSync,
    );
    expect(eventsStore.getEventById(EVENT_A)?.status).toBe("proposition");
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("assignation de date : acquiert avant de muter, rien au refus", async () => {
    const undated = {
      id: "t20meal000000009",
      date: "",
      guests: 0,
      recipes: [
        {
          recipeUuid: "r-plan",
          plates: 0,
          typeR: "plat",
          hasOwnPlatesNb: false,
        },
      ],
    };
    const pending = deferred<TestLock>();
    locksControl.acquireLock.mockReturnValueOnce(pending.promise);
    await seedEvent(EVENT_A, "Fête du village", { meals: [MEAL, undated] });
    const target = await mountPage();
    const assign = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Assigner une date"]',
    );
    if (!assign) throw new Error("Action d'assignation introuvable");
    await waitForCondition(
      () => assign.disabled === false,
      "assignation actionnable",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-recipe-uuid="r-plan"]')).not.toBeNull();
    assign.click();
    flushSync();
    getByText(target, "button", "Déplacer").click();
    flushSync();

    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-recipe-uuid="r-plan"]')).not.toBeNull();
    expect(
      mealCard(target, MEAL.id).querySelector('[data-recipe-uuid="r-plan"]'),
    ).toBeNull();

    pending.resolve(makeLock(resource(EVENT_A), OTHER_USER, "Bob"));
    await waitForCondition(
      () => toastStub.warning.mock.calls.length > 0,
      "refus signalé",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-recipe-uuid="r-plan"]')).not.toBeNull();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
  });

  it("assignation de date : succès déplace la recette, brouillon sale et bail tenu, Enregistrer persiste", async () => {
    const undated = {
      id: "t20meal000000009",
      date: "",
      guests: 0,
      recipes: [
        {
          recipeUuid: "r-plan",
          plates: 0,
          typeR: "plat",
          hasOwnPlatesNb: false,
        },
      ],
    };
    const pending = deferred<TestLock>();
    locksControl.acquireLock.mockReturnValueOnce(pending.promise);
    await seedEvent(EVENT_A, "Fête du village", { meals: [MEAL, undated] });
    const target = await mountPage();
    const assign = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Assigner une date"]',
    );
    if (!assign) throw new Error("Action d'assignation introuvable");
    await waitForCondition(
      () => assign.disabled === false,
      "assignation actionnable",
      400,
      flushSync,
    );

    assign.click();
    flushSync();
    getByText(target, "button", "Déplacer").click();
    flushSync();

    // Fermeture immédiate de la modale pendant l'acquisition du bail ; la
    // recette n'est pas encore mutée.
    expect(target.querySelector('[role="dialog"]')).toBeNull();
    expect(target.querySelector('[data-recipe-uuid="r-plan"]')).not.toBeNull();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition en vol",
      400,
      flushSync,
    );

    pending.resolve(mine(EVENT_A));
    await waitForCondition(
      () =>
        mealCard(target, MEAL.id).querySelector(
          '[data-recipe-uuid="r-plan"]',
        ) !== null,
      "recette déplacée vers le repas cible",
      400,
      flushSync,
    );
    expect(target.querySelectorAll('[data-recipe-uuid="r-plan"]')).toHaveLength(
      1,
    );
    expect(
      target
        .querySelector('[data-recipe-uuid="r-plan"]')
        ?.closest('[id^="meal-card-"]'),
    ).not.toBeNull();
    await waitForCondition(
      () => target.querySelector('[data-editing="true"]') !== null,
      "brouillon sale",
      400,
      flushSync,
    );
    await waitForCondition(
      () => autoSaveFirer !== null,
      "bail tenu (autosave armé)",
      400,
      flushSync,
    );
    expect(locksControl.releaseLock).not.toHaveBeenCalled();

    const updateSpy = vi.spyOn(eventsStore, "updateEvent");
    const save = navActions.querySelector<HTMLButtonElement>(
      'button[data-action="save"]',
    );
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    await waitForCondition(
      () => save.disabled === false,
      "enregistrement actionnable",
      400,
      flushSync,
    );
    save.click();
    flushSync();
    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "écriture déclenchée",
      400,
      flushSync,
    );

    const [, payload] = updateSpy.mock.calls[0] as [
      string,
      {
        meals: Array<{
          id: string;
          date: string;
          recipes: Array<{ recipeUuid: string; plates: number }>;
        }>;
      },
    ];
    const targetMeal = payload.meals.find((m) => m.id === MEAL.id);
    const moved = targetMeal?.recipes.find((r) => r.recipeUuid === "r-plan");
    expect(moved).toBeDefined();
    expect(moved?.plates).toBe(MEAL.guests);
    expect(payload.meals.some((m) => m.date === "")).toBe(false);

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length >= 1,
      "bail rendu après enregistrement",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("assignation de date : Annuler dans la modale ne prend aucun bail", async () => {
    const undated = {
      id: "t20meal000000009",
      date: "",
      guests: 0,
      recipes: [
        {
          recipeUuid: "r-plan",
          plates: 0,
          typeR: "plat",
          hasOwnPlatesNb: false,
        },
      ],
    };
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village", { meals: [MEAL, undated] });
    const target = await mountPage();
    const assign = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Assigner une date"]',
    );
    if (!assign) throw new Error("Action d'assignation introuvable");
    await waitForCondition(
      () => assign.disabled === false,
      "assignation actionnable",
      400,
      flushSync,
    );

    assign.click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    getByText(target, "button", "Annuler").click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')).toBeNull();

    // Budget de 3 ticks pour borner l'absence d'acquisition après annulation.
    await waitForTick(3);
    expect(locksControl.acquireLock).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
    expect(target.querySelector('[data-recipe-uuid="r-plan"]')).not.toBeNull();
  });

  it("réassignation : succès déplace vers un autre repas, Annuler rétablit", async () => {
    const mealWithRecipe = {
      id: "t20meal000000010",
      date: "2026-12-19T12:00:00.000Z",
      guests: 4,
      recipes: [
        {
          recipeUuid: "r-dated",
          plates: 4,
          typeR: "plat",
          hasOwnPlatesNb: false,
        },
      ],
    };
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village", {
      meals: [mealWithRecipe, MEAL_B],
    });
    const target = await mountPage();
    openCard(target, mealWithRecipe.id);
    const reassign = mealCard(
      target,
      mealWithRecipe.id,
    ).querySelector<HTMLButtonElement>('button[data-action="reassign-meal"]');
    if (!reassign) throw new Error("Action de réassignation introuvable");

    reassign.click();
    flushSync();
    expect(
      target.querySelector('input[type="radio"][value="__undated__"]'),
    ).not.toBeNull();
    getByText(target, "button", "Déplacer").click();
    flushSync();

    await waitForCondition(
      () =>
        mealCard(target, MEAL_B.id).querySelector(
          '[data-recipe-uuid="r-dated"]',
        ) !== null,
      "recette déplacée vers le repas cible",
      400,
      flushSync,
    );
    expect(
      mealCard(target, mealWithRecipe.id).querySelector(
        '[data-recipe-uuid="r-dated"]',
      ),
    ).toBeNull();
    await waitForCondition(
      () => target.querySelector('[data-editing="true"]') !== null,
      "brouillon sale",
      400,
      flushSync,
    );
    await waitForCondition(
      () => autoSaveFirer !== null,
      "bail tenu (autosave armé)",
      400,
      flushSync,
    );

    const cancel = cancelButton(navActions);
    if (!cancel) throw new Error("Bouton Annuler introuvable");
    cancel.click();
    flushSync();
    getByText(target, "button", "Oui, annuler").click();
    flushSync();

    await waitForCondition(
      () =>
        mealCard(target, mealWithRecipe.id).querySelector(
          '[data-recipe-uuid="r-dated"]',
        ) !== null,
      "brouillon rétabli",
      400,
      flushSync,
    );
    expect(
      mealCard(target, MEAL_B.id).querySelector('[data-recipe-uuid="r-dated"]'),
    ).toBeNull();
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length >= 1,
      "bail rendu après annulation",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-editing="false"]')).not.toBeNull();
  });

  it("réassignation : « Mettre de côté » déplace la recette vers les recettes à planifier", async () => {
    const mealWithRecipe = {
      id: "t20meal000000010",
      date: "2026-12-19T12:00:00.000Z",
      guests: 4,
      recipes: [
        {
          recipeUuid: "r-dated",
          plates: 4,
          typeR: "plat",
          hasOwnPlatesNb: false,
        },
      ],
    };
    locksControl.acquireLock.mockResolvedValue(mine(EVENT_A));
    await seedEvent(EVENT_A, "Fête du village", { meals: [mealWithRecipe] });
    const target = await mountPage();
    openCard(target, mealWithRecipe.id);
    const reassign = mealCard(
      target,
      mealWithRecipe.id,
    ).querySelector<HTMLButtonElement>('button[data-action="reassign-meal"]');
    if (!reassign) throw new Error("Action de réassignation introuvable");

    reassign.click();
    flushSync();
    const setAside = target.querySelector<HTMLInputElement>(
      'input[type="radio"][value="__undated__"]',
    );
    if (!setAside) throw new Error("Option « mettre de côté » introuvable");
    setAside.click();
    flushSync();
    getByText(target, "button", "Déplacer").click();
    flushSync();

    await waitForCondition(
      () => {
        const chip = target.querySelector('[data-recipe-uuid="r-dated"]');
        return chip !== null && chip.closest('[id^="meal-card-"]') === null;
      },
      "recette mise de côté hors des repas datés",
      400,
      flushSync,
    );
    expect(
      mealCard(target, mealWithRecipe.id).querySelector(
        '[data-recipe-uuid="r-dated"]',
      ),
    ).toBeNull();
    await waitForCondition(
      () => target.querySelector('[data-editing="true"]') !== null,
      "brouillon sale",
      400,
      flushSync,
    );
    await waitForCondition(
      () => autoSaveFirer !== null,
      "bail tenu (autosave armé)",
      400,
      flushSync,
    );
  });
});
