/**
 * @vitest-environment jsdom
 */

/**
 * RecipeSharingSummary — gouvernance en lecture seule de la fiche (ADR 0018,
 * docs/svelte-app-testing.md).
 *
 * Contrat : la fiche n'écrit jamais de droit. Elle lit auteur, collaborateurs
 * et `eventIds`, affiche le chip « N via événements » et l'état « pouvez /
 * ne pouvez pas modifier ». Seules actions : ajout au menu (mode `menu` →
 * `eventsStore.addRecipeToEvent` uniquement), CTA auteur vers l'éditeur,
 * orientation d'un non-auteur vers la version alternative.
 */

vi.mock("$lib/router", () => ({
  searchParams: new URLSearchParams(),
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "author00000001",
    userName: "Aline",
    isAuthenticated: true,
    isMobile: false,
    userTeams: [],
  },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    teams: [],
    getTeamById: (id: string) => teams.records.get(id),
  },
}));

const teams = vi.hoisted(() => {
  const records = new Map<
    string,
    { members: Array<{ id: string; userId: string; name: string }> }
  >();
  return { records };
});

const events = vi.hoisted(() => {
  const records = new Map<
    string,
    {
      id: string;
      name: string;
      guestUsers?: string[] | null;
      teams?: string[];
      meals?: unknown[];
    }
  >();
  return {
    records,
    upcoming: [] as Array<{ id: string; status: string; meals?: unknown[] }>,
  };
});

const addToMenu = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: (id: string) => events.records.get(id),
    getUpcomingEventsForUser: () => events.upcoming,
    addRecipeToEvent: addToMenu,
  });
});

const linkMock = vi.hoisted(() => vi.fn());

// Prédicat de menu réel (source unique), orchestration espionnée : le contrat
// testé est l'absence d'écriture de droits.
vi.mock("$lib/recipes/recipe-event-sharing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/recipes/recipe-event-sharing")>();
  return {
    ...actual,
    linkRecipeToEvent: linkMock,
  };
});

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: vi.fn(),
  resolveUserNames: vi.fn(async (ids: string[]) => {
    const names = new Map<string, string>();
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
    canEdit: true,
    isAuthor: true,
    editHref: `/recipe/${RECIPE_ID}/edit?focus=sharing`,
    duplicateHref: `/recipe/${RECIPE_ID}/duplicate`,
    ...overrides,
  });
}

function section(target: HTMLElement): HTMLElement {
  const el = target.querySelector<HTMLElement>(
    '[data-section="recipe-sharing"]',
  );
  if (!el) throw new Error("Section gouvernance introuvable");
  return el;
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

function shareChip(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="event-share-chip"]');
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
  linkMock.mockReset();
  events.records.clear();
  events.records.set(EVENT_IN_MENU, {
    id: EVENT_IN_MENU,
    name: "Fête des voisins",
    guestUsers: ["guest00000001", "guest00000002"],
    teams: [TEAM_VISIBLE],
    meals: [mealReferencing(RECIPE_ID)],
  });
  events.records.set(EVENT_ADDABLE, {
    id: EVENT_ADDABLE,
    name: "Marché de Noël",
    guestUsers: ["guest00000002", "guest00000003"],
    teams: [],
    meals: [],
  });
  events.records.set(EVENT_LINKED_NOT_IN_MENU, {
    id: EVENT_LINKED_NOT_IN_MENU,
    name: "Pique-nique du printemps",
    guestUsers: ["guest00000004"],
    teams: [],
    meals: [],
  });
  teams.records.clear();
  teams.records.set(TEAM_VISIBLE, {
    members: [
      { id: "teamMember00001", userId: "teamMember00001", name: "Dora" },
      { id: "guest00000001", userId: "guest00000001", name: "Émile" },
    ],
  });
  events.upcoming = [
    {
      id: EVENT_IN_MENU,
      name: "Fête des voisins",
      status: "confirmed",
      meals: [mealReferencing(RECIPE_ID)],
    },
    {
      id: EVENT_ADDABLE,
      name: "Marché de Noël",
      status: "confirmed",
      meals: [],
    },
    {
      id: EVENT_LINKED_NOT_IN_MENU,
      name: "Pique-nique du printemps",
      status: "proposition",
      meals: [],
    },
    {
      id: "event000000009",
      name: "Vieux marché",
      status: "archive",
      meals: [],
    },
  ];
});

afterEach(() => cleanupSvelte());

