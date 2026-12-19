/**
 * event-recipes-markdown — sélection et document Markdown des recettes d'un
 * événement.
 *
 * Contrat : la sélection reprend le périmètre filtré de l'écran (repas, recette
 * ou ingrédient) ; le document groupe les occurrences par repas, avec un titre
 * par repas et une section par occurrence portant ses couverts et ses
 * ingrédients effectifs.
 */

import { describe, expect, it } from "vitest";
import type { RecipeForDisplay } from "$lib/types/recipes.types";
import type { EventMeal } from "$lib/types/events";
import {
  exportEventRecipesToMarkdown,
  selectEventRecipeExportMeals,
} from "../event-recipes-markdown";
import { formatDateWdDayMonth } from "../date-helpers";

function ingLine(ref: string, name: string) {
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

function makeRecipe(
  id: string,
  title: string,
  ingredientName: string,
): RecipeForDisplay {
  return {
    id,
    title,
    description: null,
    plate: 4,
    quantite_desc: null,
    regime: null,
    categories: null,
    ingredients: [ingLine(ingredientName.toLowerCase(), ingredientName)],
    preparation: "Étape unique.",
    preparation24h: null,
  } as unknown as RecipeForDisplay;
}

function occurrence(recipeUuid: string, plates: number) {
  return {
    recipeUuid,
    plates,
    typeR: "plat" as const,
  };
}

const RECIPES = [
  makeRecipe("recipe-a", "Soupe de tomate", "Tomate"),
  makeRecipe("recipe-b", "Fondue", "Fromage"),
] as const;

const MEALS: EventMeal[] = [
  {
    id: "meal-1",
    date: "2026-06-15T12:00:00",
    guests: 4,
    recipes: [occurrence("recipe-a", 4), occurrence("recipe-b", 2)],
  },
  {
    id: "meal-2",
    date: "2026-06-16T20:00:00",
    guests: 2,
    recipes: [occurrence("recipe-a", 2)],
  },
  {
    id: "meal-undated",
    date: "",
    guests: 3,
    recipes: [occurrence("recipe-a", 1)],
  },
];

function sectionMealIds(
  sections: ReturnType<typeof selectEventRecipeExportMeals>,
) {
  return sections.map((section) => section.meal.id ?? "");
}

function sectionRecipeUuids(
  sections: ReturnType<typeof selectEventRecipeExportMeals>,
) {
  return sections.map((section) =>
    section.recipes.map((item) => item.mealRecipe.recipeUuid),
  );
}

describe("selectEventRecipeExportMeals", () => {
  it("sans filtre : repas datés dans l'ordre, occurrences complètes, mise de côté exclue", () => {
    const sections = selectEventRecipeExportMeals(MEALS, RECIPES);

    expect(sectionMealIds(sections)).toEqual(["meal-1", "meal-2"]);
    expect(sectionRecipeUuids(sections)).toEqual([
      ["recipe-a", "recipe-b"],
      ["recipe-a"],
    ]);
  });

  it("filtre de repas : date seule, datetime exacte ou mise de côté", () => {
    expect(
      sectionMealIds(
        selectEventRecipeExportMeals(MEALS, RECIPES, {
          mealDate: "2026-06-16",
        }),
      ),
    ).toEqual(["meal-2"]);

    expect(
      sectionMealIds(
        selectEventRecipeExportMeals(MEALS, RECIPES, {
          mealDate: "2026-06-15T12:00:00",
        }),
      ),
    ).toEqual(["meal-1"]);

    expect(
      sectionMealIds(
        selectEventRecipeExportMeals(MEALS, RECIPES, {
          mealDate: "undated",
        }),
      ),
    ).toEqual(["meal-undated"]);
  });

  it("filtre de recette : ne garde que l'occurrence demandée dans chaque repas", () => {
    const sections = selectEventRecipeExportMeals(MEALS, RECIPES, {
      recipeUuid: "recipe-b",
    });

    expect(sectionMealIds(sections)).toEqual(["meal-1"]);
    expect(sectionRecipeUuids(sections)).toEqual([["recipe-b"]]);
  });

  it("filtre ingrédient : recettes qui contiennent l'ingrédient et leurs occurrences, repas non datés inclus", () => {
    const sections = selectEventRecipeExportMeals(MEALS, RECIPES, {
      ingredient: "TOMATE",
    });

    expect(sectionMealIds(sections)).toEqual([
      "meal-1",
      "meal-2",
      "meal-undated",
    ]);
    expect(sectionRecipeUuids(sections)).toEqual([
      ["recipe-a"],
      ["recipe-a"],
      ["recipe-a"],
    ]);
  });

  it("ignore les occurrences dont la recette n'est pas chargée", () => {
    const meals: EventMeal[] = [
      {
        id: "meal-1",
        date: "2026-06-15T12:00:00",
        guests: 4,
        recipes: [occurrence("recipe-missing", 4)],
      },
    ];

    expect(selectEventRecipeExportMeals(meals, RECIPES)).toEqual([]);
  });
});

describe("exportEventRecipesToMarkdown", () => {
  it("compose un document groupé par repas avec les occurrences effectives", () => {
    const meal = MEALS[0]!;
    const sections = selectEventRecipeExportMeals(MEALS, RECIPES, {
      mealDate: "2026-06-15",
    });
    const target = {
      ...sections[0]!,
      recipes: [
        sections[0]!.recipes[0]!,
        {
          ...sections[0]!.recipes[1]!,
          mealRecipe: {
            ...sections[0]!.recipes[1]!.mealRecipe,
            adjustments: [
              {
                ref: "fromage",
                mode: "substituted" as const,
                replacement: ingLine("chevre", "Chèvre"),
              },
            ],
          },
        },
      ],
    };

    const md = exportEventRecipesToMarkdown("Fête du village", [target]);

    expect(md.startsWith("---\n# Fête du village — Recettes")).toBe(true);
    expect(md).toContain(
      `## ${formatDateWdDayMonth(meal.date)} — Midi (4 couverts)`,
    );
    expect(md).toContain("### Soupe de tomate");
    expect(md).toContain("### Fondue");
    expect(md).toContain("#### Ingrédients");
    expect(md).toContain("- **Couverts** : 4");
    expect(md).toContain("- Chèvre : 25 gr.");
    expect(md).not.toContain("Fromage");
  });

  it("titre la mise de côté et garde le même intitulé de section", () => {
    const sections = selectEventRecipeExportMeals(MEALS, RECIPES, {
      mealDate: "undated",
    });

    const md = exportEventRecipesToMarkdown("Fête du village", sections);

    expect(md).toContain("## Mise de côté (3 couverts)");
    expect(md).toContain("### Soupe de tomate");
    expect(md).toContain("- **Couverts** : 1");
  });

  it("rend un document minimal quand aucune recette n'est à exporter", () => {
    const md = exportEventRecipesToMarkdown("Fête du village", []);

    expect(md).toBe("---\n# Fête du village — Recettes\n\n_Aucune recette._");
  });
});
