/**
 * @vitest-environment happy-dom
 */

/**
 * EventMealCard — édition d'un repas d'événement (docs/svelte-app-testing.md, W/V + D).
 *
 * Seam : vrai composant monté en happy-dom sur un `meal` fixture ; seul
 * `recipesStore.getRecipeIndexByUuid` est remplacé (Map pilotée par le
 * test) — le catalogue de recettes est hors contrat ici. Le composant ne
 * réécrit pas les données persistées au montage : l'ordre d'affichage est
 * dérivé et la synchro des couverts suit le geste ; seule mutation d'init
 * documentée, un repas sans couverts ou sans tableau `recipes` reçoit les
 * valeurs par défaut (`defaultGuests`, `[]`). Les assertions sur le brouillon
 * passent par le proxy `holder`, jamais par l'objet brut (remontée
 * `$bindable`, cf. `docs/svelte-app-testing.md`).
 *
 * Contrats épinglés :
 *  - un repas sans couverts prend `defaultGuests`
 *  - l'affichage ordonne les recettes entrée → plat → dessert → autre sans
 *    muter `meal.recipes`
 *  - au montage, les parts persistées sont laissées telles quelles ; changer
 *    les couverts du repas aligne les parts non propres (`hasOwnPlatesNb`)
 *  - date déjà utilisée : avertissement en édition
 *  - recette absente de l'index : « (Recette introuvable) »
 *  - aperçu et édition nomment la recette « titre — libellé » ; sans
 *    libellé, titre seul (repli UUID court conservé)
 *  - Éditer remonte onEditToggle ; valider remonte onEditDone ; la carte ne
 *    mute jamais `isEditing` (état possédé par la page hôte)
 *  - retrait d'une recette ; édition puis reset des couverts d'une recette
 *  - suppression : confirmation si le repas porte des recettes, directe sinon
 */

const h = vi.hoisted(() => ({
  index: new Map<string, Record<string, unknown>>(),
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    getRecipeIndexByUuid: (uuid: string) => h.index.get(uuid) ?? null,
    searchRecipes: () => [],
    getAllRecipes: () => [],
  },
}));

// ModalContainer (ConfirmModal) lit globalState.isMobile
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user0000000001",
    userName: "Test",
    isAuthenticated: true,
    isMobile: false,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import EventMealCard from "../EventMealCard.svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  setInputValue,
} from "$lib/test/mount-svelte";
import type { EventMeal, EventMealRecipe } from "$lib/types/events.d";
import type { RecipesTypeROptions } from "$lib/types/recipes.types";

function makeMeal(overrides: Partial<EventMeal> = {}): EventMeal {
  return {
    id: "meal0000000001",
    date: "2026-10-24T20:00:00",
    guests: 100,
    recipes: [],
    ...overrides,
  };
}

function makeMealRecipe(
  overrides: Partial<EventMealRecipe> = {},
): EventMealRecipe {
  return {
    recipeUuid: "recipe0000000001",
    plates: 100,
    typeR: "plat",
    hasOwnPlatesNb: false,
    ...overrides,
  };
}

function registerRecipe(
  uuid: string,
  title: string,
  typeR: RecipesTypeROptions = "plat",
  versionLabel: string | null = null,
) {
  h.index.set(uuid, { id: uuid, title, typeR, versionLabel });
}

function mountCard(
  meal: EventMeal,
  extra: {
    isEditing?: boolean;
    allDates?: string[];
    onDelete?: () => void;
    onEditToggle?: () => void;
    onEditDone?: () => void;
    disabled?: boolean;
  } = {},
) {
  const onDelete = extra.onDelete ?? vi.fn();
  const onEditToggle = extra.onEditToggle ?? vi.fn();
  const onEditDone = extra.onEditDone ?? vi.fn();
  const holder = bindableProps({
    meal,
    isEditing: extra.isEditing ?? false,
    onDelete,
    onEditToggle,
    onEditDone,
    allDates: extra.allDates ?? [],
    disabled: extra.disabled ?? false,
  });
  const target = mountSvelte(EventMealCard, holder as never);
  return { target, holder, onDelete, onEditToggle, onEditDone };
}

function buttonByTitle(target: HTMLElement, title: string): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `button[title="${title}"]`,
  );
  if (!button) throw new Error(`Bouton « ${title} » introuvable`);
  return button;
}

beforeEach(() => h.index.clear());
afterEach(() => cleanupSvelte());

