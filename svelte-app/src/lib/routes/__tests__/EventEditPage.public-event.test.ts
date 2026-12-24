/**
 * @vitest-environment happy-dom
 */

/**
 * EventEditPage — événement publié sur les pages publiques des équipes
 * (contrat de données : coche, modale en copie, dirty/save des champs
 * publics, décoche sans perte, recoche avec valeurs publiques).
 *
 * Seam : vraies page, eventsStore, pb-sync et Dexie, sur le transport
 * PocketBase factice. Seuls la route, les stores de session, d'équipes, de
 * recettes, navbar et status bar sont doublés (même harnais que
 * `EventEditPage.journey.test.ts`).
 */

const EVENT_ID = "t05evedit0000001";
const USER_ID = "t05user000000001";

const globalUi = vi.hoisted(() => ({ desktop: false }));

vi.mock("$lib/router", () => ({
  route: { params: { id: "t05evedit0000001" } },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t05user000000001",
    userName: "Camille",
    userEmail: "camille@enka.test",
    userTeams: [],
    isAuthenticated: true,
    isMobile: true,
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
import { toastStub } from "$lib/test/toast-stub";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import EventEditPage from "../EventEditPage.svelte";

const MEAL = {
  id: "t05meal00000001",
  date: "2026-12-19T12:00:00.000Z",
  guests: 4,
  recipes: [],
};

const INTERNAL = {
  name: "Fête du village",
  description: "Description interne",
  location: "Lieu interne",
  dateStart: "2026-12-19 12:00:00.000Z",
  dateEnd: "2026-12-20 12:00:00.000Z",
};

async function seedEvent(
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: INTERNAL.name,
    status: "confirmed",
    createdBy: USER_ID,
    description: INTERNAL.description,
    location: INTERNAL.location,
    dateStart: INTERNAL.dateStart,
    dateEnd: INTERNAL.dateEnd,
    meals: [MEAL] as never,
    ...overrides,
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

function listedToggle(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[data-action="toggle-listed-publicly"]',
  );
  if (!input) throw new Error("Case d'affichage public introuvable");
  return input;
}

function modalDialog(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="dialog"]');
}

function field(target: HTMLElement, name: string): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `[data-field="${name}"]`,
  );
  if (!input) throw new Error(`Champ ${name} introuvable`);
  return input;
}

function setField(target: HTMLElement, name: string, value: string): void {
  setInputValue(field(target, name), value);
}

function confirmModalButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'button[data-action="confirm-public-fields"]',
  );
  if (!button) throw new Error("Bouton Enregistrer de la modale introuvable");
  return button;
}

function cancelModalButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'button[data-action="cancel-public-fields"]',
  );
  if (!button) throw new Error("Bouton Annuler de la modale introuvable");
  return button;
}

function saveButton(actions: HTMLElement): HTMLButtonElement | null {
  return actions.querySelector<HTMLButtonElement>('button[data-action="save"]');
}

function serverEvent(): Record<string, any> {
  return (currentFakePb().records("events")[0] ?? {}) as Record<string, any>;
}

async function openModalFromCheckbox(target: HTMLElement): Promise<void> {
  await waitForCondition(
    () => listedToggle(target).disabled === false,
    "case d'affichage public actionnable",
    400,
    flushSync,
  );
  listedToggle(target).click();
  flushSync();
  await waitForCondition(
    () => modalDialog(target) !== null,
    "modale des champs publics ouverte",
    400,
    flushSync,
  );
}

async function closeModalByConfirm(target: HTMLElement): Promise<void> {
  confirmModalButton(target).click();
  flushSync();
  await waitForCondition(
    () => modalDialog(target) === null,
    "modale des champs publics fermée",
    400,
    flushSync,
  );
}

