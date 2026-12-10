/**
 * `RecipeEstimatesStore` — estimations nutrition et coût d'une recette
 * (docs/svelte-app-testing.md).
 *
 * Seam : vrai store + vrai service + vrai calcul pur, sur le faux transport
 * PocketBase (`stub-pb`) et la vraie table Dexie (`fake-indexeddb`). Aucun
 * composant, aucun DOM. Seul `fetchAndCacheEstimates` est enveloppé pour
 * piloter l'ordre de deux réponses concurrentes (test 10) ; sans barrière
 * programmée, l'enveloppe délègue au service réel.
 *
 * Contrats épinglés : cache-first hors ligne, rafraîchissement réseau,
 * erreurs par moitié (avec et sans cache), auto-sélection bio non écrasée par
 * un choix explicite, scaling des couverts et invariance du coût par couvert,
 * recette sans ingrédients, réponses tardives ignorées.
 */

const serviceControl = vi.hoisted(() => ({
  /** Appels entrés dans l'enveloppe (une passe de fetch = un appel). */
  calls: 0,
  /** Barrières à consommer dans l'ordre d'appel (une par passe de fetch). */
  gates: [] as Array<Promise<void>>,
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/services/pb-ingredient-estimates", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("$lib/services/pb-ingredient-estimates")
    >();
  return {
    ...actual,
    fetchAndCacheEstimates: async (refs: readonly string[]) => {
      serviceControl.calls += 1;
      const gate = serviceControl.gates.shift();
      if (gate) await gate;
      return actual.fetchAndCacheEstimates(refs);
    },
  };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { db } from "$lib/db-sync/pb-sync";
import { clearEstimatesCache } from "$lib/services/pb-ingredient-estimates";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
  NutritionValues,
  PriceQuality,
} from "$lib/types/ingredient-estimates";
import type { RecipeIngredient } from "$lib/types/recipes.types";
import { RecipeEstimatesStore } from "../recipe-estimates-store.svelte";

const NUTRITION = "ingredient_nutrition";
const PRICES = "ingredient_prices";
const UPDATED = "2026-11-20 10:00:00.000Z";

/** 20 kcal / 100 g : 600 g pour 6 couverts = 120 kcal, soit 20 par couvert. */
const VALUES: NutritionValues = {
  energyKcal: 20,
  proteinG: 1,
  carbohydrateG: 3,
  sugarsG: 1,
  fatG: 0.2,
  saturatedFatG: 0,
  fiberG: 1,
  saltG: 0.01,
};

// ===========================================================================
//  FIXTURES
// ===========================================================================

function ingredient(
  ref: string,
  name = ref,
  quantity = 600,
  unit = "gr.",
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
  };
}

function nutritionServerRow(
  ref: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `nutrition-${ref}`,
    ref,
    values: VALUES,
    source: "ciqual",
    confidence: "A",
    updated: UPDATED,
    created: UPDATED,
    ...overrides,
  };
}

function priceServerRow(
  ref: string,
  quality: PriceQuality,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `price-${ref}-${quality}`,
    ref,
    country: "FR",
    currency: "EUR",
    quality,
    pricePer: "kg",
    median: 10,
    p10: 2,
    p90: 20,
    confidence: "B",
    snapshotDate: "2026-11-01",
    updated: UPDATED,
    created: UPDATED,
    ...overrides,
  };
}

function cachedNutrition(
  ref: string,
  overrides: Partial<CachedIngredientNutrition> = {},
): CachedIngredientNutrition {
  return {
    id: `nutrition-${ref}`,
    ref,
    values: VALUES,
    source: "ciqual",
    confidence: "A",
    updated: UPDATED,
    ...overrides,
  };
}

function cachedPrice(
  ref: string,
  quality: PriceQuality,
  overrides: Partial<CachedIngredientPrice> = {},
): CachedIngredientPrice {
  return {
    id: `price-${ref}-${quality}`,
    ref,
    country: "FR",
    currency: "EUR",
    quality,
    pricePer: "kg",
    median: 10,
    p10: 2,
    p90: 20,
    confidence: "B",
    snapshotDate: "2026-11-01",
    updated: UPDATED,
    ...overrides,
  };
}

