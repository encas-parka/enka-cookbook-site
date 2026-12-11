import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  buildRawProductBase,
  applyNeedToBase,
  createEnrichedProductsFromEvent,
} from "../productEnrichment";
import { RECIPE_DISPLAY_NAME_SEPARATOR } from "$lib/recipes/recipe-version-label";
import type {
  EnrichedProduct,
  NumericQuantity,
  ByDateEntry,
} from "$lib/types/store.types";
import type { ParsedNeed } from "../product-need-serializer";
import type {
  EnrichedEvent,
  MealIngredientAdjustment,
} from "$lib/types/events";
import type {
  RecipeForDisplay,
  RecipeIngredient,
} from "$lib/types/recipes.types";

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    // Porte réelle de createEnrichedProductsFromEvent : la résolution des
    // recettes passe par le pré-chargement bulk.
    getRecipesByUuidsBulk: vi.fn(async (uuids: string[]) => {
      const fixtures = (globalThis as any).__productEnrichmentFixtures;
      if (!fixtures) {
        throw new Error(
          "productEnrichment.test : fixtures non semées sur globalThis.__productEnrichmentFixtures",
        );
      }
      const { recipesByUuid } = fixtures;
      return new Map(
        [...uuids].flatMap((u) => {
          const r = recipesByUuid.get(u);
          return r ? [[u, r] as const] : [];
        }),
      );
    }),
  },
}));

vi.mock("$lib/services/toast.service.svelte", () => ({
  toastService: { track: vi.fn() },
}));

function makeRawProduct(overrides?: Partial<any>): any {
  return {
    id: "raw-product-001",
    created: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    productName: "Beurre doux",
    ingredientRef: "hugo-beurre-001",
    productType: "cremerie",
    status: "active",
    who: ["Alice", "Bob"],
    store: JSON.stringify({ storeName: "Carrefour", storeComment: "Bio" }),
    stockReel: null,
    previousNames: null,
    isMerged: false,
    mergedFrom: null,
    mergeDate: null,
    mergeReason: null,
    mergedInto: null,
    totalNeededOverride: null,
    updatedBy: null,
    isSynced: true,
    mainId: "event-001",
    specs: null,
    purchases: [],
    ...overrides,
  };
}

