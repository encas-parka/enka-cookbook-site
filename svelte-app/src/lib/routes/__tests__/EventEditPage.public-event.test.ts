/**
 * @vitest-environment happy-dom
 */

/**
 * EventEditPage — événement publié sur les pages publiques des équipes
 * (contrat de données : opt-in par équipe dans le panneau de réglages, une
 * case par équipe éligible, modale en copie, dirty/save des champs publics,
 * décoche sans perte, recoche avec valeurs publiques, badge pour tous les
 * participants).
 *
 * Seam : vraies page, eventsStore, pb-sync, teamPageStore et Dexie, sur le
 * transport PocketBase factice. Seuls la route, les stores de session,
 * d'équipes, de recettes, navbar et status bar sont doublés (même harnais que
 * `EventEditPage.journey.test.ts`).
 */

const EVENT_ID = "t05evedit0000001";
const USER_ID = "t05user000000001";

const TEAM_A = { id: "t05team000000001", name: "Cantine Alpha" };
const TEAM_B = { id: "t05team000000002", name: "Cantine Beta" };
const TEAM_DRAFT = { id: "t05team000000003", name: "Cantine Brouillon" };
const TEAM_NO_EVENTS = {
  id: "t05team000000004",
  name: "Cantine Sans Événements",
};

const globalUi = vi.hoisted(() => ({ desktop: false }));
const teamsState = vi.hoisted(() => ({
  myTeams: [] as Array<{ id: string; name: string }>,
}));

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
    get myTeams() {
      return teamsState.myTeams;
    },
    getTeamById: (id: string) =>
      teamsState.myTeams.find((team) => team.id === id),
    teamNames: (ids: string[]) =>
      ids.map(
        (id) => teamsState.myTeams.find((team) => team.id === id)?.name || id,
      ),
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
import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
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

function teamPageRecord(
  teamId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = "2026-12-20 09:00:00.000Z";
  return {
    id: `t05page${teamId.slice(-4)}00001`,
    created: now,
    updated: now,
    team: teamId,
    slug: `cantine-${teamId.slice(-4)}`,
    published: true,
    publicEventsEnabled: true,
    ...overrides,
  };
}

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

/** `FakePocketBase.seed()` remplace la collection : on s'appuie sur `records()`
 *  pour ajouter une page par équipe dans le même état serveur. */
function seedTeamPage(
  teamId: string,
  overrides: Record<string, unknown> = {},
): void {
  const fake = currentFakePb();
  fake.seed("team_pages", [
    ...fake.records("team_pages"),
    teamPageRecord(teamId, overrides),
  ]);
}

async function mountPage(): Promise<{
  target: HTMLElement;
  actions: HTMLElement;
}> {
  // Le bloc Pages publiques vit dans le LeftPanel : en desktop il est rendu
  // directement (pas de drawer mobile à ouvrir).
  globalUi.desktop = true;
  const target = mountSvelte(EventEditPage);
  await waitForCondition(
    () => target.textContent?.includes("Fête du village") === true,
    "événement rendu",
    400,
    flushSync,
  );
  return { target, actions: mountNavActionsProbe() };
}

function publicBlock(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-section="public-pages"]');
}

function teamToggleInput(
  target: HTMLElement,
  teamId: string,
): HTMLInputElement | null {
  return target.querySelector<HTMLInputElement>(
    `input[data-action="toggle-public-team"][data-team-id="${teamId}"]`,
  );
}

function teamToggle(target: HTMLElement, teamId: string): HTMLInputElement {
  const input = teamToggleInput(target, teamId);
  if (!input) throw new Error(`Case de l'équipe ${teamId} introuvable`);
  return input;
}

async function waitForTeamToggle(
  target: HTMLElement,
  teamId: string,
): Promise<HTMLInputElement> {
  await waitForCondition(
    () =>
      target.querySelector(
        `input[data-action="toggle-public-team"][data-team-id="${teamId}"]`,
      ) !== null,
    `case de l'équipe ${teamId} rendue`,
    400,
    flushSync,
  );
  return teamToggle(target, teamId);
}

