/**
 * @vitest-environment jsdom
 */

/**
 * RecipePermissionsManager — section « Partage et modifications » (docs/svelte-app-testing.md).
 *
 * Contrat : auteur et collaborateurs affichés, chips des événements liés lus
 * depuis `eventIds` (jamais recopiés), event invisible rendu comme une entrée
 * neutre, retrait d'event réservé à l'auteur et confirmé, mode lecture sans
 * gestion des collaborateurs.
 */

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
      guestUsers?: string[];
      teams?: string[];
    }
  >();
  return {
    records,
    upcoming: [] as Array<{ id: string; name: string; status: string }>,
  };
});

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: (id: string) => events.records.get(id) ?? undefined,
    getUpcomingEventsForUser: () => events.upcoming,
  },
}));

const linkMock = vi.hoisted(() => vi.fn());

// Le manager ne lie plus directement : le modal monté reste la référence de
// la double orchestration (suite dédiée) — le mock garde le graphe contrôlé.
vi.mock("$lib/recipes/recipe-event-sharing", () => ({
  linkRecipeToEvent: linkMock,
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: vi.fn(),
  resolveUserNames: vi.fn(async (ids: string[]) => {
    const names = new Map<string, string>();
    if (ids.includes("collab00000001")) names.set("collab00000001", "Benoît");
    return names;
  }),
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import RecipePermissionsManager from "../RecipePermissionsManager.svelte";

const AUTHOR = "author00000001";
const COLLABORATOR = "collab00000001";
const RECIPE_ID = "recipe00000001";
const EVENT_VISIBLE = "event000000001";
const EVENT_OTHER = "event000000002";
const EVENT_HIDDEN = "event000000003";
const EVENT_LINKABLE = "event000000004";
const TEAM_VISIBLE = "team0000000001";

function mountSection(overrides: Record<string, unknown> = {}) {
  const onUnlinkEvent = vi.fn(async () => {});
  const holder = bindableProps({
    permissionWrite: [AUTHOR, COLLABORATOR],
    createdBy: AUTHOR,
    recipeId: RECIPE_ID,
    canEdit: true,
    readOnly: false,
    eventIds: [EVENT_VISIBLE, EVENT_OTHER, EVENT_HIDDEN],
    isAuthor: true,
    onUnlinkEvent,
    ...overrides,
  });
  const target = mountSvelte(RecipePermissionsManager, holder);
  return { target, holder, onUnlinkEvent };
}

function section(target: HTMLElement): HTMLElement {
  const el = target.querySelector<HTMLElement>(
    '[data-section="recipe-sharing"]',
  );
  if (!el) throw new Error("Section partage introuvable");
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
  if (!button) throw new Error("Point d'entrée du geste d'ajout introuvable");
  button.click();
  flushSync();
}

beforeEach(() => {
  events.records.clear();
  events.records.set(EVENT_VISIBLE, {
    id: EVENT_VISIBLE,
    name: "Fête des voisins",
    guestUsers: ["guest00000001", "guest00000002"],
    teams: [TEAM_VISIBLE],
  });
  events.records.set(EVENT_OTHER, {
    id: EVENT_OTHER,
    name: "Marché de Noël",
    guestUsers: ["guest00000002", "guest00000003"],
    teams: [],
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
      id: EVENT_LINKABLE,
      name: "Pique-nique du printemps",
      status: "confirmed",
    },
    { id: EVENT_VISIBLE, name: "Fête des voisins", status: "confirmed" },
    { id: "event000000005", name: "Vieux marché", status: "archive" },
  ];
  linkMock.mockReset();
});

afterEach(() => cleanupSvelte());

describe("RecipePermissionsManager — qui peut modifier", () => {
  it("affiche auteur, collaborateurs et events liés lus depuis eventIds", async () => {
    const { target } = mountSection();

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
    expect(content).toContain("Marché de Noël");

    // Event invisible pour cet utilisateur : entrée neutre, pas d'erreur.
    const hidden = target.querySelector(`[data-event-id="${EVENT_HIDDEN}"]`);
    expect(text(hidden as HTMLElement)).toContain("Événement non consultable");
  });

  it("retrait d'un event : auteur seul, confirmé, id transmis", async () => {
    const { target, onUnlinkEvent } = mountSection();

    const buttons = target.querySelectorAll('[data-action="unlink-event"]');
    expect(buttons).toHaveLength(3);

    (buttons[0] as HTMLElement).click();
    flushSync();

    expect(text(target)).toContain("Retirer cet événement ?");
    expect(text(target)).toContain("Fête des voisins");

    getByText(target, "button", "Retirer").click();
    flushSync();

    await waitForCondition(
      () => onUnlinkEvent.mock.calls.length === 1,
      "le retrait est émis",
      200,
      flushSync,
    );
    expect(onUnlinkEvent).toHaveBeenCalledWith(EVENT_VISIBLE);
  });

  it("non-auteur : aucun retrait d'event", () => {
    const { target } = mountSection({ isAuthor: false });

    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(0);
  });

  it("non-auteur : aucun contrôle de gestion du partage en lecture", () => {
    const { target } = mountSection({ isAuthor: false });

    expect(
      target.querySelector('[data-action="open-add-event"]'),
    ).not.toBeNull();
    expect(text(target)).not.toContain("Ajouter des contributeur·ices");
    expect(
      target.querySelectorAll('[data-action="remove-contributor"]'),
    ).toHaveLength(0);
  });

  it("le point d'entrée du bloc ouvre le modal d'ajout, carte de partage comprise", () => {
    const { target } = mountSection();

    openAddEvent(target);

    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    expect(text(target)).toContain("Ajouter à un événement");
    expect(target.querySelector('[data-role="choice-card"]')).not.toBeNull();
  });

  it("non-auteur : point d'entrée conservé (menu seul), carte de partage absente", () => {
    const { target } = mountSection({ isAuthor: false });

    openAddEvent(target);

    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();
  });

  it("mode lecture : pas de gestion des collaborateurs, retrait d'event et ajout au menu conservés", () => {
    const { target } = mountSection({ readOnly: true });

    expect(text(target)).not.toContain("Ajouter des contributeur·ices");
    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(3);
    expect(
      target.querySelector('[data-action="open-add-event"]'),
    ).not.toBeNull();
  });

  it("dit au lecteur s'il peut éditer ou s'il doit créer une version", () => {
    const can = mountSection({ currentUserCanEdit: true });
    expect(text(can.target)).toContain("Vous pouvez modifier cette recette");

    const cannot = mountSection({ currentUserCanEdit: false });
    expect(text(cannot.target)).toContain(
      "Vous ne pouvez pas modifier cette recette",
    );
  });

  it("chip : compte les grants des events, jamais les contributeurs listés", () => {
    const { target } = mountSection({ eventIds: [EVENT_VISIBLE] });

    const chip = shareChip(target);
    if (!chip) throw new Error("Chip de partage introuvable");
    // guest00000001 + guest00000002 + teamMember00001 (Émile dédupliqué) ;
    // BENOÎT (collaborateur) n'est pas un grant d'événement.
    expect(text(chip)).toBe("3 via événements");
    expect(chip.getAttribute("data-hidden")).toBe("false");
    expect(chip.getAttribute("title")).toContain("Fête des voisins");
  });

  it("chip : « N+ » dès qu'un event lié est invisible", () => {
    const { target } = mountSection();

    const chip = shareChip(target);
    if (!chip) throw new Error("Chip de partage introuvable");
    expect(text(chip)).toBe("4+ via événements");
    expect(chip.getAttribute("data-hidden")).toBe("true");
    // Le tooltip ne liste que les événements comptés.
    expect(chip.getAttribute("title")).toContain("Fête des voisins");
    expect(chip.getAttribute("title")).toContain("Marché de Noël");
    expect(chip.getAttribute("title")).not.toContain("non consultable");
  });

  it("chip : une équipe liée non résolue rend le compte incertain (« N+ »)", () => {
    events.records.set(EVENT_OTHER, {
      id: EVENT_OTHER,
      name: "Marché de Noël",
      guestUsers: ["guest00000003"],
      teams: ["teamInconnue"],
    });
    const { target } = mountSection({ eventIds: [EVENT_OTHER] });

    const chip = shareChip(target);
    if (!chip) throw new Error("Chip de partage introuvable");
    // Le grant de l'équipe est illisible : le compte affiché n'est qu'un plancher.
    expect(text(chip)).toBe("1+ via événements");
    expect(chip.getAttribute("data-hidden")).toBe("true");
  });

  it("chip : absent sans événement lié", () => {
    const { target } = mountSection({ eventIds: [] });

    expect(shareChip(target)).toBeNull();
  });
});