describe("EventMealCard — initialisation et état dérivé", () => {
  it("un repas sans couverts prend defaultGuests", () => {
    const { target, holder } = mountCard(makeMeal({ guests: 0 }));

    expect(holder.meal.guests).toBe(100);
    expect(target.textContent).toContain("100 pers.");
  });

  it("l'affichage trie les recettes par type sans muter le brouillon", () => {
    const { target, holder } = mountCard(
      makeMeal({
        recipes: [
          makeMealRecipe({ recipeUuid: "recipeD", typeR: "dessert" }),
          makeMealRecipe({ recipeUuid: "recipeE", typeR: "entree" }),
        ],
      }),
      { isEditing: true },
    );

    expect(
      Array.from(
        target.querySelectorAll<HTMLElement>("[data-recipe-uuid]"),
      ).map((el) => el.dataset.recipeUuid),
    ).toEqual(["recipeE", "recipeD"]);
    // Une donnée persistée non triée ne salit pas le brouillon à l'ouverture.
    expect(holder.meal.recipes.map((r) => r.recipeUuid)).toEqual([
      "recipeD",
      "recipeE",
    ]);
  });

  it("le geste sur les couverts aligne les parts non propres, pas le montage", () => {
    const { target, holder } = mountCard(
      makeMeal({
        guests: 80,
        recipes: [
          makeMealRecipe({ recipeUuid: "recipeA", plates: 100 }),
          makeMealRecipe({
            recipeUuid: "recipeB",
            plates: 90,
            hasOwnPlatesNb: true,
          }),
        ],
      }),
      { isEditing: true },
    );

    // Couverts hétérogènes persistés : aucun effet d'écriture au montage.
    expect(holder.meal.recipes[0].plates).toBe(100);
    expect(holder.meal.recipes[1].plates).toBe(90);

    const guestsInput = target.querySelector<HTMLInputElement>(
      '[data-field="meal-guests"]',
    );
    if (!guestsInput) throw new Error("Saisie des couverts introuvable");
    setInputValue(guestsInput, "60");

    expect(holder.meal.guests).toBe(60);
    expect(holder.meal.recipes[0].plates).toBe(60);
    expect(holder.meal.recipes[1].plates).toBe(90);
  });

  it("champ couverts vidé : les parts des recettes ne reçoivent pas NaN", () => {
    const { target, holder } = mountCard(
      makeMeal({
        guests: 80,
        recipes: [makeMealRecipe({ recipeUuid: "recipeA", plates: 80 })],
      }),
      { isEditing: true },
    );

    const guestsInput = target.querySelector<HTMLInputElement>(
      '[data-field="meal-guests"]',
    );
    if (!guestsInput) throw new Error("Saisie des couverts introuvable");
    setInputValue(guestsInput, "");

    expect(Number.isFinite(holder.meal.recipes[0].plates)).toBe(true);
    expect(holder.meal.recipes[0].plates).toBe(80);
  });

  it("preview : chaque recette rend un badge avec son titre et ses parts", () => {
    registerRecipe("recipeA", "Blanquette de veau");
    const { target } = mountCard(
      makeMeal({
        recipes: [
          makeMealRecipe({
            recipeUuid: "recipeA",
            plates: 80,
            hasOwnPlatesNb: true,
          }),
        ],
      }),
    );

    const badgeName = getByText(target, "span", "Blanquette de veau");
    expect(
      getByText(badgeName.parentElement as ParentNode, "span", "80"),
    ).toBeTruthy();
  });

  it("preview : le libellé de version complète le titre du badge", () => {
    registerRecipe("recipeA", "Blanquette de veau", "plat", "Camille");
    const { target } = mountCard(
      makeMeal({
        recipes: [makeMealRecipe({ recipeUuid: "recipeA" })],
      }),
    );

    const badgeName = getByText(target, "span", "Blanquette de veau — Camille");
    expect(badgeName).toBeTruthy();
  });

  it("preview sans libellé : titre seul, sans séparateur", () => {
    registerRecipe("recipeA", "Blanquette de veau");
    const { target } = mountCard(
      makeMeal({
        recipes: [makeMealRecipe({ recipeUuid: "recipeA" })],
      }),
    );

    const badgeName = getByText(target, "span", "Blanquette de veau");
    const badgeText = badgeName.parentElement?.textContent;
    expect(badgeText).toBeTruthy();
    expect(badgeText).not.toContain(" — ");
  });

  it("édition : le libellé de version complète le nom de la recette", () => {
    registerRecipe("recipeA", "Blanquette de veau", "plat", "Camille");
    const { target } = mountCard(
      makeMeal({
        recipes: [makeMealRecipe({ recipeUuid: "recipeA" })],
      }),
      { isEditing: true },
    );

    expect(target.textContent).toContain("Blanquette de veau — Camille");
  });

  it("preview sans recette : « Aucune recette »", () => {
    const { target } = mountCard(makeMeal({ recipes: [] }));

    expect(target.textContent).toContain("Aucune recette");
  });
});

