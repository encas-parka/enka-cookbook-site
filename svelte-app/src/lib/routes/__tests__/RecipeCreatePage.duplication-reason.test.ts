/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeCreatePage — duplication classique via la modale de raison (docs/svelte-app-testing.md).
 *
 * Contrat : une duplication ouvre la modale unifiée sans pré-sélection, n'ouvre
 * le formulaire qu'après un choix conscient, puis transmet raison, sous-raisons
 * (orientations ou motifs) et `versionLabel` dérivé à la création. La modale ne
 * pose jamais de régime ni de saison : ils restent dérivés des ingrédients par
 * la validation. Les alertes de la modale (variantes du groupe, propriété de la
 * source) sont alimentées par la page.
 */

const recipeStoreMock = vi.hoisted(() => ({
  getRecipeByUuid: vi.fn(),
  getVariantGroup: vi.fn(),
  createRecipe: vi.fn(),
  recipesIndex: [] as Array<{
    id: string;
    title: string;
    versionLabel: string | null;
  }>,
}));

const routerMock = vi.hoisted(() => ({
  navigate: vi.fn(),
  navigateTo: vi.fn(),
}));

vi.mock("$lib/router", () => ({
  route: { params: { uuid: "source000000001" } },
  navigate: routerMock.navigate,
  navigateTo: routerMock.navigateTo,
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { globalStateStub } =
    await import("$lib/test/global-state-stub.svelte");
  return { globalState: globalStateStub };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipeStoreMock,
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: {
    materiel: [],
    categories: [],
    regimes: [],
    ingredients: [],
    isInitialized: true,
    loading: false,
    initialize: vi.fn(async () => {}),
    searchIngredientsFuzzy: () => [],
    getIngredientByRef: () => undefined,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => undefined },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teams: [] },
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUserByEmail: vi.fn(),
  resolveUserNames: vi.fn(async () => new Map()),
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
import { globalStateStub } from "$lib/test/global-state-stub.svelte";
import { makeRecipeRecord } from "$lib/stores/__tests__/harness/fixtures";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import RecipeCreatePage from "../RecipeCreatePage.svelte";

const SOURCE_ID = "source000000001";
const USER_ID = "user00000000001";
const VARIANT_ID = "variant000000001";

const SOURCE = makeRecipeRecord({
  id: SOURCE_ID,
  title: "Tarte aux pommes",
  plate: 6,
  preparation: "Éplucher les pommes.",
  typeR: "dessert",
  cuisson: false,
  serveHot: false,
  check: true,
  draft: false,
  ingredients: [
    {
      ref: "pomme",
      name: "Pomme",
      originalQuantity: 1,
      originalUnit: "kg",
      normalizedQuantity: 1,
      normalizedUnit: "kg",
      comment: "",
      allergens: [],
      type: "fruits",
    },
  ],
});

function dialog(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="dialog"]');
}

/** Monte la page et attend l'ouverture de la modale de raison. */
async function openReasonModal(): Promise<HTMLElement> {
  const target = mountSvelte(RecipeCreatePage);
  await waitForCondition(
    () => dialog(target) !== null,
    "la modale de raison s'ouvre",
    200,
    flushSync,
  );
  return target;
}

function chooseReason(target: HTMLElement, value: string): void {
  const input = dialog(target)?.querySelector<HTMLInputElement>(
    `input[type="radio"][value="${value}"]`,
  );
  if (!input) throw new Error(`Raison ${value} introuvable`);
  input.click();
  flushSync();
}

function checkOption(target: HTMLElement, value: string): void {
  const input = dialog(target)?.querySelector<HTMLInputElement>(
    `input[type="checkbox"][value="${value}"]`,
  );
  if (!input) throw new Error(`Case ${value} introuvable`);
  input.click();
  flushSync();
}

function confirmReason(target: HTMLElement): void {
  getByText(dialog(target) as HTMLElement, "button", "Continuer").click();
  flushSync();
}

/** Remplit le titre puis sauvegarde, et retourne le payload créé. */
async function saveAndReadPayload(target: HTMLElement): Promise<any> {
  const title = target.querySelector<HTMLInputElement>("#recipe-title");
  if (!title) throw new Error("Champ titre introuvable");
  setInputValue(title, "Tarte aux pommes maison");

  const actions = mountNavActionsProbe();
  getByText(actions, "button", "Créer la recette").click();

  await waitForCondition(
    () => recipeStoreMock.createRecipe.mock.calls.length > 0,
    "la création part",
    200,
    flushSync,
  );

  return recipeStoreMock.createRecipe.mock.calls[0]![0];
}

beforeEach(() => {
  recipeStoreMock.getRecipeByUuid.mockReset();
  recipeStoreMock.getVariantGroup.mockReset();
  recipeStoreMock.createRecipe.mockReset();
  routerMock.navigate.mockReset();
  routerMock.navigateTo.mockReset();
  recipeStoreMock.getRecipeByUuid.mockResolvedValue(SOURCE);
  recipeStoreMock.getVariantGroup.mockResolvedValue({
    root: null,
    variants: [
      {
        id: VARIANT_ID,
        title: "Tarte aux pommes",
        versionLabel: "économique",
      },
    ],
    isRoot: true,
  });
  recipeStoreMock.createRecipe.mockResolvedValue({
    id: "created00000001",
    title: "Tarte aux pommes maison",
  });
  globalStateStub.userId = USER_ID;
  globalStateStub.userName = "Camille";
  globalStateStub.isMobile = true;
});

afterEach(() => cleanupSvelte());

describe("RecipeCreatePage — duplication via la modale de raison", () => {
  it("attend un choix conscient et propose les variantes du groupe", async () => {
    const target = await openReasonModal();
    const modal = dialog(target) as HTMLElement;

    expect(
      modal.querySelector<HTMLInputElement>('input[type="radio"]:checked'),
    ).toBeNull();
    expect(
      modal.querySelector<HTMLButtonElement>('[data-action="confirm-version"]')
        ?.disabled,
    ).toBe(true);
    expect(recipeStoreMock.createRecipe).not.toHaveBeenCalled();

    // Alerte de réutilisation alimentée par le groupe de la source.
    const alert = modal.querySelector<HTMLElement>(
      '[data-role="existing-variants"]',
    );
    if (!alert) throw new Error("Alerte variantes introuvable");
    expect(alert.querySelector("a")?.getAttribute("href")).toBe(
      `/recipe/${VARIANT_ID}`,
    );
    expect(alert.textContent).toContain("économique");
  });

  it("variante économique cochée : label dérivé, sans note", async () => {
    const target = await openReasonModal();

    chooseReason(target, "adapter");
    checkOption(target, "economique");
    confirmReason(target);

    expect(dialog(target)).toBeNull();

    const payload = await saveAndReadPayload(target);
    expect(payload).toMatchObject({
      title: "Tarte aux pommes maison",
      forkReason: "adapter",
      forkSubReasons: ["economique"],
      rootRecipeId: SOURCE_ID,
      versionLabel: "économique",
      // La duplication classique ne recopie jamais le consentement d'event.
      eventIds: [],
    });
    // Le pré-remplissage régime/saison n'existe plus dans la modale : la
    // duplication ne les pose pas depuis le formulaire.
    expect(payload).not.toHaveProperty("forkNote");
  });

  it("correction : motifs en sous-raisons et label « corrigée »", async () => {
    const target = await openReasonModal();

    chooseReason(target, "corriger");
    checkOption(target, "quantites");
    confirmReason(target);

    const payload = await saveAndReadPayload(target);
    expect(payload).toMatchObject({
      forkReason: "corriger",
      forkSubReasons: ["quantites"],
      versionLabel: "corrigée",
    });
  });

  it("source de l'utilisateur : avertissement propriétaire au passage en corriger", async () => {
    recipeStoreMock.getRecipeByUuid.mockResolvedValue({
      ...SOURCE,
      createdBy: USER_ID,
    });

    const target = await openReasonModal();
    const modal = dialog(target) as HTMLElement;

    chooseReason(target, "adapter");
    expect(modal.querySelector('[data-role="owner-warning"]')).toBeNull();

    chooseReason(target, "corriger");
    const warning = modal.querySelector<HTMLElement>(
      '[data-role="owner-warning"]',
    );
    if (!warning) throw new Error("Avertissement propriétaire introuvable");
    expect(warning.querySelector("a")?.getAttribute("href")).toBe(
      `/recipe/${SOURCE_ID}/edit`,
    );
  });
});