describe("buildRawProductBase", () => {
  describe("cas raw seul (produit Appwrite sans besoin Hugo)", () => {
    it("copie les métadonnées Appwrite brutes", () => {
      const raw = makeRawProduct();
      const result = buildRawProductBase(raw);

      expect(result.id).toBe("raw-product-001");
      expect(result.productName).toBe("Beurre doux");
      expect(result.ingredientRef).toBe("hugo-beurre-001");
      expect(result.status).toBe("active");
      expect(result.isSynced).toBe(true);
      expect(result.mainId).toBe("event-001");
    });

    it("utilise le productType du raw", () => {
      const raw = makeRawProduct({ productType: "boucherie" });
      const result = buildRawProductBase(raw);

      expect(result.productType).toBe("boucherie");
    });

    it("fallback productType à 'none' si null", () => {
      const raw = makeRawProduct({ productType: null });
      const result = buildRawProductBase(raw);

      expect(result.productType).toBe("none");
    });

    it("pars et normalise le stock (kg → gr.)", () => {
      const raw = makeRawProduct({
        stockReel: JSON.stringify({
          quantity: "2",
          unit: "kg",
          notes: "",
          dateTime: "",
        }),
      });
      const result = buildRawProductBase(raw);

      expect(result.stockParsed).not.toBeNull();
      expect(result.stockParsed!.quantity).toBe(2000);
      expect(result.stockParsed!.unit).toBe("gr.");
    });

    it("pars le store JSON en storeInfo", () => {
      const raw = makeRawProduct();
      const result = buildRawProductBase(raw);

      expect(result.storeInfo).toEqual({
        storeName: "Carrefour",
        storeComment: "Bio",
      });
    });

    it("storeInfo est null si store est vide", () => {
      const raw = makeRawProduct({ store: "" });
      const result = buildRawProductBase(raw);

      expect(result.storeInfo).toBeNull();
    });

    it("stockParsed est null si stockReel est null", () => {
      const raw = makeRawProduct({ stockReel: null });
      const result = buildRawProductBase(raw);

      expect(result.stockParsed).toBeNull();
    });

    it("pF/pS par défaut à false si pas de specs", () => {
      const raw = makeRawProduct({ specs: null });
      const result = buildRawProductBase(raw);

      expect(result.pF).toBe(false);
      expect(result.pS).toBe(false);
    });

    it("pF/pS extraits des specs si présentes", () => {
      const raw = makeRawProduct({
        specs: JSON.stringify({
          pF: true,
          pS: false,
          quantity: { q: 500, u: "gr." },
        }),
      });
      const result = buildRawProductBase(raw);

      expect(result.pF).toBe(true);
      expect(result.pS).toBe(false);
    });

    it("totalNeededArray vient de specs.quantity pour un produit manuel", () => {
      const raw = makeRawProduct({
        specs: JSON.stringify({ quantity: { q: 500, u: "gr." } }),
      });
      const result = buildRawProductBase(raw);

      expect(result.totalNeededArray).toEqual([{ q: 500, u: "gr." }]);
    });

    it("totalNeededArray est vide si pas de specs.quantity", () => {
      const raw = makeRawProduct({ specs: null });
      const result = buildRawProductBase(raw);

      expect(result.totalNeededArray).toEqual([]);
    });

    it("nbRecipes et totalAssiettes sont 0", () => {
      const raw = makeRawProduct();
      const result = buildRawProductBase(raw);

      expect(result.nbRecipes).toBe(0);
      expect(result.totalAssiettes).toBe(0);
    });

    it("byDate est vide {}", () => {
      const raw = makeRawProduct();
      const result = buildRawProductBase(raw);

      expect(result.byDate).toEqual({});
    });

    it("dateDisplayInfo est vide {}", () => {
      const raw = makeRawProduct();
      const result = buildRawProductBase(raw);

      expect(result.dateDisplayInfo).toEqual({});
    });

    it("filtre les purchases avec status 'deleted'", () => {
      const raw = makeRawProduct({
        purchases: [
          {
            id: "p1",
            quantity: 2,
            unit: "kg",
            status: "ordered",
            products: ["raw-product-001"],
          },
          {
            id: "p2",
            quantity: 1,
            unit: "kg",
            status: "deleted",
            products: ["raw-product-001"],
          },
          {
            id: "p3",
            quantity: 500,
            unit: "gr.",
            status: "delivered",
            products: ["raw-product-001"],
          },
        ],
      });
      const result = buildRawProductBase(raw);

      expect(result.purchases).toHaveLength(3);
      expect(result.totalPurchasesArray).toEqual([
        { q: 2, u: "kg" },
        { q: 500, u: "gr." },
      ]);
    });

    it("totalPurchasesArray est vide si pas de purchases", () => {
      const raw = makeRawProduct({ purchases: [] });
      const result = buildRawProductBase(raw);

      expect(result.totalPurchasesArray).toEqual([]);
    });
  });

  describe("override manuel", () => {
    it("totalNeededOverrideParsed est parsé depuis totalNeededOverride", () => {
      const override = {
        totalOverride: { q: 1000, u: "gr." },
        comment: "Test override",
        totalComputedWhenOverride: [{ q: 500, u: "gr." }],
        platesNbWhenOverride: 10,
        recipesNbWhenOverride: 2,
      };
      const raw = makeRawProduct({
        totalNeededOverride: JSON.stringify(override),
      });
      const result = buildRawProductBase(raw);

      expect(result.totalNeededOverrideParsed).not.toBeNull();
      expect(result.totalNeededOverrideParsed!.totalOverride).toEqual({
        q: 1000,
        u: "gr.",
      });
    });

    it("missingQuantityArray utilise l'override comme besoin effectif", () => {
      const override = {
        totalOverride: { q: 1000, u: "gr." },
        comment: "Test",
        totalComputedWhenOverride: [{ q: 500, u: "gr." }],
        platesNbWhenOverride: 10,
        recipesNbWhenOverride: 2,
      };
      const raw = makeRawProduct({
        totalNeededOverride: JSON.stringify(override),
        purchases: [
          {
            id: "p1",
            quantity: 300,
            unit: "gr.",
            status: "ordered",
            products: ["raw-product-001"],
          },
        ],
      });
      const result = buildRawProductBase(raw);

      expect(result.missingQuantityArray).toEqual([{ q: 700, u: "gr." }]);
    });

    it("totalNeededOverrideParsed est null si pas d'override", () => {
      const raw = makeRawProduct({ totalNeededOverride: null });
      const result = buildRawProductBase(raw);

      expect(result.totalNeededOverrideParsed).toBeNull();
    });
  });

  describe("champs calculés de display", () => {
    it("displayTotalNeeded formate totalNeededArray", () => {
      const raw = makeRawProduct({
        specs: JSON.stringify({ quantity: { q: 1500, u: "gr." } }),
      });
      const result = buildRawProductBase(raw);

      expect(result.displayTotalNeeded).toBeTruthy();
      expect(result.displayTotalNeeded).toContain("1.5 kg");
    });

    it("displayMissingQuantity affiche le manquant", () => {
      const raw = makeRawProduct({
        specs: JSON.stringify({ quantity: { q: 1000, u: "gr." } }),
        purchases: [
          {
            id: "p1",
            quantity: 300,
            unit: "gr.",
            status: "ordered",
            products: ["raw-product-001"],
          },
        ],
      });
      const result = buildRawProductBase(raw);

      expect(result.displayMissingQuantity).toContain("700");
    });

    it("displayTotalOverride formate l'override", () => {
      const override = {
        totalOverride: { q: 2000, u: "gr." },
        comment: "Test",
        totalComputedWhenOverride: [],
        platesNbWhenOverride: 0,
        recipesNbWhenOverride: 0,
      };
      const raw = makeRawProduct({
        totalNeededOverride: JSON.stringify(override),
      });
      const result = buildRawProductBase(raw);

      expect(result.displayTotalOverride).toContain("2 kg");
    });

    it("displayTotalOverride est vide si pas d'override", () => {
      const raw = makeRawProduct({ totalNeededOverride: null });
      const result = buildRawProductBase(raw);

      expect(result.displayTotalOverride).toBe("");
    });
  });
});

