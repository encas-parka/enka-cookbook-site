/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeSharingSummary — gouvernance en lecture seule de la fiche (ADR 0018,
 * docs/svelte-app-testing.md).
 *
 * Contrat : la fiche n'écrit jamais de droit. Auteur : auteur, collaborateurs,
 * tous les événements liés et le chip d'audience. Non-auteur : ligne compacte,
 * événements liés dont il fait partie, lien discret vers la version
 * alternative. Seule action d'usage : ajout au menu (`addRecipeToEvent`),
 * ouvert aux événements que l'utilisateur peut modifier au sens serveur.
 */

vi.mock("$lib/router", () => ({
  searchParams: new URLSearchParams(),
  p: (path: string) => path,
}));

const state = vi.hoisted(() => ({
  userId: "author00000001",
  userName: "Aline",
  isAuthenticated: true,
  isMobile: false,
  userTeams: [] as string[],
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({ globalState: state }));

const teams = vi.hoisted(() => {
  const records = new Map<
    string,
    { members: Array<{ id: string; userId: string; name: string }> }
  >();
  return { records };
});

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    teams: [],
    getTeamById: (id: string) => teams.records.get(id),
  },
}));

const events = vi.hoisted(() => {
  const records = new Map<string, Record<string, unknown>>();
  return {
    records,
    currentEvents: [] as Array<Record<string, unknown>>,
  };
});

const addToMenu = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: (id: string) => events.records.get(id),
    get currentEvents() {
      return events.currentEvents;
    },
    addRecipeToEvent: addToMenu,
  },
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: vi.fn(),
  resolveUserNames: vi.fn(async (ids: string[]) => {
    const names = new Map<string, string>();
    if (ids.includes("author00000001")) names.set("author00000001", "Aline");
    if (ids.includes("collab00000001")) names.set("collab00000001", "Benoît");
    return names;
  }),
}));

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { toastStub } from "$lib/test/toast-stub";
import type { RecipeForDisplay } from "$lib/types/recipes.types";
import RecipeSharingSummary from "../RecipeSharingSummary.svelte";

const AUTHOR = "author00000001";
const COLLABORATOR = "collab00000001";
const GUEST = "guest00000001";
const RECIPE_ID = "recipe00000001";
const EVENT_IN_MENU = "event000000001";
const EVENT_ADDABLE = "event000000002";
const EVENT_HIDDEN = "event000000003";
const EVENT_LINKED_NOT_IN_MENU = "event000000004";
const TEAM_VISIBLE = "team0000000001";

function mealReferencing(recipeId: string) {
  return {
    id: "meal0000000001",
    date: "",
    guests: 4,
    recipes: [{ recipeUuid: recipeId, plates: 4, typeR: "plat" }],
  };
}

function eventRecord(overrides: Record<string, unknown> = {}) {
  return {
    createdBy: AUTHOR,
    guestUsers: [],
    teams: [],
    contributors: [],
    meals: [],
    ...overrides,
  };
}

function recipe(overrides: Record<string, unknown> = {}): RecipeForDisplay {
  return {
    id: RECIPE_ID,
    title: "Tarte aux pommes",
    typeR: "plat",
    createdBy: AUTHOR,
    permissionWrite: [AUTHOR, COLLABORATOR],
    eventIds: [EVENT_IN_MENU, EVENT_HIDDEN],
    ...overrides,
  } as unknown as RecipeForDisplay;
}

function mountSummary(overrides: Record<string, unknown> = {}) {
  return mountSvelte(RecipeSharingSummary, {
    recipe: recipe(),
    isAuthor: true,
    editHref: `/recipe/${RECIPE_ID}/edit?focus=sharing`,
    duplicateHref: `/recipe/${RECIPE_ID}/duplicate`,
    ...overrides,
  });
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

function openAddEvent(target: HTMLElement): void {
  const button = target.querySelector<HTMLElement>(
    '[data-action="open-add-event"]',
  );
  if (!button) throw new Error("Point d'entrée de l'ajout au menu introuvable");
  button.click();
  flushSync();
}

function confirmButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    '[data-action="confirm-add-event"]',
  );
  if (!button) throw new Error("Bouton de confirmation introuvable");
  return button;
}

