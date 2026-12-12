/**
 * @vitest-environment happy-dom
 */

/**
 * MealIngredientAdjustDrawer — ajustement des ingrédients d'un repas
 * (docs/svelte-app-testing.md).
 *
 * Seam : vrai composant monté en happy-dom ; `onSaveAdjustments` est un
 * espion (le composant émet la liste complète à chaque geste, la page
 * écrit via le store) et seul le catalogue (`searchIngredientsFuzzy`)
 * est remplacé. Le drawer porte un contrat de données : ce que les
 * gestes émettent est exactement ce qui sera persisté par le store.
 *
 * Contrats épinglés :
 *  - substitution : recherche catalogue → choix → snapshot du remplaçant
 *    (entrée catalogue, quantité pré-remplie depuis la ligne d'origine,
 *    normalisée) émis tel quel ; la quantité reste éditable et réécrite
 *  - écarter pose `omitted`, rétablir retire l'ajustement (liste vide →
 *    `undefined`)
 *  - note posée sur l'ajustement existant, sans toucher au reste
 *  - orphelin (ref absente de la recette) affiché dans sa section et
 *    rétablissable
 *  - relecture : un remontage nourri des ajustements persistés (ce que
 *    fait la page après rechargement) retrouve l'état substitué
 */

const catalog = vi.hoisted(() => ({
  searchIngredientsFuzzy: vi.fn(),
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: {
    ingredients: [],
    isInitialized: true,
    loading: false,
    initialize: vi.fn(async () => {}),
    searchIngredientsFuzzy: catalog.searchIngredientsFuzzy,
    getIngredientByRef: () => undefined,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import userEvent from "@testing-library/user-event";
import MealIngredientAdjustDrawer from "../MealIngredientAdjustDrawer.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  setInputValue,
} from "$lib/test/mount-svelte";
import { makeRecipeRecord } from "$lib/stores/__tests__/harness/fixtures";
import type {
  EventMeal,
  EventMealRecipe,
  MealIngredientAdjustment,
} from "$lib/types/events.d";
import type {
  Ingredient,
  RecipeForDisplay,
  RecipeIngredient,
} from "$lib/types/recipes.types";

const MEAL_ID = "t12meal00000001";
const RECIPE_ID = "t12recipe000001";

function ing(overrides: Partial<RecipeIngredient>): RecipeIngredient {
  return {
    ref: "",
    name: "Ingrédient",
    originalQuantity: overrides.normalizedQuantity ?? 0,
    originalUnit: overrides.normalizedUnit ?? "gr.",
    normalizedQuantity: 0,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "autres",
    ...overrides,
  };
}

const BEURRE = ing({
  ref: "beurre",
  name: "Beurre",
  normalizedQuantity: 50,
  normalizedUnit: "gr.",
});

const MARGARINE_INGREDIENT: Ingredient = {
  ref: "margarine",
  name: "Margarine",
  type: "autres",
  allergens: ["lait"],
  pF: true,
  pS: false,
};

const MARGARINE_SNAPSHOT: RecipeIngredient = {
  ref: "margarine",
  name: "Margarine",
  originalQuantity: 50,
  originalUnit: "gr.",
  normalizedQuantity: 50,
  normalizedUnit: "gr.",
  comment: "",
  allergens: ["lait"],
  type: "autres",
  pF: true,
  pS: false,
};

const RECIPE: RecipeForDisplay = {
  ...makeRecipeRecord({ id: RECIPE_ID, plate: 6, typeR: "plat" }),
  ingredients: [
    ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
    BEURRE,
    ing({
      ref: "lait",
      name: "Lait",
      normalizedQuantity: 500,
      normalizedUnit: "ml",
    }),
  ],
  astuces: [],
};

const MEAL: EventMeal = {
  id: MEAL_ID,
  date: "2026-12-19T12:00:00.000Z",
  guests: 12,
  recipes: [],
};

function makeMealRecipe(
  adjustments?: MealIngredientAdjustment[],
): EventMealRecipe {
  return {
    recipeUuid: RECIPE_ID,
    plates: 12,
    typeR: "plat",
    ...(adjustments ? { adjustments } : {}),
  };
}

function mountDrawer(
  mealRecipe: EventMealRecipe = makeMealRecipe(),
  recipe: RecipeForDisplay = RECIPE,
) {
  const onSaveAdjustments = vi.fn();
  const onClose = vi.fn();
  const target = mountSvelte(MealIngredientAdjustDrawer, {
    recipe,
    meal: MEAL,
    mealRecipe,
    onSaveAdjustments,
    onClose,
  });
  return { target, onSaveAdjustments, onClose };
}

function action(target: HTMLElement, name: string, ref: string): HTMLElement {
  const el = target.querySelector<HTMLElement>(
    `[data-action="${name}"][data-ref="${ref}"]`,
  );
  if (!el) throw new Error(`Action ${name} pour ${ref} introuvable`);
  return el;
}

function rowOf(target: HTMLElement, ref: string): HTMLElement {
  const el = target.querySelector<HTMLElement>(`[data-line-ref="${ref}"]`);
  if (!el) throw new Error(`Ligne ${ref} introuvable`);
  return el;
}

function focusOut(el: HTMLElement) {
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  flushSync();
}

beforeEach(() => {
  catalog.searchIngredientsFuzzy.mockReset();
  catalog.searchIngredientsFuzzy.mockImplementation((query: string) =>
    query.trim()
      ? [
          {
            ingredient: MARGARINE_INGREDIENT,
            score: 1,
            highlighted: "Margarine",
          },
        ]
      : [],
  );
});

afterEach(() => {
  cleanupSvelte();
});

describe("MealIngredientAdjustDrawer — gestes", () => {
  it("substitution : recherche catalogue, choix, snapshot à quantité pré-remplie émis", async () => {
    const { target, onSaveAdjustments } = mountDrawer();
    const user = userEvent.setup();

    await user.click(action(target, "substitute", "beurre"));
    flushSync();
    const searchInput = action(
      target,
      "search-input",
      "beurre",
    ) as HTMLInputElement;
    await user.type(searchInput, "marg");
    flushSync();

    expect(catalog.searchIngredientsFuzzy).toHaveBeenCalledWith("marg");

    const choice = target.querySelector<HTMLElement>(
      '[data-action="choose-replacement"][data-candidate-ref="margarine"]',
    );
    if (!choice) throw new Error("Choix de remplacement introuvable");
    await user.click(choice);
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledTimes(1);
    expect(onSaveAdjustments).toHaveBeenCalledWith([
      {
        ref: "beurre",
        mode: "substituted",
        replacement: MARGARINE_SNAPSHOT,
      },
    ]);

    // Quantité pré-remplie visible et éditable sur la ligne substituée.
    const qtyInput = rowOf(target, "beurre").querySelector<HTMLInputElement>(
      'input[type="number"]',
    );
    expect(qtyInput?.value).toBe("50");
  });

  it("quantité éditée après substitution : réécrite avec sa normalisation", () => {
    const { target, onSaveAdjustments } = mountDrawer(
      makeMealRecipe([
        {
          ref: "beurre",
          mode: "substituted",
          replacement: { ...MARGARINE_SNAPSHOT },
        },
      ]),
    );

    const qtyInput = rowOf(target, "beurre").querySelector<HTMLInputElement>(
      'input[type="number"]',
    );
    if (!qtyInput) throw new Error("Input quantité introuvable");
    setInputValue(qtyInput, "80");
    focusOut(qtyInput);

    expect(onSaveAdjustments).toHaveBeenCalledWith([
      {
        ref: "beurre",
        mode: "substituted",
        replacement: {
          ...MARGARINE_SNAPSHOT,
          originalQuantity: 80,
          normalizedQuantity: 80,
        },
      },
    ]);
  });

  it("écarter : pose omitted et bascule la ligne en état rétablissable", async () => {
    const { target, onSaveAdjustments } = mountDrawer();
    const user = userEvent.setup();

    await user.click(action(target, "omit", "beurre"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledWith([
      { ref: "beurre", mode: "omitted" },
    ]);
    expect(
      rowOf(target, "beurre").querySelector(
        '[data-action="restore"][data-ref="beurre"]',
      ),
    ).not.toBeNull();
    expect(
      rowOf(target, "beurre").querySelector(
        '[data-action="substitute"][data-ref="beurre"]',
      ),
    ).toBeNull();
  });

  it("rétablir : retire l'ajustement de la liste émise, les autres restent", async () => {
    const laitSubstitue: MealIngredientAdjustment = {
      ref: "lait",
      mode: "substituted",
      replacement: { ...MARGARINE_SNAPSHOT },
    };
    const { target, onSaveAdjustments } = mountDrawer(
      makeMealRecipe([{ ref: "beurre", mode: "omitted" }, laitSubstitue]),
    );
    const user = userEvent.setup();

    await user.click(action(target, "restore", "beurre"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledWith([laitSubstitue]);
  });

  it("note : posée sur l'ajustement existant sans toucher au reste", async () => {
    const seed: MealIngredientAdjustment = {
      ref: "beurre",
      mode: "substituted",
      replacement: { ...MARGARINE_SNAPSHOT },
    };
    const { target, onSaveAdjustments } = mountDrawer(makeMealRecipe([seed]));
    const user = userEvent.setup();

    const noteInput = action(target, "note", "beurre") as HTMLInputElement;
    await user.type(noteInput, "sans lactose");
    focusOut(noteInput);

    expect(onSaveAdjustments).toHaveBeenCalledWith([
      { ...seed, note: "sans lactose" },
    ]);
  });
});

describe("MealIngredientAdjustDrawer — ouverture", () => {
  it("deux lignes portant la même ref : ouverture sans erreur, les deux lignes rendues", () => {
    // Régression each_key_duplicate : la clé de liste était la ref seule,
    // alors qu'une recette peut porter deux lignes de même ref.
    const recipe: RecipeForDisplay = {
      ...RECIPE,
      ingredients: [
        ing({ ref: "sucre", name: "Sucre", normalizedQuantity: 100 }),
        ing({ ref: "sucre", name: "Sucre", normalizedQuantity: 200 }),
      ],
    };

    const { target } = mountDrawer(makeMealRecipe(), recipe);

    expect(target.querySelectorAll('[data-line-ref="sucre"]')).toHaveLength(2);
  });
});

describe("MealIngredientAdjustDrawer — orphelins et relecture", () => {
  it("orphelin affiché dans sa section et rétablissable (dernier ajustement → undefined)", async () => {
    const { target, onSaveAdjustments } = mountDrawer(
      makeMealRecipe([{ ref: "sucre", mode: "omitted", note: "déjà sucré" }]),
    );
    const user = userEvent.setup();

    getByText(target, "h3", "La recette n'a plus cette ligne");
    expect(rowOf(target, "orphelin-sucre").textContent).toContain("déjà sucré");

    await user.click(action(target, "restore-orphan", "sucre"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledWith(undefined);
  });

  it("relecture après rechargement : un remontage nourri des ajustements persistés retrouve l'état", () => {
    const persisted: MealIngredientAdjustment[] = [
      {
        ref: "beurre",
        mode: "substituted",
        replacement: { ...MARGARINE_SNAPSHOT },
        note: "à doser",
      },
    ];

    const { target } = mountDrawer(makeMealRecipe(persisted));

    const row = rowOf(target, "beurre");
    expect(row.textContent).toContain("Margarine");
    expect(
      row.querySelector('[data-action="restore"][data-ref="beurre"]'),
    ).not.toBeNull();
    const noteInput = action(target, "note", "beurre") as HTMLInputElement;
    expect(noteInput.value).toBe("à doser");
  });
});