async function waitForToggleActionable(
  target: HTMLElement,
  teamId: string,
): Promise<HTMLInputElement> {
  const input = await waitForTeamToggle(target, teamId);
  await waitForCondition(
    () => teamToggleInput(target, teamId)?.disabled === false,
    "case actionnable",
    400,
    flushSync,
  );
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

async function checkTeamAndOpenModal(
  target: HTMLElement,
  teamId: string,
): Promise<void> {
  await waitForToggleActionable(target, teamId);
  teamToggle(target, teamId).click();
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

describe("EventEditPage — événement publié par équipe", () => {
  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore, teamPageStore],
      sessionStorage: true,
    });
    toastStub.reset();
    globalUi.desktop = false;
    teamsState.myTeams = [];
    teamPageStore.setIdentity(USER_ID);
    await eventsStore.loadCache();
  });

  afterEach(() => {
    cleanupSvelte();
    globalUi.desktop = false;
    teamsState.myTeams = [];
  });

  it("sans équipe éligible, le bloc Pages publiques est absent", async () => {
    teamsState.myTeams = [TEAM_DRAFT, TEAM_NO_EVENTS];
    seedTeamPage(TEAM_DRAFT.id, { published: false });
    seedTeamPage(TEAM_NO_EVENTS.id, { publicEventsEnabled: false });
    await seedEvent();

    const { target } = await mountPage();
    await waitForTick(3);

    expect(publicBlock(target)).toBeNull();
    expect(
      target.querySelector('input[data-action="toggle-public-team"]'),
    ).toBeNull();
  });

  it("affiche une case par équipe éligible, libellée avec le nom de l'équipe", async () => {
    teamsState.myTeams = [TEAM_A, TEAM_B, TEAM_DRAFT, TEAM_NO_EVENTS];
    seedTeamPage(TEAM_A.id);
    seedTeamPage(TEAM_B.id);
    seedTeamPage(TEAM_DRAFT.id, { published: false });
    seedTeamPage(TEAM_NO_EVENTS.id, { publicEventsEnabled: false });
    await seedEvent();

    const { target } = await mountPage();
    await waitForTeamToggle(target, TEAM_A.id);
    await waitForTeamToggle(target, TEAM_B.id);
    await waitForTick(2);

    expect(publicBlock(target)).not.toBeNull();
    expect(
      target.querySelectorAll('input[data-action="toggle-public-team"]'),
    ).toHaveLength(2);
    expect(
      target.querySelector(
        `input[data-action="toggle-public-team"][data-team-id="${TEAM_DRAFT.id}"]`,
      ),
    ).toBeNull();
    expect(
      target.querySelector(
        `input[data-action="toggle-public-team"][data-team-id="${TEAM_NO_EVENTS.id}"]`,
      ),
    ).toBeNull();
    expect(
      teamToggle(target, TEAM_A.id).closest("label")?.textContent,
    ).toContain(TEAM_A.name);
    expect(
      teamToggle(target, TEAM_B.id).closest("label")?.textContent,
    ).toContain(TEAM_B.name);
    expect(
      publicBlock(target)?.querySelector('[data-role="public-warning"]'),
    ).not.toBeNull();
  });

  it("cocher une équipe ouvre la modale pré-remplie en copie ; Enregistrer persiste publicTeams et le miroir", async () => {
    teamsState.myTeams = [TEAM_A];
    seedTeamPage(TEAM_A.id);
    await seedEvent();
    const { target, actions } = await mountPage();

    await checkTeamAndOpenModal(target, TEAM_A.id);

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
    expect(
      publicBlock(target)?.querySelector('[data-role="public-warning"]'),
    ).not.toBeNull();
    expect(currentFakePb().records("locks")).toHaveLength(1);
    expect(serverEvent().listedPublicly).toBeFalsy();

    setField(target, "public-description", "Description publique");
    setField(target, "public-location", "Lieu public du service");
    await closeModalByConfirm(target);

    expect(teamToggle(target, TEAM_A.id).checked).toBe(true);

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
    expect(serverEvent().publicTeams).toEqual([
      { id: TEAM_A.id, name: TEAM_A.name },
    ]);
    expect(serverEvent().publicDescription).toBe("Description publique");
    expect(serverEvent().publicLocation).toBe("Lieu public du service");
    expect(String(serverEvent().publicDateStart)).toContain("2026-12-19");
    expect(String(serverEvent().publicDateEnd)).toContain("2026-12-20");

    // L'événement interne n'est pas réécrit par la copie publique.
    expect(serverEvent().description).toBe(INTERNAL.description);
    expect(serverEvent().location).toBe(INTERNAL.location);
    expect(serverEvent().name).toBe(INTERNAL.name);
  });

  it("plusieurs équipes : cases indépendantes, la seconde coche n'ouvre pas la modale", async () => {
    teamsState.myTeams = [TEAM_A, TEAM_B];
    seedTeamPage(TEAM_A.id);
    seedTeamPage(TEAM_B.id);
    await seedEvent();
    const { target, actions } = await mountPage();

    await checkTeamAndOpenModal(target, TEAM_A.id);
    await closeModalByConfirm(target);

    await waitForToggleActionable(target, TEAM_B.id);
    teamToggle(target, TEAM_B.id).click();
    flushSync();
    await waitForTick(2);

    expect(modalDialog(target)).toBeNull();
    expect(teamToggle(target, TEAM_B.id).checked).toBe(true);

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
      () => (serverEvent().publicTeams ?? []).length === 2,
      "les deux équipes sont publiées",
      600,
      flushSync,
    );
    expect(serverEvent().publicTeams).toEqual([
      { id: TEAM_A.id, name: TEAM_A.name },
      { id: TEAM_B.id, name: TEAM_B.name },
    ]);
  });

  it("la modale refuse une date de début vide ou une fin antérieure sans fermer", async () => {
    teamsState.myTeams = [TEAM_A];
    seedTeamPage(TEAM_A.id);
    await seedEvent();
    const { target } = await mountPage();
    await checkTeamAndOpenModal(target, TEAM_A.id);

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

  it("décocher retire l'équipe sans vider les champs publics ; recocher rouvre la modale avec les valeurs publiques", async () => {
    teamsState.myTeams = [TEAM_A];
    seedTeamPage(TEAM_A.id);
    await seedEvent({
      listedPublicly: true,
      publicTeams: [{ id: TEAM_A.id, name: TEAM_A.name }],
      publicDescription: "Publique existante",
      publicDateStart: "2026-12-24 00:00:00.000Z",
      publicDateEnd: "",
      publicLocation: "Lieu public existant",
    });
    const { target, actions } = await mountPage();

    await waitForCondition(
      () => teamToggleInput(target, TEAM_A.id)?.checked === true,
      "case cochée depuis l'événement persisté",
      400,
      flushSync,
    );

    await waitForToggleActionable(target, TEAM_A.id);
    teamToggle(target, TEAM_A.id).click();
    flushSync();
    await waitForCondition(
      () => teamToggleInput(target, TEAM_A.id)?.checked === false,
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
    expect(serverEvent().publicTeams ?? []).toEqual([]);
    expect(serverEvent().publicDescription).toBe("Publique existante");
    expect(serverEvent().publicLocation).toBe("Lieu public existant");
    expect(String(serverEvent().publicDateStart)).toContain("2026-12-24");

    await checkTeamAndOpenModal(target, TEAM_A.id);
    expect(field(target, "public-description").value).toBe(
      "Publique existante",
    );
    expect(field(target, "public-date-start").value).toBe("2026-12-24");
    expect(field(target, "public-date-end").value).toBe("");
    expect(field(target, "public-location").value).toBe("Lieu public existant");
  });

  it("annuler la modale rétablit l'état d'avant la coche et rend le bail", async () => {
    teamsState.myTeams = [TEAM_A];
    seedTeamPage(TEAM_A.id);
    await seedEvent();
    const { target, actions } = await mountPage();
    await checkTeamAndOpenModal(target, TEAM_A.id);

    setField(target, "public-description", "Brouillon de modale");
    cancelModalButton(target).click();
    flushSync();

    expect(modalDialog(target)).toBeNull();
    expect(teamToggle(target, TEAM_A.id).checked).toBe(false);
    await waitForCondition(
      () =>
        currentFakePb().records("locks")[0]?.userId == null &&
        saveButton(actions)?.disabled === true,
      "brouillon propre et bail rendu",
      400,
      flushSync,
    );
    expect(serverEvent().listedPublicly).toBeFalsy();

    await checkTeamAndOpenModal(target, TEAM_A.id);
    expect(field(target, "public-description").value).toBe(
      INTERNAL.description,
    );
  });

  it("un participant non membre voit le badge des équipes publiées", async () => {
    teamsState.myTeams = [];
    await seedEvent({
      listedPublicly: true,
      publicTeams: [{ id: "t10team000000009", name: "Cantine Publique" }],
      publicDateStart: "2026-12-24 00:00:00.000Z",
      publicLocation: "Lieu public",
    });
    const { target } = await mountPage();
    await waitForCondition(
      () => target.querySelector('[data-role="public-team-badge"]') !== null,
      "badge de page publique rendu",
      400,
      flushSync,
    );
    const badges = target.querySelectorAll<HTMLElement>(
      '[data-role="public-team-badge"]',
    );
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toContain("Cantine Publique");
    expect(publicBlock(target)).toBeNull();
  });
});
