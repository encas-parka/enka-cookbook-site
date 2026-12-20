/**
 * @vitest-environment happy-dom
 */

/**
 * EventRecipeCard — la fiche d'une recette dans le contexte d'un repas
 * d'événement (docs/svelte-app-testing.md, D).
 *
 * Seam : vrai composant monté en happy-dom sur une fixture de recette minimale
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
 *  - le footer porte l'auteur, la dernière modification, le décompte des
 *    variantes, l'accès à la fiche et l'action d'édition/version
 *  - le décompte de variantes est lu dans l'index et remonte au clic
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

const recipesStoreMock = vi.hoisted(() => ({
  recipesIndex: [] as unknown[],
}));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
}));

vi.mock("$lib/utils/share-utils", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/utils/share-utils")>();
  return { ...actual, shareOrDownload: vi.fn() };
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import EventRecipeCard from "../EventRecipeCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import type {
  RecipeForDisplay,
  RecipeIngredient,
} from "$lib/types/recipes.types";
import type { EventMeal } from "$lib/types/events";
import { makeRecipeIndexEntry } from "$lib/stores/__tests__/harness/fixtures";
import { shareOrDownload } from "$lib/utils/share-utils";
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

function ingLine(ref: string, name: string): RecipeIngredient {
  return {
    ref,
    name,
    originalQuantity: 50,
    originalUnit: "gr.",
    normalizedQuantity: 50,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "autres",
  };
}

const MARGARINE = ingLine("margarine", "Margarine");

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

/** Le footer de la carte, isolé du reste du document. */
function footer(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="event-recipe-footer"]');
}

/** Le menu burger du footer (surface mobile). */
function footerMenu(target: HTMLElement): HTMLDetailsElement | null {
  return footer(target)?.querySelector<HTMLDetailsElement>("details") ?? null;
}

/** Action de la barre plate du footer, hors menu burger. */
function flatAction<T extends Element>(
  target: HTMLElement,
  selector: string,
): T | null {
  const root = footer(target);
  if (!root) return null;
  return (
    [...root.querySelectorAll<T>(selector)].find(
      (el) => !el.closest("details"),
    ) ?? null
  );
}

/** Entrée du menu burger du footer. */
function menuAction<T extends Element>(
  target: HTMLElement,
  selector: string,
): T | null {
  return footerMenu(target)?.querySelector<T>(selector) ?? null;
}

function openFooterMenu(target: HTMLElement): HTMLDetailsElement {
  const details = footerMenu(target);
  if (!details) throw new Error("Menu du footer introuvable");
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
  return details;
}