describe("RecipeSharingSummary — lecture seule", () => {
  it("affiche auteur, collaborateurs, événements liés et le chip d'audience", async () => {
    const target = mountSummary();

    await waitForCondition(
      () => text(section(target)).includes("Benoît"),
      "le nom du collaborateur est résolu",
      200,
      flushSync,
    );

    const content = text(section(target));
    expect(content).toContain("Aline");
    expect(content).toContain("Benoît");
    expect(content).toContain("Fête des voisins");
    expect(content).toContain("Vous pouvez modifier cette recette");

    const hidden = target.querySelector(`[data-event-id="${EVENT_HIDDEN}"]`);
    expect(text(hidden as HTMLElement)).toContain("Événement non consultable");

    const chip = shareChip(target);
    if (!chip) throw new Error("Chip de partage introuvable");
    // guest00000001 + guest00000002 + teamMember00001 (Émile dédupliqué) ;
    // Benoît (collaborateur) n'est pas un grant d'événement ; l'event
    // invisible rend le compte incertain.
    expect(text(chip)).toBe("3+ via événements");
    expect(chip.getAttribute("data-hidden")).toBe("true");
  });

  it("n'offre ni invitation, ni retrait de collaborateur, ni retrait d'événement", () => {
    const target = mountSummary();

    expect(
      target.querySelectorAll('[data-action="remove-contributor"]'),
    ).toHaveLength(0);
    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(0);
    expect(text(target)).not.toContain("Ajouter des contributeur·ices");
    expect(linkMock).not.toHaveBeenCalled();
    expect(addToMenu).not.toHaveBeenCalled();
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

  it("non-auteur : note et CTA de version alternative, pas de CTA de droits", () => {
    const target = mountSummary({ isAuthor: false });

    const note = target.querySelector<HTMLElement>(
      '[data-role="non-author-note"]',
    );
    if (!note) throw new Error("Note non-auteur introuvable");
    expect(text(note)).toContain("créez votre propre version");

    const alternative = target.querySelector<HTMLElement>(
      '[data-action="create-alternative"]',
    );
    if (!alternative) throw new Error("CTA de version alternative introuvable");
    expect(alternative.getAttribute("href")).toBe(
      `/recipe/${RECIPE_ID}/duplicate`,
    );
    expect(target.querySelector('[data-action="edit-sharing"]')).toBeNull();
  });

  it("dit au lecteur s'il peut modifier la recette", () => {
    const can = mountSummary();
    expect(text(can)).toContain("Vous pouvez modifier cette recette");

    cleanupSvelte();
    const cannot = mountSummary({ canEdit: false });
    expect(text(cannot)).toContain("Vous ne pouvez pas modifier cette recette");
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
    // EVENT_LINKED_NOT_IN_MENU : lié mais absent du menu → proposable (répare
    // l'usage sans toucher au consentement) ; l'événement archivé est exclu.
    expect(names).toHaveLength(2);
    expect(names[0]).toContain("Marché de Noël");
    expect(names[1]).toContain("Pique-nique du printemps");
  });

  it("modal en mode menu : écrit le menu seul, jamais de lien", async () => {
    const target = mountSummary();
    openAddEvent(target);

    expect(text(target)).toContain("Ajouter au menu d'un événement");
    expect(text(target)).toContain("Cela ne donne aucun droit d'édition");
    // Aucune carte de partage, même pour l'auteur.
    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();
    expect(
      target.querySelector('[data-role="menu-note"][data-author="true"]'),
    ).not.toBeNull();

    confirmButton(target).click();
    await waitForCondition(
      () => addToMenu.mock.calls.length === 1,
      "l'ajout au menu est émis",
      200,
      flushSync,
    );

    expect(addToMenu).toHaveBeenCalledWith(EVENT_ADDABLE, RECIPE_ID, "plat");
    expect(linkMock).not.toHaveBeenCalled();
  });

  it("modal en mode menu, non-auteur : note et bouton de version alternative", () => {
    const target = mountSummary({ isAuthor: false });
    openAddEvent(target);

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note du mode menu introuvable");
    expect(note.getAttribute("data-author")).toBe("false");
    expect(text(note)).toContain("créez votre propre version de la recette");
    expect(
      note
        .querySelector('[data-action="create-alternative"]')
        ?.getAttribute("href"),
    ).toBe(`/recipe/${RECIPE_ID}/duplicate`);
    expect(note.querySelector('[data-action="edit-sharing"]')).toBeNull();
  });

  it("auteur : la note du modal renvoie vers l'éditeur", () => {
    const target = mountSummary();
    openAddEvent(target);

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note du mode menu introuvable");
    expect(text(note)).toContain("modifiez ses droits d'édition");
    expect(
      note.querySelector('[data-action="edit-sharing"]')?.getAttribute("href"),
    ).toBe(`/recipe/${RECIPE_ID}/edit?focus=sharing`);
    expect(note.querySelector('[data-action="create-alternative"]')).toBeNull();
  });

  it("sans événement proposable : aucun point d'entrée d'ajout", () => {
    events.upcoming = [];
    const target = mountSummary();

    expect(target.querySelector('[data-action="open-add-event"]')).toBeNull();
    expect(linkMock).not.toHaveBeenCalled();
  });
});