describe("applyNeedToBase", () => {
  function makeNeed(overrides?: Partial<ParsedNeed>): ParsedNeed {
    return {
      id: "raw-product-001",
      mainId: "event-001",
      ingredientRef: "hugo-beurre-001",
      productName: "Beurre doux",
      productType: "cremerie",
      pF: true,
      pS: false,
      byDate: {
        "2026-04-20": {
          totalConsolidated: [{ q: 500, u: "gr." }],
          recipes: [
            { r: "Gâteau", q: 500, u: "gr.", qEq: 500, uEq: "gr.", a: 10 },
          ],
          totalAssiettes: 10,
          recipeCount: 1,
        },
      } as Record<string, ByDateEntry>,
      totalNeededArray: [{ q: 500, u: "gr." }],
      nbRecipes: 1,
      totalAssiettes: 10,
      dateDisplayInfo: {
        "2026-04-20": { formattedDate: "Dim 20", timeIcon: null },
      },
      created: "2026-01-01T00:00:00Z",
      updated: "2026-01-01T00:00:00Z",
      ...overrides,
    };
  }

  it("surcharge productType depuis le need (priorité Hugo)", () => {
    const raw = makeRawProduct({ productType: "boucherie" });
    const base = buildRawProductBase(raw);
    const need = makeNeed({ productType: "cremerie" });

    applyNeedToBase(base, need);
    expect(base.productType).toBe("cremerie");
  });

  it("surcharge pF/pS depuis le need", () => {
    const raw = makeRawProduct({
      specs: JSON.stringify({ pF: false, pS: true }),
    });
    const base = buildRawProductBase(raw);
    const need = makeNeed({ pF: true, pS: false });

    applyNeedToBase(base, need);
    expect(base.pF).toBe(true);
    expect(base.pS).toBe(false);
  });

  it("applique byDate, totalNeededArray, nbRecipes, totalAssiettes", () => {
    const raw = makeRawProduct();
    const base = buildRawProductBase(raw);
    const need = makeNeed();

    applyNeedToBase(base, need);
    expect(base.byDate).toBe(need.byDate);
    expect(base.totalNeededArray).toBe(need.totalNeededArray);
    expect(base.nbRecipes).toBe(1);
    expect(base.totalAssiettes).toBe(10);
  });

  it("RECALCULE missingQuantityArray avec le bon totalNeededArray", () => {
    const raw = makeRawProduct({
      purchases: [
        {
          id: "p1",
          quantity: 200,
          unit: "gr.",
          status: "ordered",
          products: ["raw-product-001"],
        },
      ],
    });
    const base = buildRawProductBase(raw);

    expect(base.missingQuantityArray).toEqual([]);

    const need = makeNeed({ totalNeededArray: [{ q: 500, u: "gr." }] });
    applyNeedToBase(base, need);

    expect(base.missingQuantityArray).toEqual([{ q: 300, u: "gr." }]);
    expect(base.displayMissingQuantity).toContain("300");
  });

  it("RECALCULE displayTotalNeeded avec le nouveau totalNeededArray", () => {
    const raw = makeRawProduct();
    const base = buildRawProductBase(raw);
    const need = makeNeed({ totalNeededArray: [{ q: 2000, u: "gr." }] });

    applyNeedToBase(base, need);
    expect(base.displayTotalNeeded).toContain("2 kg");
  });

  it("préserve l'override : missing calculé depuis l'override, pas le need", () => {
    const override = {
      totalOverride: { q: 3000, u: "gr." },
      comment: "Override test",
      totalComputedWhenOverride: [{ q: 500, u: "gr." }],
      platesNbWhenOverride: 10,
      recipesNbWhenOverride: 1,
    };
    const raw = makeRawProduct({
      totalNeededOverride: JSON.stringify(override),
      purchases: [
        {
          id: "p1",
          quantity: 1000,
          unit: "gr.",
          status: "ordered",
          products: ["raw-product-001"],
        },
      ],
    });
    const base = buildRawProductBase(raw);
    const need = makeNeed({ totalNeededArray: [{ q: 500, u: "gr." }] });

    applyNeedToBase(base, need);

    expect(base.totalNeededArray).toEqual([{ q: 500, u: "gr." }]);
    expect(base.missingQuantityArray).toEqual([{ q: 2000, u: "gr." }]);
  });

  it("applique dateDisplayInfo depuis le need", () => {
    const raw = makeRawProduct();
    const base = buildRawProductBase(raw);
    const need = makeNeed();

    applyNeedToBase(base, need);
    expect(base.dateDisplayInfo).toBe(need.dateDisplayInfo);
  });
});