afterEach(() => {
  recipesStoreMock.recipesIndex = [];
  vi.mocked(shareOrDownload).mockClear();
  cleanupSvelte();
});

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

  it("le matériel affiche le nom courant du catalogue, pas l'instantané", () => {
    const target = mountCard({
      recipe: makeRecipe({
        materiel: [{ ref: "gamelle", name: "Marmite" }],
      }),
    });

    expect(target.textContent).toContain("Gamelle");
    expect(target.textContent).not.toContain("Marmite");
  });

  it("le titre ouvre la fiche et l'édition garde le contexte de l'événement", () => {
    const target = mountCard({ eventId: "event0000000001", canEdit: true });

    const titleLink = target.querySelector<HTMLAnchorElement>(
      'a[aria-label="Ouvrir la recette Blanquette de veau"]',
    );
    expect(titleLink?.getAttribute("href")).toBe(
      "/recipe/recipe0000000001?event=event0000000001",
    );

    for (const editLink of [
      flatAction<HTMLAnchorElement>(
        target,
        'a[aria-label="Modifier la recette"]',
      ),
      menuAction<HTMLAnchorElement>(
        target,
        'a[aria-label="Modifier la recette"]',
      ),
    ]) {
      expect(editLink?.getAttribute("href")).toBe(
        "/recipe/recipe0000000001/edit?event=event0000000001",
      );
    }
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

    for (const forkButton of [
      flatAction<HTMLButtonElement>(
        target,
        'button[aria-label="Créer une version pour cet événement"]',
      ),
      menuAction<HTMLButtonElement>(
        target,
        'button[aria-label="Créer une version pour cet événement"]',
      ),
    ]) {
      if (!forkButton) throw new Error("Action de version introuvable");
      forkButton.click();
      flushSync();
    }

    expect(onForkRequest).toHaveBeenCalledTimes(2);
    expect(onForkRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "recipe0000000001" }),
    );
  });

  it("le footer porte l'auteur et la dernière modification", () => {
    const updated = "2026-06-08 10:00:00.000Z";
    const target = mountCard({
      recipe: makeRecipe({ auteur: "Camille", updated }),
    });

    const author = footer(target)?.querySelector('[data-role="recipe-author"]');
    expect(author?.textContent).toContain("Camille");

    const time = footer(target)?.querySelector("time");
    expect(time?.getAttribute("datetime")).toBe(updated);
    expect(time?.textContent).toContain("Modifiée");
  });

  it("sans auteur ni date, le footer garde les actions", () => {
    const target = mountCard({
      canEdit: true,
      recipe: makeRecipe({ auteur: null }),
    });

    expect(
      footer(target)?.querySelector('[data-role="recipe-author"]'),
    ).toBeNull();
    expect(footer(target)?.querySelector("time")).toBeNull();
    expect(
      flatAction(target, 'a[aria-label="Modifier la recette"]'),
    ).not.toBeNull();
    expect(
      menuAction(target, 'a[aria-label="Modifier la recette"]'),
    ).not.toBeNull();
  });

  it("l'action d'édition vit dans le footer", () => {
    const target = mountCard({ canEdit: true });

    expect(
      flatAction(target, 'a[aria-label="Modifier la recette"]'),
    ).not.toBeNull();
    expect(
      menuAction(target, 'a[aria-label="Modifier la recette"]'),
    ).not.toBeNull();
    for (const editLink of target.querySelectorAll(
      'a[aria-label="Modifier la recette"]',
    )) {
      expect(footer(target)?.contains(editLink)).toBe(true);
    }
  });

  it("le bouton fiche ouvre la recette en gardant le contexte de l'événement", () => {
    const target = mountCard({ eventId: "event0000000001" });

    for (const link of [
      flatAction<HTMLAnchorElement>(
        target,
        'a[aria-label="Ouvrir la fiche de Blanquette de veau"]',
      ),
      menuAction<HTMLAnchorElement>(
        target,
        'a[aria-label="Ouvrir la fiche de Blanquette de veau"]',
      ),
    ]) {
      expect(link?.getAttribute("href")).toBe(
        "/recipe/recipe0000000001?event=event0000000001",
      );
    }
  });

  it("le décompte de variantes remonte au clic", () => {
    recipesStoreMock.recipesIndex = [
      makeRecipeIndexEntry({
        id: "recipe0000000001",
        title: "Blanquette de veau",
      }),
      makeRecipeIndexEntry({
        id: "recipe0000000002",
        title: "Blanquette — v2",
        rootRecipeId: "recipe0000000001",
      }),
    ];
    const onVariantsRequest = vi.fn();
    const target = mountCard({ onVariantsRequest });

    const button = flatAction<HTMLButtonElement>(
      target,
      '[data-role="variants-button"]',
    );
    expect(button?.dataset.variantCount).toBe("1");

    button?.click();
    flushSync();

    expect(onVariantsRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "recipe0000000001" }),
    );
  });

  it("sans variante connue, aucun bouton de variantes", () => {
    const target = mountCard();

    expect(target.querySelector('[data-role="variants-button"]')).toBeNull();
  });

  it("lignes effectives : remplaçante surlignée en place, écartée absente, bandeau visible", () => {
    const target = mountCard({
      recipe: makeRecipe({
        ingredients: [ingLine("beurre", "Beurre"), ingLine("farine", "Farine")],
      }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
        adjustments: [
          { ref: "beurre", mode: "substituted", replacement: MARGARINE },
          { ref: "farine", mode: "omitted" },
        ],
      },
    });

    expect(target.textContent).toContain("Margarine");
    expect(target.textContent).not.toContain("Farine");

    const highlighted = target.querySelector('[data-highlighted="true"]');
    expect(highlighted?.textContent).toContain("Margarine");

    expect(
      target.querySelector('[data-role="adjustments-banner"]'),
    ).not.toBeNull();
  });

  it("sans ajustement : lignes sources telles quelles, aucun bandeau", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
      },
    });

    expect(target.textContent).toContain("Beurre");
    expect(target.querySelector('[data-highlighted="true"]')).toBeNull();
    expect(target.querySelector('[data-role="adjustments-banner"]')).toBeNull();
  });

  it("orphelin seul : ajustement inerte, aucun bandeau", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
        adjustments: [{ ref: "sucre", mode: "omitted" }],
      },
    });

    expect(target.textContent).toContain("Beurre");
    expect(target.querySelector('[data-role="adjustments-banner"]')).toBeNull();
  });

  it("fusion aux courses : mention lecture seule et ligne source signalée, sans toucher aux lignes", () => {
    const target = mountCard({
      recipe: makeRecipe({
        ingredients: [
          ingLine("beurre", "Beurre"),
          ingLine("beurre", "Beurre"),
          ingLine("farine", "Farine"),
        ],
      }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
      },
      mergedTargetsByRef: new Map([["beurre", "Margarine"]]),
    });

    // La ligne source reste affichée telle quelle ; la substitution est
    // seulement signalée, une fois par ref même si la ligne est doublée.
    expect(target.textContent).toContain("Beurre");
    const note = target.querySelector('[data-role="merged-ingredients-note"]');
    expect(note?.textContent).toContain("Beurre");
    expect(note?.textContent).toContain("Margarine");
    expect(note?.querySelectorAll("li")).toHaveLength(1);

    expect(target.querySelector('[data-merged="true"]')?.textContent).toContain(
      "Remplacé aux courses.",
    );
    expect(target.querySelector('[data-highlighted="true"]')).toBeNull();
    expect(target.querySelector('[data-role="adjustments-banner"]')).toBeNull();
  });

  it("fusion aux courses : un ajustement manuel sur la ligne prime, aucune mention merge", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
        adjustments: [
          { ref: "beurre", mode: "substituted", replacement: MARGARINE },
        ],
      },
      mergedTargetsByRef: new Map([["beurre", "Margarine"]]),
    });

    expect(
      target.querySelector('[data-role="merged-ingredients-note"]'),
    ).toBeNull();
    expect(target.querySelector('[data-merged="true"]')).toBeNull();
    expect(
      target.querySelector('[data-highlighted="true"]')?.textContent,
    ).toContain("Margarine");
  });

  it("fusion aux courses : ligne écartée à la main, aucune mention", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
        adjustments: [{ ref: "beurre", mode: "omitted" }],
      },
      mergedTargetsByRef: new Map([["beurre", "Margarine"]]),
    });

    expect(target.textContent).not.toContain("Beurre");
    expect(
      target.querySelector('[data-role="merged-ingredients-note"]'),
    ).toBeNull();
  });

  it("sans fusion connue : aucune mention ni signal merge", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
      },
    });

    expect(
      target.querySelector('[data-role="merged-ingredients-note"]'),
    ).toBeNull();
    expect(target.querySelector('[data-merged="true"]')).toBeNull();
  });

  it("bouton ajuster : badge des ajustements actifs exact, clic remonte l'occurrence", () => {
    const onAdjustRequest = vi.fn();
    const meal = makeMeal();
    const mealRecipe = {
      recipeUuid: "recipe0000000001",
      plates: 80,
      typeR: "plat",
      adjustments: [
        { ref: "beurre", mode: "substituted", replacement: MARGARINE },
        { ref: "farine", mode: "omitted" },
        { ref: "sucre", mode: "omitted" },
      ],
    };
    const target = mountCard({
      recipe: makeRecipe({
        ingredients: [ingLine("beurre", "Beurre"), ingLine("farine", "Farine")],
      }),
      meal,
      mealRecipe,
      canAdjust: true,
      onAdjustRequest,
    });

    const button = flatAction<HTMLButtonElement>(
      target,
      '[data-role="adjust-button"]',
    );
    expect(button).not.toBeNull();
    // 2 ajustements actifs (substitution + omission), l'orphelin exclu.
    expect(button?.dataset.adjustCount).toBe("2");
    expect(footer(target)?.contains(button as Node)).toBe(true);

    button?.click();
    flushSync();

    expect(onAdjustRequest).toHaveBeenCalledTimes(1);
    const [recipeArg, mealArg, mealRecipeArg] = onAdjustRequest.mock
      .calls[0] as [unknown, unknown, unknown];
    expect(recipeArg).toEqual(
      expect.objectContaining({ id: "recipe0000000001" }),
    );
    expect(mealArg).toBe(meal);
    expect(mealRecipeArg).toBe(mealRecipe);
  });

  it("éditeur d'event sans ajustement : bouton présent, aucun badge", () => {
    const target = mountCard({
      recipe: makeRecipe({ ingredients: [ingLine("beurre", "Beurre")] }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
      },
      canAdjust: true,
      onAdjustRequest: vi.fn(),
    });

    const button = flatAction(target, '[data-role="adjust-button"]');
    expect(button).not.toBeNull();
    expect(button?.getAttribute("data-adjust-count")).toBe("0");
    expect(target.querySelector('[data-count="adjustments"]')).toBeNull();
  });

  it("sans droit d'ajustement : aucun bouton, lignes effectives et bandeau restent", () => {
    const target = mountCard({
      recipe: makeRecipe({
        ingredients: [ingLine("beurre", "Beurre"), ingLine("farine", "Farine")],
      }),
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
        adjustments: [
          { ref: "beurre", mode: "substituted", replacement: MARGARINE },
          { ref: "farine", mode: "omitted" },
        ],
      },
      canAdjust: false,
      onAdjustRequest: vi.fn(),
    });

    expect(target.querySelector('[data-role="adjust-button"]')).toBeNull();
    expect(target.textContent).toContain("Margarine");
    expect(target.textContent).not.toContain("Farine");
    expect(
      target.querySelector('[data-role="adjustments-banner"]'),
    ).not.toBeNull();
  });

  it("le burger du footer porte chaque action avec un libellé explicite", () => {
    recipesStoreMock.recipesIndex = [
      makeRecipeIndexEntry({
        id: "recipe0000000001",
        title: "Blanquette de veau",
      }),
      makeRecipeIndexEntry({
        id: "recipe0000000002",
        title: "Blanquette — v2",
        rootRecipeId: "recipe0000000001",
      }),
    ];
    const target = mountCard({
      canEdit: true,
      canAdjust: true,
      meal: makeMeal(),
      mealRecipe: {
        recipeUuid: "recipe0000000001",
        plates: 80,
        typeR: "plat",
      },
      onAdjustRequest: vi.fn(),
    });

    const details = footerMenu(target);
    expect(details?.querySelector("summary")?.getAttribute("aria-label")).toBe(
      "Plus d'actions",
    );

    const labels = [
      ...(details?.querySelectorAll<HTMLElement>("li > a, li > button") ?? []),
    ].map((entry) => entry.textContent?.replace(/\s+/g, " ").trim());

    expect(labels).toHaveLength(5);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Voir les variantes (1)",
        "Ouvrir la fiche",
        "Exporter en Markdown",
        "Modifier la recette",
        "Ajuster les ingrédients",
      ]),
    );
  });

  it("exporter depuis le footer sérialise l'occurrence ajustée et la partage", () => {
    const meal = makeMeal();
    const mealRecipe = {
      recipeUuid: "recipe0000000001",
      plates: 80,
      typeR: "plat",
      adjustments: [
        { ref: "beurre", mode: "substituted", replacement: MARGARINE },
        { ref: "farine", mode: "omitted" },
      ],
    };
    const target = mountCard({
      recipe: makeRecipe({
        versionLabel: "v2 - Camille",
        ingredients: [ingLine("beurre", "Beurre"), ingLine("farine", "Farine")],
      }),
      meal,
      mealRecipe,
    });

    const flatButton = flatAction<HTMLButtonElement>(
      target,
      '[data-role="export-button"]',
    );
    if (!flatButton) throw new Error("Action d'export introuvable");
    flatButton.click();
    flushSync();

    expect(shareOrDownload).toHaveBeenCalledTimes(1);
    const [markdown, filename] = vi.mocked(shareOrDownload).mock.calls[0] as [
      string,
      string,
    ];
    expect(filename).toBe("blanquette-de-veau-v2-camille.md");
    expect(markdown).toContain("# Blanquette de veau — v2 - Camille");
    expect(markdown).toContain("- **Couverts** : 80");
    expect(markdown).toContain("- Margarine : 40 gr.");
    expect(markdown).not.toContain("Beurre");
    expect(markdown).not.toContain("Farine");

    const details = openFooterMenu(target);
    menuAction<HTMLButtonElement>(
      target,
      '[data-role="export-button"]',
    )?.click();
    flushSync();

    expect(shareOrDownload).toHaveBeenCalledTimes(2);
    expect(shareOrDownload).toHaveBeenLastCalledWith(markdown, filename);
    expect(details.open).toBe(false);
  });

  it("un choix du burger exécute son action puis referme le menu", () => {
    recipesStoreMock.recipesIndex = [
      makeRecipeIndexEntry({
        id: "recipe0000000001",
        title: "Blanquette de veau",
      }),
      makeRecipeIndexEntry({
        id: "recipe0000000002",
        title: "Blanquette — v2",
        rootRecipeId: "recipe0000000001",
      }),
    ];
    const onVariantsRequest = vi.fn();
    const onAdjustRequest = vi.fn();
    const meal = makeMeal();
    const mealRecipe = {
      recipeUuid: "recipe0000000001",
      plates: 80,
      typeR: "plat",
    };
    const target = mountCard({
      meal,
      mealRecipe,
      canAdjust: true,
      onVariantsRequest,
      onAdjustRequest,
    });

    const details = openFooterMenu(target);
    menuAction<HTMLButtonElement>(
      target,
      '[data-role="variants-button"]',
    )?.click();
    flushSync();

    expect(onVariantsRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "recipe0000000001" }),
    );
    expect(details.open).toBe(false);

    openFooterMenu(target);
    menuAction<HTMLButtonElement>(
      target,
      '[data-role="adjust-button"]',
    )?.click();
    flushSync();

    expect(onAdjustRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "recipe0000000001" }),
      meal,
      mealRecipe,
    );
    expect(details.open).toBe(false);
  });
});