beforeEach(() => {
  toastStub.reset();
  addToMenu.mockClear();
  state.userId = AUTHOR;
  state.userTeams = [];
  events.records.clear();
  events.records.set(
    EVENT_IN_MENU,
    eventRecord({
      id: EVENT_IN_MENU,
      name: "Fête des voisins",
      guestUsers: [GUEST, "guest00000002"],
      teams: [TEAM_VISIBLE],
      meals: [mealReferencing(RECIPE_ID)],
    }),
  );
  events.records.set(
    EVENT_ADDABLE,
    eventRecord({
      id: EVENT_ADDABLE,
      name: "Marché de Noël",
      guestUsers: [GUEST, "guest00000003"],
    }),
  );
  events.records.set(
    EVENT_LINKED_NOT_IN_MENU,
    eventRecord({
      id: EVENT_LINKED_NOT_IN_MENU,
      name: "Pique-nique du printemps",
      guestUsers: [GUEST],
    }),
  );
  teams.records.clear();
  teams.records.set(TEAM_VISIBLE, {
    members: [
      { id: "teamMember00001", userId: "teamMember00001", name: "Dora" },
      { id: GUEST, userId: GUEST, name: "Émile" },
    ],
  });
  events.currentEvents = [
    {
      id: EVENT_IN_MENU,
      name: "Fête des voisins",
      status: "confirmed",
      createdBy: AUTHOR,
      guestUsers: [GUEST, "guest00000002"],
      teams: [TEAM_VISIBLE],
      contributors: [],
      meals: [mealReferencing(RECIPE_ID)],
    },
    {
      id: EVENT_ADDABLE,
      name: "Marché de Noël",
      status: "confirmed",
      createdBy: AUTHOR,
      guestUsers: [GUEST, "guest00000003"],
      teams: [],
      contributors: [],
      meals: [],
    },
    {
      id: EVENT_LINKED_NOT_IN_MENU,
      name: "Pique-nique du printemps",
      status: "proposition",
      createdBy: AUTHOR,
      guestUsers: [GUEST],
      teams: [],
      contributors: [],
      meals: [],
    },
    {
      id: "event000000009",
      name: "Vieux marché",
      status: "archive",
      createdBy: AUTHOR,
      guestUsers: [],
      teams: [],
      contributors: [],
      meals: [],
    },
  ];
});

afterEach(() => cleanupSvelte());

describe("RecipeSharingSummary — auteur", () => {
  it("affiche auteur, collaborateurs, événements liés et le chip d'audience", async () => {
    const target = mountSummary();

    await waitForCondition(
      () => text(target).includes("Benoît"),
      "le nom du collaborateur est résolu",
      200,
      flushSync,
    );

    const content = text(target);
    expect(content).toContain("Aline");
    expect(content).toContain("Benoît");
    expect(content).toContain("Fête des voisins");
    expect(content).not.toContain("Vous pouvez modifier cette recette");

    const hidden = target.querySelector(`[data-event-id="${EVENT_HIDDEN}"]`);
    expect(text(hidden as HTMLElement)).toContain("Événement non consultable");

    const chip = target.querySelector<HTMLElement>(
      '[data-role="event-share-chip"]',
    );
    if (!chip) throw new Error("Chip de partage introuvable");
    expect(text(chip)).toBe("3+ via événements");
    expect(chip.getAttribute("data-hidden")).toBe("true");
  });

  it("auteur : CTA vers l'éditeur, pas de note de version alternative", () => {
    const target = mountSummary();

    const cta = target.querySelector<HTMLElement>(
      '[data-action="edit-sharing"]',
    );
    if (!cta) throw new Error("CTA des droits introuvable");
    expect(cta.getAttribute("href")).toBe(
      `/recipe/${RECIPE_ID}/edit?focus=sharing`,
    );
    expect(text(cta)).toContain("Modifier les droits d'édition");
    expect(target.querySelector('[data-role="non-author-note"]')).toBeNull();
    expect(
      target.querySelector('[data-action="create-alternative"]'),
    ).toBeNull();
  });

  it("n'offre ni invitation, ni retrait de collaborateur, ni retrait d'événement", () => {
    const target = mountSummary();

    expect(
      target.querySelectorAll('[data-action="remove-contributor"]'),
    ).toHaveLength(0);
    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(0);
    expect(addToMenu).not.toHaveBeenCalled();
  });
});