describe("createEnrichedProductsFromEvent — nom d'affichage de l'occurrence", () => {
  // La résolution des recettes passe par recipesStore.getRecipesByUuidsBulk,
  // mocké en tête de fichier avec les fixtures posées sur globalThis. Les tests
  // de collision (productEnrichment-collision.test.ts) suivent la même porte.
  const MAIN_ID = "t12event00000001";
  const DATE = "2026-12-19";

  function makeIngredient(): RecipeIngredient {
    return {
      ref: "ref-hugo-beurre",
      name: "Beurre doux",
      originalQuantity: 500,
      originalUnit: "gr.",
      normalizedQuantity: 500,
      normalizedUnit: "gr.",
      comment: "",
      allergens: [],
      type: "sec",
    };
  }

  function makeRecipe(
    uuid: string,
    title: string,
    versionLabel: string | null,
  ): RecipeForDisplay {
    return {
      id: uuid,
      created: "2026-01-01 00:00:00.000Z",
      updated: "2026-01-01 00:00:00.000Z",
      title,
      versionLabel,
      typeR: "plat",
      plate: 4,
      ingredients: [makeIngredient()],
      astuces: [],
    } as unknown as RecipeForDisplay;
  }

  function makeEvent(recipeUuids: string[]): EnrichedEvent {
    return {
      id: MAIN_ID,
      created: "2026-01-01 00:00:00.000Z",
      updated: "2026-01-01 00:00:00.000Z",
      name: "event nom d'affichage",
      meals: [
        {
          date: DATE,
          guests: 4,
          recipes: recipeUuids.map((recipeUuid) => ({
            recipeUuid,
            plates: 4,
            typeR: "plat" as const,
          })),
        },
      ],
    } as unknown as EnrichedEvent;
  }

  async function enrichWithRecipes(
    recipes: RecipeForDisplay[],
  ): Promise<EnrichedProduct[]> {
    const recipesByUuid = new Map(recipes.map((r) => [r.id, r]));
    (globalThis as any).__productEnrichmentFixtures = { recipesByUuid };
    return createEnrichedProductsFromEvent(
      makeEvent([...recipesByUuid.keys()]),
      MAIN_ID,
    );
  }

  beforeEach(() => {
    (globalThis as any).__productEnrichmentFixtures = {
      recipesByUuid: new Map(),
    };
  });

  afterEach(() => {
    delete (globalThis as any).__productEnrichmentFixtures;
  });

  it("une recette versionnée produit une occurrence r = titre — libellé", async () => {
    const products = await enrichWithRecipes([
      makeRecipe("rec-version-001", "Tarte au citron", "v2 - Camille"),
    ]);

    const occurrence = products[0].byDate[DATE].recipes[0];
    expect(occurrence.r).toBe(
      `Tarte au citron${RECIPE_DISPLAY_NAME_SEPARATOR}v2 - Camille`,
    );
    // id présent → la clé de repli `recipe.id ?? recipe.r` (ProductRecipeDetails)
    // reste stable quand r change de forme.
    expect(occurrence.id).toBe("rec-version-001");
  });

  it("une recette sans libellé produit une occurrence r = titre seul", async () => {
    const products = await enrichWithRecipes([
      makeRecipe("rec-base-001", "Tarte au citron", null),
    ]);

    const occurrence = products[0].byDate[DATE].recipes[0];
    expect(occurrence.r).toBe("Tarte au citron");
    expect(occurrence.id).toBe("rec-base-001");
  });
});

