/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeEditPage — suggestions de matériel détecté au save.
 *
 * Contrat : quand la préparation mentionne un matériel absent de
 * `recipe.materiel`, le save ouvre la modale et n'écrit rien avant la
 * décision ; « Valider » sans case sauvegarde sans ajout ; cocher une case
 * ajoute l'item puis sauvegarde ; « Retour au formulaire » abandonne sans
 * écrire ; un double-clic pendant l'attente ne lance qu'une continuation ; un
 * démontage pendant l'attente n'écrit rien.
 *
 * Seam : page réelle, mêmes doublures que les autres tests de page
 * (`stores`, verrou, sections du formulaire remplacées par des sondes). La
 * modale de suggestions est le vrai composant.
 */

const RECIPE_ID = "t16recipe00000001";
const USER_ID = "t16user0000000001";

vi.mock("$lib/router", () => ({
  route: { params: { uuid: "t16recipe00000001" } },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: vi.fn() },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t16user0000000001",
    userName: "Aline",
    userTeams: [],
    isAuthenticated: true,
    isMobile: false,
  },
}));

const recipeData = {
  id: RECIPE_ID,
  title: "Tarte aux pommes",
  plate: 4,
  ingredients: ["3 pommes"],
  preparation: "Enfourner les pommes 20 minutes.",
  materiel: [],
  preparation24h: "",
  astuces: [],
  categories: [],
  saison: [],
  typeR: "dessert",
  cuisson: false,
  serveHot: true,
  regime: [],
  description: "",
  quantite_desc: "",
  region: "",
  prepAlt: [],
  check: true,
  draft: false,
  auteur: "Aline",
  publishedAt: null,
  createdBy: USER_ID,
  // Recette mono-éditeur : smart lock, aucun appel réseau de verrou.
  permissionWrite: [USER_ID],
  teams: null,
  status: "public",
  rootRecipeId: null,
  versionLabel: null,
  eventIds: [],
  forkReason: null,
  manuallyAddedVariants: [],
  variantsToRemove: [],
  created: "2026-11-01 10:00:00.000Z",
  updated: "2026-11-01 10:00:00.000Z",
};

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    recipesIndex: [],
    getRecipeByUuid: vi.fn(async () => recipeData),
    getRawRecipeByUuid: vi.fn(async () => recipeData),
    updateRecipe: vi.fn(async () => recipeData),
    deleteRecipe: vi.fn(async () => undefined),
  },
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: { categories: [], regimes: [] },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: vi.fn(() => null),
    getEventByIdFromDb: vi.fn(async () => null),
    events: [],
    canUserEditEvent: () => true,
    assertEventUnlocked: vi.fn(async () => {}),
    addRecipeToEvent: vi.fn(async () => ({})),
  },
}));

vi.mock("$lib/stores/RecipeRevisionsStore.svelte", () => ({
  recipeRevisionsStore: { invalidate: vi.fn() },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/recipes/recipe-event-sharing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/recipes/recipe-event-sharing")>();
  return {
    ...actual,
    canEditRecipe: () => true,
    findEventsReferencingRecipe: () => [],
    resolveRecipeDeleteError: () => undefined,
  };
});

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
  isOnline: () => true,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/services/pb-locks", async () => {
  const { mockLocksModule } = await import("./harness/locks-control");
  return mockLocksModule();
});

