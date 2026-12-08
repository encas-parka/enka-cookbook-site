/**
 * @vitest-environment jsdom
 */

/**
 * RecipeEditPage — estimations nutrition et coût générées à la demande.
 *
 * Seam : la page réelle ; le formulaire d'ingrédients et la section
 * d'estimation sont remplacés par des sondes qui exposent le contrat de place
 * (snippet d'en-tête, ancre, couverts figés, péremption) ; le store
 * d'estimations est doublé. Le rendu des volets, du bandeau et de la coquille
 * est couvert par leurs tests propres.
 *
 * Contrats épinglés :
 *  - le titre de la carte Ingrédients porte un lien d'ancre vers la section ;
 *  - avant toute passe, la section reste montée avec son état vide ;
 *  - une passe envoie des quantités normalisées (recalculées sur copie, la
 *    saisie n'étant pas normalisée avant le save) et les couverts du
 *    formulaire ;
 *  - sans couverts valides ou sans ingrédient chiffré, la génération est
 *    impossible et son motif est annoncé ;
 *  - modifier les entrées après une passe marque l'estimation périmée, sans
 *    changer les couverts figés du calcul.
 */

const RECIPE_ID = "editrecipe0000001";
const USER_ID = "user000000000001";

vi.mock("$lib/router", () => ({
  route: { params: { uuid: "editrecipe0000001" } },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: vi.fn() },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user000000000001",
    userName: "Aline",
    userTeams: [],
    isAuthenticated: true,
    isMobile: false,
    isDesktop: true,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn(), clearConfig: vi.fn() },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

const recipeData = {
  id: RECIPE_ID,
  title: "Tarte aux pommes",
  plate: 4,
  // Quantités d'origine volontairement non normalisées : la page doit
  // normaliser une copie au moment du clic, comme le fera `validateRecipe`.
  ingredients: [
    {
      ref: "pomme",
      name: "Pomme",
      originalQuantity: 800,
      originalUnit: "gr.",
      normalizedQuantity: 0,
      normalizedUnit: "",
      comment: "",
      allergens: [],
      type: "legumes",
    },
    {
      ref: "sucre",
      name: "Sucre",
      originalQuantity: 100,
      originalUnit: "gr.",
      normalizedQuantity: 0,
      normalizedUnit: "",
      comment: "",
      allergens: [],
      type: "sucres",
    },
  ],
  preparation: "Éplucher les pommes.",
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
  // Un seul éditeur, aucun event : smart lock, aucun appel réseau de verrou.
  permissionWrite: [USER_ID],
  teams: null,
  status: "public",
  rootRecipeId: null,
  versionLabel: null,
  eventIds: [] as string[],
  forkReason: null,
  manuallyAddedSubReasons: [],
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
  recipeDataStore: { materiel: [], categories: [], regimes: [] },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: vi.fn(() => null),
    events: [],
    canUserEditEvent: () => true,
  },
}));