/** Force l'état réseau du navigateur vu par le store (node ou happy-dom). */
function setNetwork(online: boolean): void {
  vi.stubGlobal("navigator", { onLine: online });
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(async () => {
  const fake = currentFakePb();
  vi.restoreAllMocks();
  fake.reset();
  await clearDexie();
  await clearEstimatesCache();
  serviceControl.calls = 0;
  serviceControl.gates.length = 0;
  setNetwork(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ===========================================================================
//  CACHE-FIRST
// ===========================================================================

describe("RecipeEstimatesStore — cache-first", () => {
  it("hors ligne avec cache : publie les deux moitiés sans requête réseau", async () => {
    const fake = currentFakePb();
    await db.ingredientNutrition.bulkPut([cachedNutrition("tomate")]);
    await db.ingredientPrices.bulkPut([cachedPrice("tomate", "conventional")]);
    setNetwork(false);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.nutrition).not.toBeNull();
    expect(store.nutrition?.includedCount).toBe(1);
    expect(store.nutrition?.values.energyKcal.perCover).toBeCloseTo(20);
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(6);
    expect(store.price?.byQuality.conventional.medianPerCover).toBeCloseTo(1);

    expect(store.loading).toBe(false);
    expect(store.refreshing).toBe(false);
    expect(store.nutritionError).toBe(false);
    expect(store.priceError).toBe(false);
    expect(store.hasAny).toBe(true);
    expect(store.visible).toBe(true);

    expect(fake.fetchCalls(NUTRITION)).toHaveLength(0);
    expect(fake.fetchCalls(PRICES)).toHaveLength(0);
  });

  it("en ligne sans cache : remplit Dexie, publie et retombe sur refreshing", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [nutritionServerRow("tomate")]);
    fake.seed(PRICES, [priceServerRow("tomate", "conventional")]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.hasAny).toBe(true);
    expect(store.nutrition?.includedCount).toBe(1);
    expect(store.nutrition?.values.energyKcal.perCover).toBeCloseTo(20);
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(6);
    expect(store.refreshing).toBe(false);
    expect(store.loading).toBe(false);
    expect(store.visible).toBe(true);

    // Le cache est la source après le fetch : les deux tables sont servies.
    expect(await db.ingredientNutrition.count()).toBe(1);
    expect(await db.ingredientPrices.count()).toBe(1);
    expect(fake.fetchCalls(NUTRITION)).toHaveLength(1);
    expect(fake.fetchCalls(PRICES)).toHaveLength(1);
  });

  it("hors ligne sans cache : les deux moitiés en erreur, section visible", async () => {
    const fake = currentFakePb();
    setNetwork(false);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.nutrition).toBeNull();
    expect(store.price).toBeNull();
    expect(store.nutritionError).toBe(true);
    expect(store.priceError).toBe(true);
    expect(store.hasAny).toBe(false);
    expect(store.visible).toBe(true);
    expect(store.loading).toBe(false);
    expect(store.refreshing).toBe(false);
    expect(fake.fetchCalls(NUTRITION)).toHaveLength(0);
    expect(fake.fetchCalls(PRICES)).toHaveLength(0);
  });
});

// ===========================================================================
//  ERREURS PAR MOITIÉ
// ===========================================================================

describe("RecipeEstimatesStore — échec partiel du rafraîchissement", () => {
  it("moitié en échec avec cache : le cache reste publié, sans erreur", async () => {
    const fake = currentFakePb();
    await db.ingredientNutrition.bulkPut([cachedNutrition("tomate")]);
    await db.ingredientPrices.bulkPut([cachedPrice("tomate", "conventional")]);
    fake.seed(NUTRITION, [
      nutritionServerRow("tomate", { values: { ...VALUES, energyKcal: 40 } }),
    ]);
    fake.failNextFetch(PRICES, new Error("transport down"));

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    // La nutrition s'est rafraîchie depuis le serveur…
    expect(store.nutrition?.values.energyKcal.perCover).toBeCloseTo(40);
    // … et le prix périmé du cache reste publié tel quel.
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(6);
    expect(store.nutritionError).toBe(false);
    expect(store.priceError).toBe(false);
    expect(store.hasAny).toBe(true);
  });

  it("moitié en échec sans cache : elle seule est en erreur", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "conventional")]);
    fake.failNextFetch(NUTRITION, new Error("transport down"));

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.nutrition).toBeNull();
    expect(store.nutritionError).toBe(true);
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(6);
    expect(store.priceError).toBe(false);
    expect(store.hasAny).toBe(true);
    expect(store.visible).toBe(true);
  });
});

// ===========================================================================
//  QUALITÉ ACTIVE
// ===========================================================================

describe("RecipeEstimatesStore — qualité active", () => {
  it("auto-sélectionne le bio quand le conventionnel n'a aucune ligne", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "organic", { median: 30 })]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.activeQuality).toBe("organic");
    expect(store.activePrice?.quality).toBe("organic");
    expect(store.activePrice?.medianPerCover).toBeCloseTo(3);
  });

  it("revient au conventionnel dès qu'une ligne conventionnelle existe", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "organic", { median: 30 })]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);
    expect(store.activeQuality).toBe("organic");

    fake.seed(PRICES, [
      priceServerRow("tomate", "conventional", { median: 10 }),
      priceServerRow("tomate", "organic", { median: 30 }),
    ]);
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.activeQuality).toBe("conventional");
  });
});

// ===========================================================================
//  TOTAUX PAR QUALITÉ
// ===========================================================================