vi.mock("$lib/components/recipeEdit/RecipeHeaderForm.svelte", async () => ({
  default: (await import("./stubs/RecipeFormProbe.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipePrepaForm.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipeSharingForm.svelte", async () => ({
  default: (await import("./stubs/SharingFormProbe.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeVariants.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipeDeleteModal.svelte", async () => ({
  default: (await import("./stubs/DeleteModalProbe.svelte")).default,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, getByText, mountSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { locksControl } from "./harness/locks-control";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import RecipeEditPage from "../RecipeEditPage.svelte";

function makeHintsRecipe(overrides: Record<string, unknown> = {}) {
  return { ...recipeData, ...overrides };
}

function queryButton(
  target: HTMLElement,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(target.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === text,
    ) ?? null
  );
}

function queryProbeButton(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    '[data-testid="recipe-dirty"]',
  );
}

let navActions: HTMLElement;

async function mountReady(): Promise<HTMLElement> {
  const target = mountSvelte(RecipeEditPage);
  await waitForCondition(
    () => {
      const button = queryProbeButton(target);
      return button !== null && !button.disabled;
    },
    "formulaire recette éditable",
    300,
    flushSync,
  );
  navActions = mountNavActionsProbe();
  return target;
}

async function clickSave(): Promise<void> {
  let saveButton: HTMLButtonElement | null = null;
  await waitForCondition(
    () => {
      saveButton = queryButton(navActions, "Sauvegarder");
      return saveButton !== null && !saveButton.disabled;
    },
    "bouton Sauvegarder actif",
    300,
    flushSync,
  );
  saveButton!.click();
  flushSync();
}

/** Rend le formulaire dirty puis clique le bouton de sauvegarde. */
async function saveThroughUi(target: HTMLElement): Promise<void> {
  const probe = queryProbeButton(target);
  expect(probe).not.toBeNull();
  probe!.click();
  flushSync();
  await clickSave();
}

async function waitForHintsDialog(target: HTMLElement): Promise<HTMLElement> {
  await waitForCondition(
    () => target.querySelector('[role="dialog"]') !== null,
    "la modale de matériel s'ouvre",
    300,
    flushSync,
  );
  return target.querySelector<HTMLElement>('[role="dialog"]') as HTMLElement;
}

describe("RecipeEditPage — suggestions de matériel au save", () => {
  beforeEach(() => {
    locksControl.reset();
    vi.mocked(recipesStore.getRecipeByUuid)
      .mockReset()
      .mockResolvedValue(recipeData);
    vi.mocked(recipesStore.updateRecipe)
      .mockReset()
      .mockResolvedValue(recipeData);
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("matériel manquant : modale ouverte, aucune écriture avant décision", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    const dialog = await waitForHintsDialog(target);

    expect(dialog.textContent).toContain("Four");
    expect(recipesStore.updateRecipe).not.toHaveBeenCalled();
  });

  it("Valider sans case sauvegarde sans ajout", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    const dialog = await waitForHintsDialog(target);

    getByText(dialog, "button", "Valider").click();
    flushSync();

    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "écriture après validation",
      300,
      flushSync,
    );
    const payload = vi.mocked(recipesStore.updateRecipe).mock.calls[0]![1] as {
      materiel: unknown;
    };
    expect(payload.materiel).toEqual([]);
  });

  it("cocher Four puis Valider ajoute le matériel et sauvegarde", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    const dialog = await waitForHintsDialog(target);

    const checkbox = dialog.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(checkbox).not.toBeNull();
    checkbox!.click();
    flushSync();
    getByText(dialog, "button", "Valider").click();
    flushSync();

    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "écriture après validation",
      300,
      flushSync,
    );
    const payload = vi.mocked(recipesStore.updateRecipe).mock.calls[0]![1] as {
      materiel: unknown;
    };
    expect(payload.materiel).toEqual([{ ref: "four", name: "Four" }]);
  });

  it("Retour au formulaire abandonne l'enregistrement sans écrire", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    const dialog = await waitForHintsDialog(target);

    getByText(dialog, "button", "Retour au formulaire").click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[role="dialog"]') === null,
      "la modale se ferme",
      300,
      flushSync,
    );
    await waitForTick(3);
    expect(recipesStore.updateRecipe).not.toHaveBeenCalled();
  });

  it("double-clic sur Sauvegarder pendant la modale : une seule continuation", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    const dialog = await waitForHintsDialog(target);

    // Second clic pendant l'attente : la garde d'invocation le rend no-op.
    await clickSave();
    getByText(dialog, "button", "Valider").click();
    flushSync();

    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "une seule écriture",
      300,
      flushSync,
    );
    await waitForTick(3);
    expect(recipesStore.updateRecipe).toHaveBeenCalledTimes(1);
  });

  it("démontage pendant l'attente de la modale : aucune écriture", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    await waitForHintsDialog(target);

    cleanupSvelte();
    await waitForTick(5);

    expect(recipesStore.updateRecipe).not.toHaveBeenCalled();
  });

  it("matériel déjà couvert : aucune modale, sauvegarde directe", async () => {
    vi.mocked(recipesStore.getRecipeByUuid).mockResolvedValue(
      makeHintsRecipe({ materiel: [{ ref: "four", name: "Four" }] }),
    );
    const target = await mountReady();
    await saveThroughUi(target);

    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "écriture directe",
      300,
      flushSync,
    );
    expect(target.querySelector('[role="dialog"]')).toBeNull();
  });
});
