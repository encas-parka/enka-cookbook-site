/**
 * @vitest-environment jsdom
 */

/**
 * RecipePermissionsManager — section « Qui peut modifier » (docs/svelte-app-testing.md).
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
  teamsStore: { teams: [] },
}));

const events = vi.hoisted(() => {
  const records = new Map<string, { id: string; name: string }>();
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
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  setSelectValue,
} from "$lib/test/mount-svelte";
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

beforeEach(() => {
  events.records.clear();
  events.records.set(EVENT_VISIBLE, {
    id: EVENT_VISIBLE,
    name: "Fête des voisins",
  });
  events.records.set(EVENT_OTHER, { id: EVENT_OTHER, name: "Marché de Noël" });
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

    expect(target.querySelector('[data-role="link-event"]')).toBeNull();
    expect(text(target)).not.toContain("Ajouter des contributeur·ices");
    expect(
      target.querySelectorAll('button[title="Retirer les droits"]'),
    ).toHaveLength(0);
  });

  it("auteur : lie la recette à un event en cours ou à venir", async () => {
    linkMock.mockResolvedValue({
      recipe: {
        id: RECIPE_ID,
        eventIds: [EVENT_VISIBLE, EVENT_OTHER, EVENT_HIDDEN, EVENT_LINKABLE],
      },
      menuAdded: true,
    });
    const { target, holder } = mountSection();

    const select = target.querySelector<HTMLSelectElement>(
      '[data-role="link-event"] select',
    );
    if (!select) throw new Error("Sélecteur d'événement introuvable");
    setSelectValue(select, EVENT_LINKABLE);

    const button = target.querySelector<HTMLElement>(
      '[data-action="link-event"]',
    );
    if (!button) throw new Error("Action de lien introuvable");
    button.click();
    flushSync();

    await waitForCondition(
      () => linkMock.mock.calls.length === 1,
      "le lien est déclenché",
      200,
      flushSync,
    );
    expect(linkMock).toHaveBeenCalledWith({
      recipeId: RECIPE_ID,
      eventId: EVENT_LINKABLE,
    });

    await waitForCondition(
      () =>
        (holder.eventIds as string[] | null)?.includes(EVENT_LINKABLE) === true,
      "les chips eventIds sont mises à jour",
      200,
      flushSync,
    );
  });

  it("mode lecture : pas de gestion des collaborateurs, retrait d'event conservé", () => {
    const { target } = mountSection({ readOnly: true });

    expect(text(target)).not.toContain("Ajouter des contributeur·ices");
    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(3);
  });

  it("dit au lecteur s'il peut éditer ou s'il doit créer une version", () => {
    const can = mountSection({ currentUserCanEdit: true });
    expect(text(can.target)).toContain("Vous pouvez modifier cette recette");

    const cannot = mountSection({ currentUserCanEdit: false });
    expect(text(cannot.target)).toContain(
      "Vous ne pouvez pas modifier cette recette",
    );
  });
});
