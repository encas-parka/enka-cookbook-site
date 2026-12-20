/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeVersionPanel — comparaison d'une version historique.
 *
 * Contrat : en-tête d'identité (badge, date de remplacement, auteur, lecture
 * seule), surlignage des ingrédients différents, badges « modifié » sur les
 * préparations, compteur d'ingrédients ajoutés, et revert uniquement dans le
 * panneau, après confirmation.
 */

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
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

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

const revertMock = vi.hoisted(() => vi.fn());
vi.mock("$lib/recipes/recipe-revision", () => ({
  revertRecipeToRevision: revertMock,
}));

const unlockMock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("$lib/recipes/recipe-locks", () => ({
  assertRecipeUnlocked: unlockMock,
}));

const revisionsLoad = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("$lib/stores/RecipeRevisionsStore.svelte", () => ({
  recipeRevisionsStore: { load: revisionsLoad },
}));

import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, getByText, mountSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { toastStub } from "$lib/test/toast-stub";
import type {
  RecipeForDisplay,
  RecipeIngredient,
} from "$lib/types/recipes.types";
import type { RecipeRevisionView } from "$lib/stores/RecipeRevisionsStore.svelte";
import RecipeVersionPanel from "../RecipeVersionPanel.svelte";

const RECIPE_ID = "recipe00000001";

function ingredient(
  overrides: Partial<RecipeIngredient> = {},
): RecipeIngredient {
  return {
    ref: "farine",
    name: "Farine",
    originalQuantity: 100,
    originalUnit: "gr.",
    normalizedQuantity: 100,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "feculent",
    ...overrides,
  };
}

function revision(): RecipeRevisionView {
  return {
    id: "revision0000001",
    created: "2026-12-01 10:00:00.000Z",
    userId: "author00000001",
    authorName: "Aline",
    snapshot: {
      title: "Tarte aux pommes",
      plate: 4,
      preparation: "Mélanger.",
      ingredients: [ingredient()],
      typeR: "dessert",
      regime: ["vegetarien"],
    },
  };
}

function currentRecipe(
  overrides: Partial<{
    ingredients: RecipeIngredient[];
    preparation: string;
    preparation24h: string | null;
  }> = {},
): RecipeForDisplay {
  return {
    ingredients: [ingredient({ normalizedQuantity: 150 })],
    preparation: "Mélanger puis cuire.",
    preparation24h: null,
    ...overrides,
  } as unknown as RecipeForDisplay;
}

function mountPanel(overrides: Record<string, unknown> = {}) {
  const onClose = vi.fn();
  const onReverted = vi.fn();
  const target = mountSvelte(RecipeVersionPanel, {
    recipeId: RECIPE_ID,
    revision: revision(),
    currentRecipe: currentRecipe(),
    canRevert: true,
    onClose,
    onReverted,
    ...overrides,
  });
  return { target, onClose, onReverted };
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  toastStub.reset();
  revertMock.mockReset();
  revertMock.mockResolvedValue({ id: RECIPE_ID } as never);
  unlockMock.mockClear();
  revisionsLoad.mockClear();
});

afterEach(() => cleanupSvelte());

describe("RecipeVersionPanel — identité et comparaison", () => {
  it("identifie la version comme historique, avec sa date et son auteur", () => {
    const { target } = mountPanel();
    const content = text(target);

    expect(content).toContain("Version historique");
    expect(content).toContain("Remplacée le");
    expect(content).toContain("par Aline");
    expect(content).toContain("Lecture seule");
    expect(
      target.querySelector('[data-role="version-identity"]')?.textContent,
    ).toContain("Tarte aux pommes");
  });

  it("surligne les ingrédients différents de la version actuelle", () => {
    const { target } = mountPanel();

    const highlighted = target.querySelector('[data-highlighted="true"]');
    if (!highlighted) throw new Error("Aucun ingrédient surligné");
    expect(text(highlighted)).toContain("Farine");
    expect(text(target)).toContain("Différent de la version actuelle");
    expect(
      target.querySelector('[data-role="highlight-legend"]'),
    ).not.toBeNull();
  });

  it("pose un badge « modifié » sur la préparation concernée", () => {
    const { target } = mountPanel();

    expect(text(target)).toContain("modifié");
    expect(
      target.querySelector(
        '[aria-label="Préparation modifiée depuis cette version"]',
      ),
    ).not.toBeNull();
  });

  it("le matériel de la version affiche le nom courant du catalogue", () => {
    const snapshot = revision();
    const { target } = mountPanel({
      revision: {
        ...snapshot,
        snapshot: {
          ...snapshot.snapshot,
          materiel: [{ ref: "gamelle", name: "Marmite" }],
        },
      },
    });

    expect(text(target)).toContain("Gamelle");
    expect(text(target)).not.toContain("Marmite");
  });

  it("compte les ingrédients ajoutés depuis cette version", () => {
    const { target } = mountPanel({
      currentRecipe: currentRecipe({
        ingredients: [
          ingredient({ normalizedQuantity: 150 }),
          ingredient({ ref: "sucre", name: "Sucre" }),
        ],
      }),
    });

    expect(text(target)).toContain("1 ingrédient ajouté depuis cette version");
  });
});

describe("RecipeVersionPanel — revert", () => {
  it("revert confirmé : restaure, rafraîchit et ferme le panneau", async () => {
    const { target, onClose, onReverted } = mountPanel();

    (
      target.querySelector('[data-action="request-revert"]') as HTMLElement
    ).click();
    flushSync();

    getByText(target, "button", "Restaurer").click();
    flushSync();

    await waitForCondition(
      () => onClose.mock.calls.length === 1,
      "le panneau se ferme après le revert",
      300,
      flushSync,
    );

    expect(unlockMock).toHaveBeenCalledWith(RECIPE_ID);
    expect(revertMock).toHaveBeenCalledWith(RECIPE_ID, revision());
    expect(revisionsLoad).toHaveBeenCalledWith(RECIPE_ID, { force: true });
    expect(onReverted).toHaveBeenCalledWith({ id: RECIPE_ID });
    expect(onClose).toHaveBeenCalled();
  });

  it("sans droit d'édition : aucun bouton de revert", () => {
    const { target } = mountPanel({ canRevert: false });

    expect(target.querySelector('[data-action="request-revert"]')).toBeNull();
  });

  it("verrou d'un tiers : revert refusé, erreur rendue", async () => {
    const { ResourceLockedError } = await import("$lib/services/pb-locks");
    unlockMock.mockRejectedValueOnce(new ResourceLockedError("Marion"));

    const { target, onClose } = mountPanel();

    (
      target.querySelector('[data-action="request-revert"]') as HTMLElement
    ).click();
    flushSync();
    getByText(target, "button", "Restaurer").click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[data-role="revert-error"]') !== null,
      "le refus de verrou est rendu",
      300,
      flushSync,
    );

    expect(revertMock).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
