/**
 * @vitest-environment jsdom
 */

/**
 * EventEditPage — parcours d'édition d'un événement (ADR 0002, docs/svelte-app-testing.md).
 *
 * Contrats :
 *  - sans droit d'édition (invité non confirmé), la page ouvre en lecture :
 *    le titre et les gestes d'écriture sont inertes, aucun verrou n'est
 *    pris ;
 *  - un éditeur entre en édition, prend le verrou, renomme l'événement et
 *    l'enregistre : l'écriture est confirmée côté serveur, le store relaie
 *    l'état, la page le rend.
 *
 * Seam : vraies page, eventsStore, pb-sync et Dexie, sur le transport
 * PocketBase factice. Seuls la route, les stores de session, d'équipes, de
 * recettes, navbar et status bar sont doublés : ils portent des contextes
 * hors contrat de cette page.
 */

const EVENT_ID = "t02evedit0000001";
const USER_ID = "t02user000000001";
const OTHER_USER = "t02user000000002";

vi.mock("$lib/router", () => ({
  route: { params: { id: "t02evedit0000001" } },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t02user000000001",
    userName: "Camille",
    userEmail: "camille@enka.test",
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

// EventMealCard lit l'index des recettes ; le catalogue est hors contrat ici.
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
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import EventEditPage from "../EventEditPage.svelte";
import PageActionDock from "$lib/components/ui/PageActionDock.svelte";

const MEAL = {
  id: "t02meal00000001",
  date: "2026-12-19T12:00:00.000Z",
  guests: 4,
  recipes: [],
};

/**
 * Sème l'événement côté serveur ET dans Dexie : le bridge liveQuery alimente
 * `#enrichedMap` sans rejouer la phase réseau de session (même machinerie que
 * les tests store).
 */
async function seedEvent(createdBy: string): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: "Fête du village",
    status: "confirmed",
    createdBy,
    meals: [MEAL] as never,
  } as never);
  currentFakePb().seed("events", [record]);
  await db.events.put(record);
  await waitForTick(3);
}

async function mountPage(): Promise<{
  target: HTMLElement;
  actions: HTMLElement;
}> {
  const target = mountSvelte(EventEditPage);
  await waitForCondition(
    () => target.textContent?.includes("Fête du village") === true,
    "événement rendu",
    400,
    flushSync,
  );
  return { target, actions: mountNavActionsProbe() };
}

/**
 * Harnais page + barre réelle : le composant `PageActionDock` de la coquille
 * est monté à côté de la page et lit le même `NavBarStore` (parcours
 * transversal du dock, sans le poids de `App`).
 */
async function mountPageWithDock(): Promise<{
  target: HTMLElement;
  bar: HTMLElement;
}> {
  const target = mountSvelte(EventEditPage);
  await waitForCondition(
    () => target.textContent?.includes("Fête du village") === true,
    "événement rendu",
    400,
    flushSync,
  );
  const dock = mountSvelte(PageActionDock);
  const bar = dock.querySelector<HTMLElement>('[role="toolbar"]');
  if (!bar) throw new Error("Barre d'actions introuvable");
  return { target, bar };
}

/** Le bouton qui porte le titre — seule porte d'entrée en édition. */
function titleButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'button[data-action="edit-title"]',
  );
  if (!button) throw new Error("Titre de l'événement introuvable");
  return button;
}

/** Le bouton d'enregistrement du snippet d'actions (le sticky n'existe plus). */
function saveButton(actions: HTMLElement): HTMLButtonElement | null {
  return actions.querySelector<HTMLButtonElement>('button[data-action="save"]');
}

/** Le champ d'édition du titre, nommé pour l'accessibilité. */
function titleInput(target: HTMLElement): HTMLInputElement | null {
  return target.querySelector<HTMLInputElement>(
    'input[aria-label="Nom de l\'événement"]',
  );
}