describe("RecipeSharingSummary — non-auteur", () => {
  it("compact, événements liés filtrés, lien de version alternative", async () => {
    state.userId = GUEST;
    const target = mountSummary({
      isAuthor: false,
      recipe: recipe({
        eventIds: [EVENT_IN_MENU, EVENT_HIDDEN, EVENT_LINKED_NOT_IN_MENU],
      }),
    });

    await waitForCondition(
      () => text(target).includes("Benoît"),
      "le nom du collaborateur est résolu",
      200,
      flushSync,
    );

    const compact = target.querySelector<HTMLElement>(
      '[data-role="sharing-compact"]',
    );
    if (!compact) throw new Error("Ligne compacte introuvable");
    expect(text(compact)).toContain("Auteur :");
    expect(text(compact)).toContain("Aline");
    expect(text(compact)).toContain("Collaborateurs :");
    expect(text(compact)).toContain("Benoît");

    const linked = target.querySelector<HTMLElement>(
      '[data-role="sharing-events"]',
    );
    if (!linked) throw new Error("Événements liés introuvables");
    expect(text(linked)).toContain("Fête des voisins");
    expect(text(linked)).toContain("Pique-nique du printemps");
    expect(text(linked)).not.toContain("Événement non consultable");

    expect(target.querySelector('[data-action="edit-sharing"]')).toBeNull();
    expect(target.querySelector('[data-role="event-share-chip"]')).toBeNull();

    const note = target.querySelector<HTMLElement>(
      '[data-role="non-author-note"]',
    );
    if (!note) throw new Error("Note non-auteur introuvable");
    expect(text(note)).toContain("créez votre propre version");
    expect(
      note
        .querySelector('[data-action="create-alternative"]')
        ?.getAttribute("href"),
    ).toBe(`/recipe/${RECIPE_ID}/duplicate`);
  });
});

describe("RecipeSharingSummary — ajout au menu", () => {
  it("propose les événements vivants absents du menu, y compris déjà liés", () => {
    const target = mountSummary({
      recipe: recipe({ eventIds: [EVENT_LINKED_NOT_IN_MENU] }),
    });

    openAddEvent(target);

    const names = Array.from(
      target.querySelectorAll('[role="dialog"] input[name="event-select"]'),
    ).map((input) => input.closest("label")?.textContent?.trim() ?? "");

    // EVENT_IN_MENU : menu déjà porteur → exclu ; EVENT_ADDABLE : proposable ;
    // EVENT_LINKED_NOT_IN_MENU : lié mais absent du menu → proposable ; l'événement archivé est exclu.
    expect(names).toHaveLength(2);
    expect(names[0]).toContain("Marché de Noël");
    expect(names[1]).toContain("Pique-nique du printemps");
  });

  it("modal en mode menu : écrit le menu seul, jamais de lien", async () => {
    const target = mountSummary();
    openAddEvent(target);

    expect(text(target)).toContain("Ajouter au menu d'un événement");
    expect(text(target)).toContain("Cela ne donne aucun droit d'édition");
    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note d'auteur introuvable");
    expect(note.getAttribute("data-author")).toBe("true");
    expect(text(note)).toContain("liez-la à l'événement depuis l'éditeur");
    expect(
      note.querySelector('[data-action="edit-sharing"]')?.getAttribute("href"),
    ).toBe(`/recipe/${RECIPE_ID}/edit?focus=sharing`);

    confirmButton(target).click();
    await waitForCondition(
      () => addToMenu.mock.calls.length === 1,
      "l'ajout au menu est émis",
      200,
      flushSync,
    );

    expect(addToMenu).toHaveBeenCalledWith(EVENT_ADDABLE, RECIPE_ID, "plat");
  });

  it("modal en mode menu, non-auteur : note et lien de version alternative", () => {
    state.userId = GUEST;
    const target = mountSummary({ isAuthor: false });
    openAddEvent(target);

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note du mode menu introuvable");
    expect(note.getAttribute("data-author")).toBe("false");
    expect(text(note)).toContain("créez votre propre version");
    expect(
      note
        .querySelector('[data-action="create-alternative"]')
        ?.getAttribute("href"),
    ).toBe(`/recipe/${RECIPE_ID}/duplicate`);
    expect(note.querySelector('[data-action="edit-sharing"]')).toBeNull();
  });

  it("un invité individuel peut ajouter la recette au menu de son événement", () => {
    state.userId = GUEST;
    const target = mountSummary({ isAuthor: false });

    expect(
      target.querySelector('[data-action="open-add-event"]'),
    ).not.toBeNull();
  });

  it("un contributeur accepté non invité ne peut pas ajouter au menu", () => {
    state.userId = GUEST;
    events.currentEvents = [
      {
        id: "event000000010",
        name: "Événement RSVP",
        status: "confirmed",
        createdBy: AUTHOR,
        guestUsers: [],
        teams: [],
        contributors: [{ id: GUEST, status: "accepted" }],
        meals: [],
      },
    ];
    const target = mountSummary({ isAuthor: false });

    expect(target.querySelector('[data-action="open-add-event"]')).toBeNull();
  });

  it("sans événement proposable : aucun point d'entrée d'ajout", () => {
    events.currentEvents = [];
    const target = mountSummary();

    expect(target.querySelector('[data-action="open-add-event"]')).toBeNull();
    expect(addToMenu).not.toHaveBeenCalled();
  });
});