vi.mock("$lib/stores/RecipeRevisionsStore.svelte", () => ({
  recipeRevisionsStore: { invalidate: vi.fn() },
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

/** Passe d'estimation doublée : capture ce que la page envoie au calcul. */
const estimatesControl = vi.hoisted(() => ({
  loadCalls: [] as Array<{
    plate: number;
    ingredients: Array<{
      ref: string;
      normalizedQuantity: number;
      normalizedUnit: string;
    }>;
  }>,
}));

vi.mock("$lib/recipes/recipe-estimates-store.svelte", () => {
  class RecipeEstimatesStore {
    nutrition = null;
    price = null;
    activeQuality = "conventional";
    loading = false;
    refreshing = false;
    nutritionError = false;
    priceError = false;
    plate = 1;
    hasAny = false;
    visible = false;
    activePrice = null;

    load(ingredients: Array<Record<string, unknown>>, plate: number) {
      estimatesControl.loadCalls.push({
        plate,
        ingredients: ingredients.map((ingredient) => ({
          ref: String(ingredient.ref),
          normalizedQuantity: Number(ingredient.normalizedQuantity),
          normalizedUnit: String(ingredient.normalizedUnit),
        })),
      });
      return Promise.resolve();
    }

    totalFor() {
      return null;
    }

    totalsFor() {
      return null;
    }
  }

  return { RecipeEstimatesStore };
});

// Sections hors contrat : rendu inerte.
async function stubSection() {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/StubComponent.svelte");
  return { default: Stub };
}
vi.mock("$lib/components/recipeEdit/RecipeHeaderForm.svelte", stubSection);
vi.mock("$lib/components/recipeEdit/RecipeSharingForm.svelte", stubSection);
vi.mock("$lib/components/recipes/RecipeVariants.svelte", stubSection);
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", stubSection);
vi.mock("$lib/components/recipeEdit/RecipeDeleteModal.svelte", stubSection);

// Sondes : mêmes repères DOM que les vrais composants, rendu réduit.
vi.mock("$lib/components/recipeEdit/RecipePrepaForm.svelte", async () => ({
  default: (await import("./stubs/PrepaFormProbe.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeEstimatesSection.svelte", async () => ({
  default: (await import("./stubs/EstimatesSectionEditProbe.svelte")).default,
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { locksControl, makeLock } from "./harness/locks-control";
import RecipeEditPage from "../RecipeEditPage.svelte";

const SECTION = '[data-role="estimates-section-stub"]';
const GENERATE = '[data-role="estimates-generate"]';
const BLOCK_REASON = '[data-role="estimates-block-reason"]';

function section(target: HTMLElement): Element | null {
  return target.querySelector(SECTION);
}

function generateButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(GENERATE);
  expect(button).not.toBeNull();
  return button!;
}

async function mountReady(): Promise<HTMLElement> {
  const target = mountSvelte(RecipeEditPage);
  await waitForCondition(
    () => target.querySelector('[data-testid="prepa-probe"]') !== null,
    "formulaire recette éditable",
    300,
    flushSync,
  );
  return target;
}

async function triggerRun(target: HTMLElement): Promise<void> {
  const before = estimatesControl.loadCalls.length;
  generateButton(target).click();
  await waitForCondition(
    () => estimatesControl.loadCalls.length === before + 1,
    "passe d'estimation",
    300,
    flushSync,
  );
}

describe("RecipeEditPage — estimations à la demande", () => {
  beforeEach(() => {
    locksControl.reset();
    estimatesControl.loadCalls = [];
    locksControl.acquireLock.mockResolvedValue(
      makeLock(`recipe_${RECIPE_ID}`, USER_ID, "Aline"),
    );
  });

  afterEach(() => {
    cleanupSvelte();
    vi.restoreAllMocks();
  });

  it("pose le lien d'ancre dans le titre de la carte Ingrédients", async () => {
    const target = await mountReady();

    const link = target.querySelector('[data-testid="prepa-header"] a');
    expect(link).not.toBeNull();
    expect(link!.getAttribute("href")).toBe("#recipe-estimates");
    expect(link!.textContent).toContain("Estimation nutrition et coût");

    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    link!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });

  it("reste montée avant toute passe, avec son état vide", async () => {
    const target = await mountReady();

    expect(section(target)).not.toBeNull();
    expect(
      target.querySelector('[data-role="estimates-empty-stub"]')?.textContent,
    ).toContain("Aucune estimation n'a encore été calculée");
    expect(generateButton(target).textContent).toContain(
      "Générer l'estimation",
    );
  });

  it("une passe envoie les quantités normalisées et les couverts du formulaire", async () => {
    const target = await mountReady();

    generateButton(target).click();
    await waitForCondition(
      () => estimatesControl.loadCalls.length === 1,
      "passe d'estimation",
      300,
      flushSync,
    );

    const call = estimatesControl.loadCalls[0];
    expect(call.plate).toBe(4);
    expect(
      call.ingredients.map((ingredient) => [
        ingredient.ref,
        ingredient.normalizedQuantity,
        ingredient.normalizedUnit,
      ]),
    ).toEqual([
      ["pomme", 800, "gr."],
      ["sucre", 100, "gr."],
    ]);

    flushSync();
    expect(generateButton(target).textContent).toContain("Recalculer");
    expect(section(target)!.getAttribute("data-servings")).toBe("4");
    expect(section(target)!.getAttribute("data-stale")).toBe("false");
  });

  it("sans couverts, la génération est impossible et son motif est annoncé", async () => {
    const target = await mountReady();

    target.querySelector<HTMLElement>('[data-testid="clear-plate"]')!.click();
    flushSync();

    const button = generateButton(target);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBe(
      "recipe-estimates-block",
    );
    expect(target.querySelector(BLOCK_REASON)?.textContent).toContain(
      "nombre de couverts",
    );

    button.click();
    flushSync();
    expect(estimatesControl.loadCalls).toHaveLength(0);
  });

  it("sans ingrédient chiffré, le motif change", async () => {
    const target = await mountReady();

    target
      .querySelector<HTMLElement>('[data-testid="empty-quantities"]')!
      .click();
    flushSync();

    expect(generateButton(target).disabled).toBe(true);
    expect(target.querySelector(BLOCK_REASON)?.textContent).toContain(
      "ingrédients avec leur quantité",
    );
  });

  it("modifier les entrées après la passe marque l'estimation périmée, couverts figés", async () => {
    const target = await mountReady();
    await triggerRun(target);
    flushSync();
    expect(section(target)!.getAttribute("data-stale")).toBe("false");

    target
      .querySelector<HTMLElement>('[data-testid="change-quantity"]')!
      .click();
    flushSync();

    expect(section(target)!.getAttribute("data-stale")).toBe("true");
    // Les couverts du calcul restent ceux du clic.
    expect(section(target)!.getAttribute("data-servings")).toBe("4");
    expect(generateButton(target).className).toContain("btn-warning");
  });

  it("changer les couverts périme l'estimation sans rescale du total figé", async () => {
    const target = await mountReady();
    await triggerRun(target);
    flushSync();

    target.querySelector<HTMLElement>('[data-testid="change-plate"]')!.click();
    flushSync();

    expect(section(target)!.getAttribute("data-stale")).toBe("true");
    expect(section(target)!.getAttribute("data-servings")).toBe("4");
  });
});