describe("EventEditPage — parcours d'édition", () => {
  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore],
      sessionStorage: true,
    });
    await eventsStore.loadCache();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("un invité non confirmé ouvre en lecture : aucun geste d'écriture, aucun verrou", async () => {
    await seedEvent(OTHER_USER);
    const { target, actions } = await mountPage();

    // Le snippet est la seule source des actions : plus de doublon dans le corps.
    expect(target.querySelector('button[data-action="save"]')).toBeNull();
    expect(
      actions.querySelector('[aria-label="Exporter les recettes en Markdown"]'),
    ).not.toBeNull();
    expect(actions.textContent).toContain("Enregistrer");
    expect(saveButton(actions)?.disabled).toBe(true);

    const title = titleButton(target);
    expect(title.disabled).toBe(true);
    title.click();
    flushSync();
    expect(titleInput(target)).toBeNull();

    const addMeal = target.querySelector<HTMLButtonElement>(
      'button[data-action="add-meal"]',
    );
    if (!addMeal) throw new Error("Action « Ajouter un repas » introuvable");
    expect(addMeal.disabled).toBe(true);
    addMeal.click();
    flushSync();

    expect(currentFakePb().records("locks")).toHaveLength(0);
    expect(eventsStore.getEventById(EVENT_ID)?.meals).toHaveLength(1);
  });

  it("un éditeur prend le verrou, renomme et enregistre : serveur, store et page concordent", async () => {
    await seedEvent(USER_ID);
    const { target, actions } = await mountPage();

    const title = titleButton(target);
    await waitForCondition(
      () => title.disabled === false,
      "titre actionnable (fin de l'init du verrou)",
      400,
      flushSync,
    );
    title.click();
    flushSync();

    const nameInput = titleInput(target);
    if (!nameInput) throw new Error("Champ nom introuvable");
    nameInput.focus();
    flushSync();

    // Le focus arme l'édition (acquisition du verrou asynchrone) : attendre le
    // mode édition avant de saisir, sinon le handler de saisie se retire
    // pendant l'acquisition en vol.
    await waitForCondition(
      () => actions.textContent?.includes("Annuler") === true,
      "mode édition actif",
      400,
      flushSync,
    );
    await waitForCondition(
      () => currentFakePb().records("locks").length === 1,
      "verrou d'édition pris",
      400,
      flushSync,
    );
    expect(currentFakePb().records("locks")[0]?.userId).toBe(USER_ID);

    setInputValue(nameInput, "Fête du hameau");

    const save = saveButton(actions);
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    await waitForCondition(
      () => save.disabled === false,
      "sauvegarde disponible (état dirty propagé)",
      400,
      flushSync,
    );
    save.click();
    flushSync();

    await waitForCondition(
      () => currentFakePb().records("events")[0]?.name === "Fête du hameau",
      "écriture confirmée côté serveur",
      600,
      flushSync,
    );
    // La projection du store arrive avec le bridge liveQuery : sous charge
    // (suite complète), elle peut suivre l'écriture serveur d'un tick.
    await waitForCondition(
      () => eventsStore.getEventById(EVENT_ID)?.name === "Fête du hameau",
      "store relu avec la valeur enregistrée",
      600,
      flushSync,
    );

    // Retour à la lecture : le titre re-rendu porte la valeur enregistrée.
    // Le save désactive le champ au passage : attendre sa réactivation, puis
    // lui délivrer le blur que jsdom ne propage pas hors focus.
    expect(nameInput.value).toBe("Fête du hameau");
    await waitForCondition(
      () => nameInput.disabled === false,
      "champ titre réactivé",
      400,
      flushSync,
    );
    nameInput.focus();
    nameInput.dispatchEvent(new FocusEvent("blur"));
    flushSync();
    await waitForCondition(
      () =>
        target.querySelector("h1")?.textContent?.trim() === "Fête du hameau",
      "titre relu avec la valeur enregistrée",
      400,
      flushSync,
    );

    // Le verrou a bien été rendu après la sauvegarde.
    await waitForCondition(
      () =>
        currentFakePb().records("locks")[0]?.userId === null ||
        currentFakePb().records("locks")[0]?.userId === undefined,
      "verrou rendu",
      400,
      flushSync,
    );
  });

  it("sauvegarde depuis la barre d'actions réelle : le dock porte l'action et son clic persiste", async () => {
    await seedEvent(USER_ID);
    const { target, bar } = await mountPageWithDock();

    expect(bar.textContent).toContain("Enregistrer");

    const title = titleButton(target);
    await waitForCondition(
      () => title.disabled === false,
      "titre actionnable (fin de l'init du verrou)",
      400,
      flushSync,
    );
    title.click();
    flushSync();

    const nameInput = titleInput(target);
    if (!nameInput) throw new Error("Champ nom introuvable");
    nameInput.focus();
    flushSync();

    await waitForCondition(
      () => bar.textContent?.includes("Annuler") === true,
      "mode édition actif",
      400,
      flushSync,
    );
    await waitForCondition(
      () => currentFakePb().records("locks").length === 1,
      "verrou d'édition pris",
      400,
      flushSync,
    );

    setInputValue(nameInput, "Fête du hameau");

    const save = bar.querySelector<HTMLButtonElement>(
      'button[data-action="save"]',
    );
    if (!save) throw new Error("Bouton Enregistrer introuvable dans la barre");
    await waitForCondition(
      () => save.disabled === false,
      "sauvegarde disponible (état dirty propagé)",
      400,
      flushSync,
    );
    save.click();
    flushSync();

    await waitForCondition(
      () => currentFakePb().records("events")[0]?.name === "Fête du hameau",
      "écriture confirmée côté serveur",
      600,
      flushSync,
    );
    await waitForCondition(
      () => eventsStore.getEventById(EVENT_ID)?.name === "Fête du hameau",
      "store relu avec la valeur enregistrée",
      600,
      flushSync,
    );
  });
});