describe("createEnrichedProductsFromEvent — ajustements d'ingrédients du repas", () => {
  // Même porte que le describe précédent : fixtures recettes sur globalThis,
  // consommées par le mock de tête de fichier.
  const MAIN_ID = "t12event00000001";
  const DATE = "2026-12-19";

  function line(
    ref: string,
    name: string,
    quantity: number,
    unit = "gr.",
    extra: Partial<RecipeIngredient> = {},
  ): RecipeIngredient {
    return {
      ref,
      name,
      originalQuantity: quantity,
      originalUnit: unit,
      normalizedQuantity: quantity,
      normalizedUnit: unit,
      comment: "",
      allergens: [],
      type: "autres",
      ...extra,
    };
  }

  function recipe(
    uuid: string,
    ingredients: RecipeIngredient[],
    plate = 4,
  ): RecipeForDisplay {
    return {
      id: uuid,
      title: uuid,
      versionLabel: null,
      plate,
      ingredients,
      astuces: [],
    } as unknown as RecipeForDisplay;
  }

  interface Occurrence {
    recipeUuid: string;
    plates: number;
    adjustments?: MealIngredientAdjustment[];
  }

  async function enrich(
    recipes: RecipeForDisplay[],
    occurrences: Occurrence[],
  ): Promise<EnrichedProduct[]> {
    (globalThis as any).__productEnrichmentFixtures = {
      recipesByUuid: new Map(recipes.map((r) => [r.id, r])),
    };
    const event = {
      id: MAIN_ID,
      meals: [
        {
          date: DATE,
          guests: 8,
          recipes: occurrences.map((o) => ({
            recipeUuid: o.recipeUuid,
            plates: o.plates,
            typeR: "plat",
            ...(o.adjustments ? { adjustments: o.adjustments } : {}),
          })),
        },
      ],
    } as unknown as EnrichedEvent;
    return createEnrichedProductsFromEvent(event, MAIN_ID);
  }

  function byRef(
    products: EnrichedProduct[],
    ref: string,
  ): EnrichedProduct | undefined {
    return products.find((p) => p.ingredientRef === ref);
  }

  const margarine = (quantity: number) =>
    line("margarine", "Margarine", quantity, "gr.", {
      type: "matieres-grasses",
      pF: true,
    });

  beforeEach(() => {
    (globalThis as any).__productEnrichmentFixtures = {
      recipesByUuid: new Map(),
    };
  });

  afterEach(() => {
    delete (globalThis as any).__productEnrichmentFixtures;
  });

  it("substituée : agrégée sous la ref du remplaçant, quantités scalées aux couverts", async () => {
    const products = await enrich(
      [
        recipe("rec-001", [
          line("beurre", "Beurre", 50),
          line("farine", "Farine", 300),
        ]),
      ],
      [
        {
          recipeUuid: "rec-001",
          plates: 8,
          adjustments: [
            {
              ref: "beurre",
              mode: "substituted",
              replacement: margarine(50),
            },
          ],
        },
      ],
    );

    expect(byRef(products, "beurre")).toBeUndefined();
    const needing = byRef(products, "margarine");
    expect(needing?.productName).toBe("Margarine");
    expect(needing?.productType).toBe("matieres-grasses");
    expect(needing?.pF).toBe(true);
    // 50 gr. pour 4 couverts, mealRecipe à 8 couverts → facteur 2.
    expect(needing?.totalNeededArray).toEqual([{ q: 100, u: "gr." }]);
    expect(needing?.byDate[DATE]?.recipes[0]?.qEq).toBe(100);
    expect(byRef(products, "farine")?.totalNeededArray).toEqual([
      { q: 600, u: "gr." },
    ]);
  });

  it("omise : absente des besoins", async () => {
    const products = await enrich(
      [
        recipe("rec-001", [
          line("beurre", "Beurre", 50),
          line("farine", "Farine", 300),
        ]),
      ],
      [
        {
          recipeUuid: "rec-001",
          plates: 8,
          adjustments: [{ ref: "beurre", mode: "omitted" }],
        },
      ],
    );

    expect(byRef(products, "beurre")).toBeUndefined();
    expect(byRef(products, "farine")?.totalNeededArray).toEqual([
      { q: 600, u: "gr." },
    ]);
  });

  it("deux recettes substituées vers la même ref : une seule ligne fusionnée", async () => {
    const products = await enrich(
      [
        recipe("rec-001", [line("beurre", "Beurre", 50)]),
        recipe("rec-002", [line("huile", "Huile", 30)]),
      ],
      [
        {
          recipeUuid: "rec-001",
          plates: 8,
          adjustments: [
            {
              ref: "beurre",
              mode: "substituted",
              replacement: margarine(50),
            },
          ],
        },
        {
          recipeUuid: "rec-002",
          plates: 8,
          adjustments: [
            {
              ref: "huile",
              mode: "substituted",
              replacement: margarine(30),
            },
          ],
        },
      ],
    );

    expect(products).toHaveLength(1);
    expect(byRef(products, "margarine")?.totalNeededArray).toEqual([
      { q: 160, u: "gr." },
    ]);
    expect(byRef(products, "margarine")?.byDate[DATE]?.recipes).toHaveLength(2);
  });

  it("orphelins : ignorés, les lignes sources restent les seules agrégées", async () => {
    const products = await enrich(
      [recipe("rec-001", [line("beurre", "Beurre", 50)])],
      [
        {
          recipeUuid: "rec-001",
          plates: 4,
          adjustments: [
            {
              ref: "sucre",
              mode: "substituted",
              replacement: line("sucre", "Sucre", 100),
            },
            { ref: "sel", mode: "omitted" },
          ],
        },
      ],
    );

    expect(products.map((p) => p.ingredientRef)).toEqual(["beurre"]);
    expect(byRef(products, "beurre")?.totalNeededArray).toEqual([
      { q: 50, u: "gr." },
    ]);
  });

  it("remplaçant « au goût » : quantité non scalée, comportement existant conservé", async () => {
    const products = await enrich(
      [recipe("rec-001", [line("piment", "Piment doux", 1, "au goût")])],
      [
        {
          recipeUuid: "rec-001",
          plates: 8,
          adjustments: [
            {
              ref: "piment",
              mode: "substituted",
              replacement: line("piment fort", "Piment fort", 1, "au goût"),
            },
          ],
        },
      ],
    );

    expect(byRef(products, "piment")).toBeUndefined();
    // Facteur 2 (8/4) : un « au goût » ne scale jamais.
    expect(byRef(products, "piment fort")?.totalNeededArray).toEqual([
      { q: 1, u: "au goût" },
    ]);
  });
});