describe("RecipeEstimatesStore — totaux par qualité", () => {
  it("expose les deux qualités, scalées aux couverts courants", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [
      priceServerRow("tomate", "conventional", { median: 10 }),
      priceServerRow("tomate", "organic", { median: 30 }),
    ]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    // 600 g pour 6 couverts : 0,6 kg × prix ; p10/p90 valent 2/20 par défaut.
    const totals = store.totalsFor(6)!;
    expect(totals.conventional.median).toBeCloseTo(6);
    expect(totals.conventional.p10).toBeCloseTo(1.2);
    expect(totals.conventional.p90).toBeCloseTo(12);
    expect(totals.organic.median).toBeCloseTo(18);
    expect(totals.organic.p10).toBeCloseTo(1.2);
    expect(totals.organic.p90).toBeCloseTo(12);

    expect(store.totalsFor(12)?.conventional.median).toBeCloseTo(12);
    expect(store.totalsFor(12)?.organic.median).toBeCloseTo(36);
  });

  it("une qualité absente garde des bornes nulles", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "conventional")]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    expect(store.totalsFor(6)?.organic).toEqual({
      median: null,
      p10: null,
      p90: null,
    });
  });
});

// ===========================================================================
//  SCALING DES COUVERTS
// ===========================================================================

describe("RecipeEstimatesStore — total scalé", () => {
  it("double le total à 12 couverts, garde le coût par couvert invariant", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "conventional")]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("tomate", "Tomate")], 6);

    const perCoverBefore = store.activePrice?.medianPerCover;
    expect(perCoverBefore).toBeCloseTo(1);

    expect(store.totalFor(6)).toEqual({
      median: 6,
      p10: 1.2,
      p90: 12,
    });
    expect(store.totalFor(12)).toEqual({
      median: 12,
      p10: 2.4,
      p90: 24,
    });

    expect(store.activePrice?.medianPerCover).toBeCloseTo(1);
    expect(store.activePrice?.p10PerCover).toBeCloseTo(0.2);
    expect(store.activePrice?.p90PerCover).toBeCloseTo(2);
  });

  it("sans prix, totalFor est null", async () => {
    const fake = currentFakePb();
    fake.seed(PRICES, [priceServerRow("tomate", "conventional")]);

    const store = new RecipeEstimatesStore();
    await store.load([ingredient("inconnu", "Ingrédient inconnu")], 6);

    expect(store.price).toBeNull();
    expect(store.activePrice).toBeNull();
    expect(store.totalFor(6)).toBeNull();
    expect(store.totalsFor(6)).toBeNull();
  });
});

// ===========================================================================
//  RECETTE SANS INGRÉDIENTS
// ===========================================================================

describe("RecipeEstimatesStore — recette sans ingrédients", () => {
  it("liste vide ou refs vides : pas de crash, aucun état d'estimation", async () => {
    const fake = currentFakePb();
    const store = new RecipeEstimatesStore();

    await store.load([], 6);

    expect(store.nutrition).toBeNull();
    expect(store.price).toBeNull();
    expect(store.hasAny).toBe(false);
    expect(store.loading).toBe(false);
    expect(store.visible).toBe(false);
    expect(store.totalFor(6)).toBeNull();

    await store.load([ingredient("", "Sans ref")], 6);

    expect(store.hasAny).toBe(false);
    expect(store.loading).toBe(false);
    expect(store.nutritionError).toBe(false);
    expect(store.priceError).toBe(false);

    expect(fake.fetchCalls(NUTRITION)).toHaveLength(0);
    expect(fake.fetchCalls(PRICES)).toHaveLength(0);
  });
});

// ===========================================================================
//  CONCURRENCE
// ===========================================================================

describe("RecipeEstimatesStore — concurrence", () => {
  it("une réponse tardive n'écrase ni les données ni les erreurs du second load", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [
      nutritionServerRow("tomate"),
      nutritionServerRow("courgette", {
        values: { ...VALUES, energyKcal: 80 },
      }),
    ]);
    fake.seed(PRICES, [
      priceServerRow("tomate", "conventional", { median: 10 }),
      priceServerRow("courgette", "conventional", { median: 40 }),
    ]);

    const store = new RecipeEstimatesStore();

    // Premier chargement : retenu au réseau.
    const slowGate = deferred();
    serviceControl.gates.push(slowGate.promise);
    const slow = store.load([ingredient("tomate", "Tomate")], 6);
    await waitForCondition(
      () => serviceControl.calls === 1,
      "le premier chargement atteint le fetch",
    );

    // Second chargement : part et aboutit pendant que le premier attend.
    serviceControl.gates.push(Promise.resolve());
    await store.load([ingredient("courgette", "Courgette")], 4);

    expect(store.plate).toBe(4);
    expect(store.nutrition?.values.energyKcal.perCover).toBeCloseTo(120);
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(24);
    expect(store.activePrice?.medianPerCover).toBeCloseTo(6);

    // Le premier échoue maintenant (nutrition) : sa réponse est périmée, son
    // erreur aussi — l'état du second reste intact.
    fake.failNextFetch(NUTRITION, new Error("réponse tardive"));
    slowGate.resolve();
    await slow;

    expect(store.nutritionError).toBe(false);
    expect(store.priceError).toBe(false);
    expect(store.refreshing).toBe(false);
    expect(store.loading).toBe(false);
    expect(store.plate).toBe(4);
    expect(store.nutrition?.values.energyKcal.perCover).toBeCloseTo(120);
    expect(store.price?.byQuality.conventional.medianTotal).toBeCloseTo(24);
  });
});
