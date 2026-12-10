/**
 * @vitest-environment happy-dom
 */

/**
 * EventCreatePage — la case « Envoyer un email de notification aux membres
 * des équipes » pilote la notification de création (docs/svelte-app-testing.md).
 *
 * Contrat : cochée par défaut, elle transmet à `createEventWithTeams` les
 * membres des équipes sélectionnées, dédupliqués et hors organisateur ;
 * décochée, elle transmet une liste vide. L'envoi lui-même (un lot, une seule
 * fois par clé) est épinglé au seam du store
 * (`stores/__tests__/events-store-create.test.ts`).
 *
 * Seam : vraie page ; router, stores d'événements/équipes/recettes et toast
 * doublés — la page ne porte que le contrat de saisie.
 */

const h = vi.hoisted(() => {
  const ORGANIZER = "t14user000000001";
  const MEMBER_1 = "t14user000000002";
  const MEMBER_2 = "t14user000000003";
  const members = [
    { id: ORGANIZER, userId: ORGANIZER, name: "Organisateur", userEmail: "" },
    { id: MEMBER_1, userId: MEMBER_1, name: "Membre 1", userEmail: "" },
    { id: MEMBER_2, userId: MEMBER_2, name: "Membre 2", userEmail: "" },
  ];
  return {
    TEAM_ID: "t14team000000001",
    ORGANIZER,
    MEMBER_1,
    MEMBER_2,
    members,
  };
});

vi.mock("$lib/router", () => ({
  route: { params: { teamId: h.TEAM_ID } },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    createEventWithTeams: vi.fn(async () => ({ id: "t14event000000001" })),
  });
});

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [
      {
        id: h.TEAM_ID,
        name: "Équipe test",
        description: "",
        city: "",
        created: "",
        updated: "",
        members: h.members,
      },
    ],
    getTeamById: (id: string) =>
      id === h.TEAM_ID
        ? { id: h.TEAM_ID, name: "Équipe test", members: h.members }
        : undefined,
    getTeamMemberNames: () => h.members.map((member) => member.name),
  },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: h.ORGANIZER,
    userName: "organisateur",
    isAuthenticated: true,
    isMobile: true,
    isDesktop: true,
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
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import { toastStub } from "$lib/test/toast-stub";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import EventCreatePage from "../EventCreatePage.svelte";

function clickButton(target: HTMLElement, label: string): void {
  getByText(target, "button", label).click();
  flushSync();
}

function emailCheckbox(target: HTMLElement): HTMLInputElement {
  const label = Array.from(target.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(
      "Envoyer un email de notification aux membres des équipes",
    ),
  );
  const input = label?.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  if (!input) throw new Error("Case email introuvable");
  return input;
}

/** Remplit le formulaire minimal puis soumet ; retourne les arguments reçus
 * par le store. */
async function submit(target: HTMLElement) {
  const nameInput = target.querySelector<HTMLInputElement>(
    'input[placeholder="Nom de l\'événement"]',
  );
  if (!nameInput) throw new Error("Champ nom introuvable");
  setInputValue(nameInput, "Fête du village");

  clickButton(target, "Ajouter un repas");

  const proposition = target.querySelector<HTMLInputElement>(
    'input[type="radio"][value="proposition"]',
  );
  if (!proposition) throw new Error("Statut introuvable");
  proposition.click();
  flushSync();

  // Le bouton de soumission vit dans le snippet navActions : la sonde le rend.
  clickButton(mountNavActionsProbe(), "Créer");

  await waitForCondition(
    () => vi.mocked(eventsStore.createEventWithTeams).mock.calls.length > 0,
    "soumission partie",
    200,
    flushSync,
  );
  return vi.mocked(eventsStore.createEventWithTeams).mock.calls[0]!;
}

describe("EventCreatePage — notification des membres d'équipe", () => {
  beforeEach(() => {
    toastStub.reset();
    vi.mocked(eventsStore.createEventWithTeams).mockClear();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("cochée par défaut : notifie les membres des équipes, hors organisateur", async () => {
    const target = mountSvelte(EventCreatePage);

    expect(emailCheckbox(target).checked).toBe(true);

    const call = await submit(target);

    expect(call[0]).toEqual(expect.objectContaining({ teams: [h.TEAM_ID] }));
    expect(call[1]).toEqual([h.TEAM_ID]);
    expect(call[3]).toEqual({ notifyUserIds: [h.MEMBER_1, h.MEMBER_2] });
  });

  it("décochée : ne demande aucune notification", async () => {
    const target = mountSvelte(EventCreatePage);

    emailCheckbox(target).click();
    flushSync();
    expect(emailCheckbox(target).checked).toBe(false);

    const call = await submit(target);

    expect(call[3]).toEqual({ notifyUserIds: [] });
  });
});
