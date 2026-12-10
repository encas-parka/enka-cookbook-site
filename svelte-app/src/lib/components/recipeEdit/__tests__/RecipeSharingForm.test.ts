/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeSharingForm — gouvernance en brouillon de l'éditeur et de la création
 * (ADR 0018, lot 02 ; docs/svelte-app-testing.md).
 *
 * Contrat : collaborateurs et événements liés sont des champs locaux. Aucun
 * toast de succès, aucune écriture serveur : le save de la page persiste.
 * Le modal `share` remonte l'event choisi par callback ; `showEvents={false}`
 * réduit la création aux collaborateurs.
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
    get teams() {
      return Array.from(teams.records.entries()).map(([id, team]) => ({
        id,
        ...team,
      }));
    },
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
      meals?: unknown[];
    }
  >();
  return {
    records,
    upcoming: [] as Array<{ id: string; name: string; status: string }>,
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

// Prédicat de menu réel ; seule l'orchestration d'écriture est espionnée.
vi.mock("$lib/recipes/recipe-event-sharing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/recipes/recipe-event-sharing")>();
  return {
    ...actual,
    linkRecipeToEvent: linkMock,
  };
});

const lookupMock = vi.hoisted(() => vi.fn());

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: lookupMock,
  resolveUserNames: vi.fn(async (ids: string[]) => {
    const names = new Map<string, string>();
    if (ids.includes("collab00000001")) names.set("collab00000001", "Benoît");
    if (ids.includes("collab00000002")) names.set("collab00000002", "Chloé");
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
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { toastStub } from "$lib/test/toast-stub";
import RecipeSharingForm from "../RecipeSharingForm.svelte";

const AUTHOR = "author00000001";
const COLLABORATOR = "collab00000001";
const NEW_COLLABORATOR = "collab00000002";
const TEAM_MEMBER = "teamMember00001";
const TEAM_MEMBER_ROW = "memberRow000001";
const RECIPE_ID = "recipe00000001";
const EVENT_LINKED = "event000000001";
const EVENT_SHAREABLE = "event000000002";
const TEAM_VISIBLE = "team0000000001";

function mountForm(overrides: Record<string, unknown> = {}) {
  const holder = bindableProps({
    permissionWrite: [AUTHOR, COLLABORATOR],
    createdBy: AUTHOR,
    eventIds: [EVENT_LINKED],
    canEdit: true,
    isAuthor: true,
    showEvents: true,
    recipeId: RECIPE_ID,
    recipeTitle: "Tarte aux pommes",
    recipeTypeR: "dessert",
    ...overrides,
  });
  const target = mountSvelte(RecipeSharingForm, holder as never);
  return { target, holder };
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

function openInvite(target: HTMLElement): void {
  const button = target.querySelector<HTMLElement>(
    '[data-action="open-invite"]',
  );
  if (!button) throw new Error("Ouverture de l'invitation introuvable");
  button.click();
  flushSync();
}

function openShare(target: HTMLElement): void {
  const button = target.querySelector<HTMLElement>(
    '[data-action="open-share-event"]',
  );
  if (!button) throw new Error("Ouverture du partage introuvable");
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

function selectFirstEvent(target: HTMLElement): void {
  const input = target.querySelector<HTMLInputElement>(
    '[role="dialog"] input[name="event-select"]',
  );
  if (!input) throw new Error("Aucun événement proposé");
  input.click();
  flushSync();
}

beforeEach(() => {
  toastStub.reset();
  addToMenu.mockClear();
  linkMock.mockReset();
  lookupMock.mockReset();

  events.records.clear();
  events.records.set(EVENT_LINKED, {
    id: EVENT_LINKED,
    name: "Fête des voisins",
    guestUsers: ["guest00000001", "guest00000002"],
    teams: [TEAM_VISIBLE],
    meals: [],
  });
  events.records.set(EVENT_SHAREABLE, {
    id: EVENT_SHAREABLE,
    name: "Marché de Noël",
    guestUsers: [],
    teams: [],
    meals: [],
  });
  events.upcoming = [
    {
      id: EVENT_SHAREABLE,
      name: "Marché de Noël",
      status: "confirmed",
    },
    { id: EVENT_LINKED, name: "Fête des voisins", status: "confirmed" },
    { id: "event000000009", name: "Vieux marché", status: "archive" },
  ];

  teams.records.clear();
  teams.records.set(TEAM_VISIBLE, {
    members: [
      // Ligne d'adhésion distincte de l'utilisateur : le droit écrit `userId`.
      { id: TEAM_MEMBER_ROW, userId: TEAM_MEMBER, name: "Dora" },
      { id: "guest00000001", userId: "guest00000001", name: "Émile" },
    ],
  });
});

afterEach(() => cleanupSvelte());

describe("RecipeSharingForm — collaborateurs en brouillon", () => {
  it("ajoute un collaborateur par email localement, sans toast", async () => {
    lookupMock.mockResolvedValue({ id: NEW_COLLABORATOR, name: "Chloé" });
    const { target, holder } = mountForm();

    openInvite(target);
    const input = target.querySelector<HTMLInputElement>('input[type="email"]');
    if (!input) throw new Error("Champ email introuvable");
    setInputValue(input, "chloe@example.com");
    getByText(target, "button", "Ajouter").click();

    await waitForCondition(
      () => (holder.permissionWrite ?? []).includes(NEW_COLLABORATOR),
      "le collaborateur est ajouté au brouillon",
      300,
      flushSync,
    );

    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.track).not.toHaveBeenCalled();
    expect(linkMock).not.toHaveBeenCalled();
    expect(addToMenu).not.toHaveBeenCalled();
  });

  it("ajoute un membre d'équipe localement, sans toast", () => {
    const { target, holder } = mountForm();

    openInvite(target);
    const label = Array.from(target.querySelectorAll("label")).find((el) =>
      el.textContent?.includes("Dora"),
    );
    const checkbox = label?.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    if (!checkbox) throw new Error("Membre d'équipe introuvable");
    checkbox.click();
    flushSync();

    expect(holder.permissionWrite).toContain(TEAM_MEMBER);
    expect(holder.permissionWrite).not.toContain(TEAM_MEMBER_ROW);
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("retire un collaborateur localement, sans toast", () => {
    const { target, holder } = mountForm();

    const button = target.querySelector<HTMLElement>(
      '[data-action="remove-contributor"]',
    );
    if (!button) throw new Error("Retrait de collaborateur introuvable");
    button.click();
    flushSync();

    expect(holder.permissionWrite).toEqual([AUTHOR]);
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(linkMock).not.toHaveBeenCalled();
  });

  it("affiche le chip d'audience et l'indice statique d'enregistrement", () => {
    const { target } = mountForm();

    const chip = target.querySelector<HTMLElement>(
      '[data-role="event-share-chip"]',
    );
    if (!chip) throw new Error("Chip de partage introuvable");
    // guest00000001 + guest00000002 + teamMember00001 (Émile dédupliqué).
    expect(text(chip)).toBe("3 via événements");
    expect(text(target)).toContain(
      "Les changements sont enregistrés avec la recette",
    );
  });

  it("expose l'ancre de gouvernance #recipe-sharing", () => {
    const { target } = mountForm();

    const section = target.querySelector<HTMLElement>(
      '[data-section="recipe-sharing"]',
    );
    expect(section?.id).toBe("recipe-sharing");
  });

  it("non-auteur : listes en lecture, aucun contrôle de gouvernance", () => {
    const { target } = mountForm({ isAuthor: false });

    expect(target.querySelector('[data-action="open-invite"]')).toBeNull();
    expect(
      target.querySelectorAll('[data-action="remove-contributor"]'),
    ).toHaveLength(0);
    expect(
      target.querySelectorAll('[data-action="unlink-event"]'),
    ).toHaveLength(0);
    expect(target.querySelector('[data-action="open-share-event"]')).toBeNull();
  });
});

describe("RecipeSharingForm — événements en brouillon", () => {
  it("retire un lien après confirmation, sans écriture serveur", () => {
    const { target, holder } = mountForm();

    const button = target.querySelector<HTMLElement>(
      '[data-action="unlink-event"]',
    );
    if (!button) throw new Error("Retrait d'événement introuvable");
    button.click();
    flushSync();

    expect(text(target)).toContain("Retirer ce lien ?");
    expect(text(target)).toContain("Fête des voisins");

    getByText(target, "button", "Retirer").click();
    flushSync();

    expect(holder.eventIds).toEqual([]);
    expect(addToMenu).not.toHaveBeenCalled();
    expect(linkMock).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("modal share : l'event entre dans eventIds localement, sans serveur", async () => {
    const { target, holder } = mountForm();

    openShare(target);
    selectFirstEvent(target);
    confirmButton(target).click();

    await waitForCondition(
      () => (holder.eventIds ?? []).includes(EVENT_SHAREABLE),
      "l'événement entre dans le brouillon",
      300,
      flushSync,
    );

    expect(addToMenu).not.toHaveBeenCalled();
    expect(linkMock).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.track).not.toHaveBeenCalled();
  });

  it("showEvents=false (création) : collaborateurs seulement", () => {
    const { target } = mountForm({ showEvents: false });

    expect(target.querySelector('[data-role="sharing-events"]')).toBeNull();
    expect(target.querySelector('[data-role="event-share-chip"]')).toBeNull();
    expect(target.querySelector('[data-action="open-share-event"]')).toBeNull();
    expect(target.querySelector('[data-action="open-invite"]')).not.toBeNull();
  });
});
