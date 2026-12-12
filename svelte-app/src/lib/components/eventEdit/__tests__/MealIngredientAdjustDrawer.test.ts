/**
 * @vitest-environment happy-dom
 */

/**
 * MealIngredientAdjustDrawer — ajustement des ingrédients d'un repas
 * (docs/svelte-app-testing.md).
 *
 * Seam : vrai composant monté en happy-dom ; `onSaveAdjustments` et
 * `onClose` sont des espions (le composant ne connaît que le brouillon :
 * les gestes ne font qu'y toucher, seul « Enregistrer » émet la liste
 * complète — la page écrit via le store et garde les fermetures). Seul
 * le catalogue (`searchIngredientsFuzzy`) est remplacé.
 *
 * Contrats épinglés :
 *  - substitution : recherche catalogue → choix → snapshot du remplaçant
 *    (entrée catalogue, quantité pré-remplie depuis la ligne d'origine,
 *    normalisée) dans le brouillon ; « Enregistrer » émet puis ferme
 *    (`onClose(true)`) ; un échec d'écriture laisse le drawer ouvert
 *  - écarter pose `omitted` dans le brouillon, rétablir le retire
 *    (liste vide → `undefined` à l'enregistrement)
 *  - note posée sur l'ajustement du brouillon, sans toucher au reste
 *  - orphelin (ref absente de la recette) affiché dans sa section et
 *    rétablissable dans le brouillon
 *  - annuler : sans modification, ferme sans demander ; brouillon
 *    modifié → confirmation native, refus = reste ouvert
 *  - relecture : un remontage nourri des ajustements persistés (ce que
 *    fait la page après rechargement) retrouve l'état substitué, non
 *    modifié ; enregistrer sans changement ne réécrit pas
 *  - ouverture : deux lignes de même ref rendues sans erreur de clé
 *  - substituer : le champ de recherche reçoit le focus à l'ouverture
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
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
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
  const onSaveAdjustments = vi.fn(async () => true);
  const onClose = vi.fn();
  const onDirtyChange = vi.fn();
  const target = mountSvelte(MealIngredientAdjustDrawer, {
    recipe,
    meal: MEAL,
    mealRecipe,
    onSaveAdjustments,
    onClose,
    onDirtyChange,
  });
  return { target, onSaveAdjustments, onClose, onDirtyChange };
}

function action(target: HTMLElement, name: string, ref: string): HTMLElement {
  const el = target.querySelector<HTMLElement>(
    `[data-action="${name}"][data-ref="${ref}"]`,
  );
  if (!el) throw new Error(`Action ${name} pour ${ref} introuvable`);
  return el;
}

function barButton(target: HTMLElement, name: "save" | "cancel"): HTMLElement {
  const el = target.querySelector<HTMLElement>(`[data-action="${name}"]`);
  if (!el) throw new Error(`Bouton ${name} introuvable`);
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
  vi.restoreAllMocks();
});

describe("MealIngredientAdjustDrawer — brouillon et enregistrement", () => {
  it("substitution : le choix ne touche que le brouillon, Enregistrer émet le snapshot pré-rempli puis ferme", async () => {
    const { target, onSaveAdjustments, onClose } = mountDrawer();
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

    // Brouillon seul : aucune écriture avant « Enregistrer ».
    expect(onSaveAdjustments).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // L'input parle le référentiel du repas : 50 gr. de recette × 2
    // (12 couverts du repas pour 6 de la recette).
    const qtyInput = rowOf(target, "beurre").querySelector<HTMLInputElement>(
      'input[type="number"]',
    );
    expect(qtyInput?.value).toBe("100");

    await user.click(barButton(target, "save"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledTimes(1);
    expect(onSaveAdjustments).toHaveBeenCalledWith([
      {
        ref: "beurre",
        mode: "substituted",
        replacement: MARGARINE_SNAPSHOT,
      },
    ]);
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it("substituer : le champ de recherche reçoit le focus à l'ouverture", async () => {
    const { target } = mountDrawer();
    const user = userEvent.setup();

    await user.click(action(target, "substitute", "beurre"));
    flushSync();

    const searchInput = action(
      target,
      "search-input",
      "beurre",
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(searchInput);
  });

  it("quantité saisie pour le repas : convertie vers la recette avant l'enregistrement", async () => {
    const { target, onSaveAdjustments } = mountDrawer(
      makeMealRecipe([
        {
          ref: "beurre",
          mode: "substituted",
          replacement: { ...MARGARINE_SNAPSHOT },
        },
      ]),
    );
    const user = userEvent.setup();

    const qtyInput = rowOf(target, "beurre").querySelector<HTMLInputElement>(
      'input[type="number"]',
    );
    if (!qtyInput) throw new Error("Input quantité introuvable");
    // 80 pour le repas = 40 de recette (facteur 2), pas 80 stockés.
    setInputValue(qtyInput, "80");
    focusOut(qtyInput);
    expect(onSaveAdjustments).not.toHaveBeenCalled();

    await user.click(barButton(target, "save"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledWith([
      {
        ref: "beurre",
        mode: "substituted",
        replacement: {
          ...MARGARINE_SNAPSHOT,
          originalQuantity: 40,
          normalizedQuantity: 40,
        },
      },
    ]);
  });

  it("l'input de quantité annonce le référentiel du repas", () => {
    const { target } = mountDrawer(
      makeMealRecipe([
        {
          ref: "beurre",
          mode: "substituted",
          replacement: { ...MARGARINE_SNAPSHOT },
        },
      ]),
    );

    const text = (rowOf(target, "beurre").textContent ?? "").replace(
      /\s+/g,
      " ",
    );
    expect(text).toContain("Quantité pour 12 couverts");
  });

  it("écarter : brouillon seul, émis à l'enregistrement, ligne basculée rétablissable", async () => {
    const { target, onSaveAdjustments } = mountDrawer();
    const user = userEvent.setup();

    await user.click(action(target, "omit", "beurre"));
    flushSync();

    expect(onSaveAdjustments).not.toHaveBeenCalled();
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

    await user.click(barButton(target, "save"));
    flushSync();
    expect(onSaveAdjustments).toHaveBeenCalledWith([
      { ref: "beurre", mode: "omitted" },
    ]);
  });

  it("rétablir : retire l'ajustement du brouillon, les autres restent à l'enregistrement", async () => {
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
    expect(onSaveAdjustments).not.toHaveBeenCalled();

    await user.click(barButton(target, "save"));
    flushSync();
    expect(onSaveAdjustments).toHaveBeenCalledWith([laitSubstitue]);
  });

  it("note : posée dans le brouillon, émise à l'enregistrement sans toucher au reste", async () => {
    const seed: MealIngredientAdjustment = {
      ref: "beurre",
      mode: "substituted",
      replacement: { ...MARGARINE_SNAPSHOT },
    };
    const { target, onSaveAdjustments } = mountDrawer(makeMealRecipe([seed]));
    const user = userEvent.setup();

    const noteInput = action(target, "note", "beurre") as HTMLInputElement;
    await user.type(noteInput, "sans lactose");
    flushSync();
    expect(onSaveAdjustments).not.toHaveBeenCalled();

    await user.click(barButton(target, "save"));
    flushSync();
    expect(onSaveAdjustments).toHaveBeenCalledWith([
      { ...seed, note: "sans lactose" },
    ]);
  });

  it("échec d'enregistrement : le drawer reste ouvert, brouillon conservé", async () => {
    const { target, onSaveAdjustments, onClose } = mountDrawer();
    onSaveAdjustments.mockResolvedValue(false);
    const user = userEvent.setup();

    await user.click(action(target, "omit", "beurre"));
    flushSync();
    await user.click(barButton(target, "save"));
    flushSync();

    expect(onSaveAdjustments).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(
      rowOf(target, "beurre").querySelector(
        '[data-action="restore"][data-ref="beurre"]',
      ),
    ).not.toBeNull();
  });
});

describe("MealIngredientAdjustDrawer — annuler et gardes", () => {
  it("annuler sans modification : ferme sans confirmation ni écriture", async () => {
    const { target, onSaveAdjustments, onClose } = mountDrawer();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();

    await user.click(barButton(target, "cancel"));
    flushSync();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onSaveAdjustments).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it("annuler avec brouillon modifié : confirmation native, refus = reste ouvert, acceptation = ferme abandonné", async () => {
    const { target, onSaveAdjustments, onClose, onDirtyChange } = mountDrawer();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();

    await user.click(action(target, "omit", "beurre"));
    flushSync();
    await waitForCondition(
      () => onDirtyChange.mock.calls.some(([d]) => d === true),
      "le brouillon modifié est signalé à la page",
    );

    await user.click(barButton(target, "cancel"));
    flushSync();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    await user.click(barButton(target, "cancel"));
    flushSync();
    expect(onClose).toHaveBeenCalledWith(false);
    expect(onSaveAdjustments).not.toHaveBeenCalled();
  });
});

describe("MealIngredientAdjustDrawer — ouverture, orphelins et relecture", () => {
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

  it("la ligne suit la convention de la carte : unité d'usage scalée puis mesure normalisée entre parenthèses", () => {
    const creme = ing({
      ref: "creme",
      name: "Crème",
      originalQuantity: 2,
      originalUnit: "c. à soupe",
      normalizedQuantity: 30,
      normalizedUnit: "ml",
    });
    const { target } = mountDrawer(makeMealRecipe(), {
      ...RECIPE,
      ingredients: [creme],
    });

    const text = rowOf(target, "creme").textContent ?? "";
    expect(text).toContain("4 c. à soupe"); // 2 × facteur 2
    expect(text).toContain("(60 ml)");
  });

  it("« au goût » n'affiche aucun nombre et reste ajustable", () => {
    const sel = ing({
      ref: "sel",
      name: "Sel",
      originalQuantity: 1,
      originalUnit: "au goût",
      normalizedQuantity: 1,
      normalizedUnit: "au goût",
    });
    const { target } = mountDrawer(makeMealRecipe(), {
      ...RECIPE,
      ingredients: [sel],
    });

    const text = rowOf(target, "sel").textContent ?? "";
    expect(text).toContain("au goût");
    expect(text).not.toContain("1 au goût");
    expect(
      rowOf(target, "sel").querySelector('[data-action="substitute"]'),
    ).not.toBeNull();
  });

  it("orphelin affiché dans sa section et rétablissable dans le brouillon (enregistré en undefined)", async () => {
    const { target, onSaveAdjustments } = mountDrawer(
      makeMealRecipe([{ ref: "sucre", mode: "omitted", note: "déjà sucré" }]),
    );
    const user = userEvent.setup();

    getByText(target, "h3", "La recette n'a plus cette ligne");
    expect(rowOf(target, "orphelin-sucre").textContent).toContain("déjà sucré");

    await user.click(action(target, "restore-orphan", "sucre"));
    flushSync();
    expect(onSaveAdjustments).not.toHaveBeenCalled();

    await user.click(barButton(target, "save"));
    flushSync();
    expect(onSaveAdjustments).toHaveBeenCalledWith(undefined);
  });

  it("relecture après rechargement : un remontage nourri des ajustements persistés retrouve l'état, enregistrer sans changement ne réécrit pas", async () => {
    const persisted: MealIngredientAdjustment[] = [
      {
        ref: "beurre",
        mode: "substituted",
        replacement: { ...MARGARINE_SNAPSHOT },
        note: "à doser",
      },
    ];

    const { target, onSaveAdjustments, onClose } = mountDrawer(
      makeMealRecipe(persisted),
    );

    const row = rowOf(target, "beurre");
    expect(row.textContent).toContain("Margarine");
    expect(
      row.querySelector('[data-action="restore"][data-ref="beurre"]'),
    ).not.toBeNull();
    const noteInput = action(target, "note", "beurre") as HTMLInputElement;
    expect(noteInput.value).toBe("à doser");

    const user = userEvent.setup();
    await user.click(barButton(target, "save"));
    flushSync();
    expect(onSaveAdjustments).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(true);
  });
});
