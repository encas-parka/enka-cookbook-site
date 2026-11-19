/**
 * @vitest-environment jsdom
 */

/**
 * EventRecipeCard — la fiche d'une recette dans le contexte d'un repas
 * d'événement (docs/svelte-app-testing.md, D).
 *
 * Seam : vrai composant monté en jsdom sur une fixture de recette minimale
 * (les enfants ingrédients/préparation sont de purs affichages) ; les
 * overrides du repas (`meal`, `mealRecipe`) portent le contexte événement.
 *
 * Contrats épinglés :
 *  - le type affiché est celui du repas quand il existe, sinon celui de la recette
 *  - les couverts sont ceux du repas, à défaut les parts de la recette
 *  - la date et le moment du repas s'affichent quand le repas en porte
 *  - les badges servir chaud/froid et avec/sans cuisson suivent la recette
 *  - le lien du titre porte l'identité complète (texte et aria-label :
 *    titre — libellé)
 *
 * Le compte des couverts est asserté par sa valeur : le libellé du compteur
 * (singulier/pluriel) reste de la présentation.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user0000000001",
    userName: "Test",
    isAuthenticated: true,
    isMobile: false,
  },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import EventRecipeCard from "../EventRecipeCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import type { RecipeForDisplay } from "$lib/types/recipes.types";
import type { EventMeal } from "$lib/types/events";
import {
  extractDate,
  formatDateWdDayMonthShort,
} from "$lib/utils/date-helpers";

function makeRecipe(overrides: Record<string, unknown> = {}): RecipeForDisplay {
  return {
    id: "recipe0000000001",
    title: "Blanquette de veau",
    typeR: "plat",
    categories: [],
    regime: null,
    serveHot: true,
    cuisson: true,
    materiel: [],
    quantite_desc: null,
    plate: 100,
    ingredients: [],
    preparation: "Étape unique.",
    preparation24h: null,
    astuces: [],
    ...overrides,
  } as unknown as RecipeForDisplay;
}

function makeMeal(overrides: Partial<EventMeal> = {}): EventMeal {
  return {
    id: "meal0000000001",
    date: "2026-10-24T20:00:00",
    guests: 80,
    recipes: [],
    ...overrides,
  };
}

function mountCard(props: Record<string, unknown> = {}) {
  return mountSvelte(EventRecipeCard, {
    recipe: makeRecipe(),
    totalGuests: 80,
    ...props,
  });
}

/** Le compteur de couverts de la carte, isolé du reste du texte. */
function plates(target: HTMLElement): string {
  return (
    target.querySelector('[data-count="plates"]')?.textContent?.trim() ?? ""
  );
}

afterEach(() => cleanupSvelte());

describe("EventRecipeCard", () => {
  it("le type du repas prime sur le type de la recette", () => {
    const target = mountCard({
      recipe: makeRecipe({ typeR: "dessert" }),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "entree",
      },
    });

    expect(target.textContent).toContain("Entrée");
    expect(target.textContent).not.toContain("Dessert");
  });

  it("sans override de repas : le type de la recette s'affiche", () => {
    const target = mountCard({ recipe: makeRecipe({ typeR: "dessert" }) });

    expect(target.textContent).toContain("Dessert");
  });

  it("les couverts viennent du repas quand il en porte", () => {
    const target = mountCard({
      meal: makeMeal(),
      mealRecipe: { recipeUuid: "recipe0000000001", plates: 80, typeR: "plat" },
    });

    expect(plates(target)).toMatch(/\b80\b/);
  });

  it("à défaut, les parts de la recette servent de couverts", () => {
    const target = mountCard({ recipe: makeRecipe({ plate: 100 }) });

    expect(plates(target)).toMatch(/\b100\b/);
  });

  it("la date et le moment du repas s'affichent", () => {
    const date = "2026-10-24T20:00:00";
    const target = mountCard({ meal: makeMeal({ date }) });

    expect(target.textContent).toContain(
      formatDateWdDayMonthShort(extractDate(date)),
    );
    expect(target.textContent).toContain("Soir");
  });

  it("sans repas daté : aucune date affichée", () => {
    const target = mountCard({ meal: makeMeal({ date: "" }) });

    expect(target.textContent).not.toContain("Soir");
  });

  it("les badges servir et cuisson suivent la recette", () => {
    const target = mountCard({
      recipe: makeRecipe({ serveHot: false, cuisson: false }),
    });

    expect(target.textContent).toContain("Servir Froid");
    expect(target.textContent).toContain("Sans Cuisson");
    expect(target.textContent).not.toContain("Servir Chaud");
  });

  it("le titre ouvre la fiche et l'édition garde le contexte de l'événement", () => {
    const target = mountCard({ eventId: "event0000000001", canEdit: true });

    const titleLink = target.querySelector<HTMLAnchorElement>(
      'a[aria-label="Ouvrir la recette Blanquette de veau"]',
    );
    expect(titleLink?.getAttribute("href")).toBe(
      "/recipe/recipe0000000001?event=event0000000001",
    );

    const editLink = target.querySelector<HTMLAnchorElement>(
      'a[aria-label="Modifier la recette"]',
    );
    expect(editLink?.getAttribute("href")).toBe(
      "/recipe/recipe0000000001/edit?event=event0000000001",
    );
  });

  it("le libellé de version complète le titre du lien et son nom accessible", () => {
    const target = mountCard({
      recipe: makeRecipe({ versionLabel: "v2 - Camille" }),
    });

    expect(target.textContent).toContain("Blanquette de veau — v2 - Camille");

    const titleLink = target.querySelector<HTMLAnchorElement>(
      'a[aria-label="Ouvrir la recette Blanquette de veau — v2 - Camille"]',
    );
    expect(titleLink).not.toBeNull();
  });

  it("sans libellé : le titre reste seul, sans séparateur", () => {
    const target = mountCard({ recipe: makeRecipe({ versionLabel: "" }) });

    const titleLink = target.querySelector<HTMLAnchorElement>(
      'a[aria-label="Ouvrir la recette Blanquette de veau"]',
    );
    expect(titleLink?.textContent?.trim()).toBe("Blanquette de veau");
  });

  it("sans droit d'édition, la carte propose une version pour l'événement", () => {
    const onForkRequest = vi.fn();
    const target = mountCard({
      eventId: "event0000000001",
      canEdit: false,
      onForkRequest,
    });

    expect(
      target.querySelector('a[aria-label="Modifier la recette"]'),
    ).toBeNull();

    const forkButton = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Créer une version pour cet événement"]',
    );
    if (!forkButton) throw new Error("Action de version introuvable");
    forkButton.click();
    flushSync();

    expect(onForkRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "recipe0000000001" }),
    );
  });
});