describe("EventEditPage — événement publié", () => {
  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore],
      sessionStorage: true,
    });
    toastStub.reset();
    globalUi.desktop = false;
    await eventsStore.loadCache();
  });

  afterEach(() => {
    cleanupSvelte();
    globalUi.desktop = false;
  });

  it("cocher ouvre la modale pré-remplie en copie des valeurs internes et l'avertissement", async () => {
    await seedEvent();
    const { target } = await mountPage();

    await openModalFromCheckbox(target);

    expect(modalDialog(target)).not.toBeNull();
    expect(field(target, "public-description").value).toBe(
      INTERNAL.description,
    );
    expect(field(target, "public-date-start").value).toBe("2026-12-19");
    expect(field(target, "public-date-end").value).toBe("2026-12-20");
    expect(field(target, "public-location").value).toBe(INTERNAL.location);
    expect(
      target.querySelector('[data-role="public-copy-notice"]'),
    ).not.toBeNull();
    expect(target.querySelector('[data-role="public-warning"]')).not.toBeNull();
    expect(currentFakePb().records("locks")).toHaveLength(1);
    expect(serverEvent().listedPublicly).toBeFalsy();
  });

  it("la modale valide et retourne au formulaire ; Enregistrer persiste les champs publics sans toucher l'interne", async () => {
    await seedEvent();
    const { target, actions } = await mountPage();

    await openModalFromCheckbox(target);
    setField(target, "public-description", "Description publique");
    setField(target, "public-location", "Lieu public du service");

    await closeModalByConfirm(target);
    expect(listedToggle(target).checked).toBe(true);
    expect(target.querySelector('[data-role="public-warning"]')).not.toBeNull();

    const save = saveButton(actions);
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    await waitForCondition(
      () => save.disabled === false,
      "sauvegarde disponible",
      400,
      flushSync,
    );
    save.click();
    flushSync();

    await waitForCondition(
      () => serverEvent().listedPublicly === true,
      "champs publics persistés",
      600,
      flushSync,
    );
    expect(serverEvent().publicDescription).toBe("Description publique");
    expect(serverEvent().publicLocation).toBe("Lieu public du service");
    expect(String(serverEvent().publicDateStart)).toContain("2026-12-19");
    expect(String(serverEvent().publicDateEnd)).toContain("2026-12-20");

    // L'événement interne n'est pas réécrit par la copie publique.
    expect(serverEvent().description).toBe(INTERNAL.description);
    expect(serverEvent().location).toBe(INTERNAL.location);
    expect(serverEvent().name).toBe(INTERNAL.name);
  });

  it("la modale refuse une date de début vide ou une fin antérieure sans fermer", async () => {
    await seedEvent();
    const { target } = await mountPage();
    await openModalFromCheckbox(target);

    setField(target, "public-date-start", "");
    confirmModalButton(target).click();
    flushSync();
    expect(modalDialog(target)).not.toBeNull();
    expect(
      target.querySelector('[data-role="public-fields-error"]'),
    ).not.toBeNull();
    expect(serverEvent().listedPublicly).toBeFalsy();

    setField(target, "public-date-start", "2026-12-20");
    setField(target, "public-date-end", "2026-12-19");
    confirmModalButton(target).click();
    flushSync();
    expect(modalDialog(target)).not.toBeNull();
    expect(
      target.querySelector('[data-role="public-fields-error"]'),
    ).not.toBeNull();

    setField(target, "public-date-end", "2026-12-21");
    await closeModalByConfirm(target);
    expect(modalDialog(target)).toBeNull();
  });

  it("décocher retire du public sans vider les champs publics ; recocher rouvre la modale avec les valeurs publiques", async () => {
    await seedEvent({
      listedPublicly: true,
      publicDescription: "Publique existante",
      publicDateStart: "2026-12-24 00:00:00.000Z",
      publicDateEnd: "",
      publicLocation: "Lieu public existant",
    });
    const { target, actions } = await mountPage();

    await waitForCondition(
      () => listedToggle(target).checked === true,
      "case cochée depuis l'événement persisté",
      400,
      flushSync,
    );
    expect(target.querySelector('[data-role="public-warning"]')).not.toBeNull();

    await waitForCondition(
      () => listedToggle(target).disabled === false,
      "case actionnable",
      400,
      flushSync,
    );
    listedToggle(target).click();
    flushSync();
    await waitForCondition(
      () =>
        listedToggle(target).checked === false &&
        target.querySelector('[data-role="public-warning"]') === null,
      "case décochée",
      400,
      flushSync,
    );
    expect(modalDialog(target)).toBeNull();

    const save = saveButton(actions);
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    await waitForCondition(
      () => save.disabled === false,
      "sauvegarde disponible après décoche",
      400,
      flushSync,
    );
    save.click();
    flushSync();
    await waitForCondition(
      () => serverEvent().listedPublicly === false,
      "décoche persistée",
      600,
      flushSync,
    );
    expect(serverEvent().publicDescription).toBe("Publique existante");
    expect(serverEvent().publicLocation).toBe("Lieu public existant");
    expect(String(serverEvent().publicDateStart)).toContain("2026-12-24");

    await openModalFromCheckbox(target);
    expect(field(target, "public-description").value).toBe(
      "Publique existante",
    );
    expect(field(target, "public-date-start").value).toBe("2026-12-24");
    expect(field(target, "public-date-end").value).toBe("");
    expect(field(target, "public-location").value).toBe("Lieu public existant");
  });

  it("annuler la modale rétablit l'état d'avant la coche et rend le bail", async () => {
    await seedEvent();
    const { target, actions } = await mountPage();
    await openModalFromCheckbox(target);

    setField(target, "public-description", "Brouillon de modale");
    cancelModalButton(target).click();
    flushSync();

    expect(modalDialog(target)).toBeNull();
    expect(listedToggle(target).checked).toBe(false);
    expect(target.querySelector('[data-role="public-warning"]')).toBeNull();
    await waitForCondition(
      () =>
        currentFakePb().records("locks")[0]?.userId == null &&
        saveButton(actions)?.disabled === true,
      "brouillon propre et bail rendu",
      400,
      flushSync,
    );
    expect(serverEvent().listedPublicly).toBeFalsy();

    await openModalFromCheckbox(target);
    expect(field(target, "public-description").value).toBe(
      INTERNAL.description,
    );
  });
});