describe("EventMealCard — édition", () => {
  it("date déjà utilisée : avertissement affiché", () => {
    const meal = makeMeal();
    const { target } = mountCard(meal, {
      isEditing: true,
      allDates: [meal.date, meal.date],
    });

    expect(target.textContent).toContain("Cette date/heure est déjà utilisée");
  });

  it("recette absente de l'index : « (Recette introuvable) »", () => {
    const { target } = mountCard(
      makeMeal({
        recipes: [makeMealRecipe({ recipeUuid: "recipeGone" })],
      }),
      { isEditing: true },
    );

    expect(target.textContent).toContain("(Recette introuvable)");
  });

  it("Éditer remonte onEditToggle sans muter isEditing", () => {
    const { target, holder, onEditToggle } = mountCard(makeMeal());

    const edit = target.querySelector<HTMLButtonElement>(
      'button[data-action="edit-meal"]',
    );
    if (!edit) throw new Error("Bouton d'édition introuvable");
    edit.click();
    flushSync();

    expect(onEditToggle).toHaveBeenCalledTimes(1);
    // L'état d'édition appartient à la page : la carte ne l'écrit pas.
    expect(holder.isEditing).toBe(false);
  });

  it("valider remonte onEditDone sans muter isEditing", () => {
    const { target, holder, onEditDone } = mountCard(makeMeal(), {
      isEditing: true,
    });

    const finish = target.querySelector<HTMLButtonElement>(
      'button[data-action="finish-meal"]',
    );
    if (!finish) throw new Error("Bouton valider introuvable");
    finish.click();
    flushSync();

    expect(onEditDone).toHaveBeenCalledTimes(1);
    expect(holder.isEditing).toBe(true);
  });

  it("carte disabled : ne replie pas elle-même l'édition (état possédé par la page)", () => {
    const { target, holder } = mountCard(makeMeal(), {
      isEditing: true,
      disabled: true,
    });

    // Le repli subi appartient à la page : la carte ne mute pas sa prop.
    expect(holder.isEditing).toBe(true);
    expect(target.querySelector('[data-meal-editing="true"]')).not.toBeNull();
  });

  it("retirer une recette la sort du repas", () => {
    registerRecipe("recipeA", "Soupe", "entree");
    registerRecipe("recipeB", "Tarte", "dessert");
    const { target, holder } = mountCard(
      makeMeal({
        recipes: [
          makeMealRecipe({ recipeUuid: "recipeA", typeR: "entree" }),
          makeMealRecipe({ recipeUuid: "recipeB", typeR: "dessert" }),
        ],
      }),
      { isEditing: true },
    );

    const removeButtons = target.querySelectorAll<HTMLButtonElement>(
      'button[title="Retirer la recette"]',
    );
    expect(removeButtons).toHaveLength(2);
    removeButtons[0].click();
    flushSync();

    expect(holder.meal.recipes.map((r) => r.recipeUuid)).toEqual(["recipeB"]);
  });

  it("éditer les couverts d'une recette marque ses parts comme propres et écrit la saisie", () => {
    registerRecipe("recipeA", "Blanquette");
    const { target, holder } = mountCard(
      makeMeal({
        guests: 100,
        recipes: [makeMealRecipe({ recipeUuid: "recipeA", plates: 100 })],
      }),
      { isEditing: true },
    );

    buttonByTitle(target, "Éditer les couverts").click();
    flushSync();

    expect(holder.meal.recipes[0].hasOwnPlatesNb).toBe(true);
    const plateInput = target.querySelector<HTMLInputElement>(
      'input[type="number"].text-center',
    );
    if (!plateInput) throw new Error("Saisie des parts introuvable");

    setInputValue(plateInput, "80");
    expect(holder.meal.recipes[0].plates).toBe(80);
  });

  it("revenir au nombre de couverts du repas remet les parts et le drapeau", () => {
    registerRecipe("recipeA", "Blanquette");
    const { target, holder } = mountCard(
      makeMeal({
        guests: 100,
        recipes: [
          makeMealRecipe({
            recipeUuid: "recipeA",
            plates: 80,
            hasOwnPlatesNb: true,
          }),
        ],
      }),
      { isEditing: true },
    );

    buttonByTitle(target, "Éditer les couverts").click();
    flushSync();
    const reset = target.querySelector<HTMLButtonElement>(
      'button[title^="Revenir au nombre de couvert"]',
    );
    if (!reset) throw new Error("Bouton de reset des couverts introuvable");
    reset.click();
    flushSync();

    expect(holder.meal.recipes[0].plates).toBe(100);
    expect(holder.meal.recipes[0].hasOwnPlatesNb).toBe(false);
  });
});

describe("EventMealCard — suppression", () => {
  it("un repas qui porte des recettes demande confirmation", () => {
    registerRecipe("recipeA", "Blanquette");
    const { target, onDelete } = mountCard(
      makeMeal({
        recipes: [makeMealRecipe({ recipeUuid: "recipeA" })],
      }),
      { isEditing: true },
    );

    buttonByTitle(target, "Supprimer").click();
    flushSync();

    expect(target.textContent).toContain("Ce repas contient 1 recette(s)");
    expect(onDelete).not.toHaveBeenCalled();

    getByText(target, "button", "Supprimer").click();
    flushSync();

    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("un repas sans recette se supprime directement, sans modale", () => {
    const { target, onDelete } = mountCard(makeMeal({ recipes: [] }), {
      isEditing: true,
    });

    buttonByTitle(target, "Supprimer").click();
    flushSync();

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(target.textContent).not.toContain("Ce repas contient");
  });
});
