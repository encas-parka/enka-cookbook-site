/**
 * `pb-ingredient-estimates` — cache public nutrition/prix.
 *
 * Seam : vrai service + VRAIE table Dexie (fake-indexeddb global) + faux
 * transport PocketBase (`stub-pb`). Aucun réseau, aucun store.
 *
 * Contrats épinglés :
 *  - lecture cache-first, refs dédoublonnées, ordre demandé ;
 *  - projection stricte : les compteurs d'échantillon ne sont ni demandés au
 *    serveur (`fields`) ni laissés dans Dexie ;
 *  - isolation des deux fetchs : une moitié en échec laisse son cache intact,
 *    l'autre est upsertée ;
 *  - réconciliation bornée aux refs demandées, et seulement pour la moitié
 *    dont le fetch a réussi ;
 *  - survie à la purge d'identité (aucune participante `purgeLocal`).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  currentFakePb,
  type FakePocketBase,
} from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { db, SessionOrchestrator, syncRegistry } from "$lib/db-sync/pb-sync";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
  NutritionValues,
  PriceQuality,
} from "$lib/types/ingredient-estimates";
import {
  clearEstimatesCache,
  fetchAndCacheEstimates,
  readCachedEstimates,
} from "$lib/services/pb-ingredient-estimates";

const NUTRITION = "ingredient_nutrition";
const PRICES = "ingredient_prices";
const UPDATED = "2026-11-20 10:00:00.000Z";

const FULL_VALUES: NutritionValues = {
  energyKcal: 18,
  proteinG: 0.9,
  carbohydrateG: 3.9,
  sugarsG: 2.6,
  fatG: 0.2,
  saturatedFatG: 0,
  fiberG: 1.2,
  saltG: 0.01,
};

// ===========================================================================
//  FIXTURES
// ===========================================================================

/** Ligne serveur : peut porter des champs que le cache ne doit pas garder. */
function nutritionRow(
  ref: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `nutrition-${ref}`,
    ref,
    values: FULL_VALUES,
    source: "ciqual",
    confidence: "A",
    updated: UPDATED,
    created: UPDATED,
    ...overrides,
  };
}

function priceRow(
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
    median: 3.5,
    p10: 2.1,
    p90: 5.8,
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
    values: FULL_VALUES,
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
    median: 3.5,
    p10: 2.1,
    p90: 5.8,
    confidence: "B",
    snapshotDate: "2026-11-01",
    updated: UPDATED,
    ...overrides,
  };
}

/** Journalise les options réellement envoyées à `getFullList`. */
function captureFetchOptions(fake: FakePocketBase) {
  const calls: Array<{
    collection: string;
    options?: Parameters<
      ReturnType<FakePocketBase["collection"]>["getFullList"]
    >[0];
  }> = [];
  const original = fake.collection.bind(fake);

  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    return {
      ...api,
      getFullList: (
        options?: Parameters<typeof api.getFullList>[0],
      ): ReturnType<typeof api.getFullList> => {
        calls.push({ collection: name, options });
        return api.getFullList(options);
      },
    };
  });

  return calls;
}

beforeEach(async () => {
  const fake = currentFakePb();
  vi.restoreAllMocks();
  fake.reset();
  await clearEstimatesCache();
  await clearDexie();
  await db.catalog.clear();
});

// ===========================================================================
//  LECTURE ET REFS
// ===========================================================================

describe("lecture du cache et périmètre des refs", () => {
  it("cache vide : listes vides ; refs vides : aucune requête", async () => {
    expect(await readCachedEstimates(["tomate"])).toEqual({
      nutrition: [],
      prices: [],
    });

    const result = await fetchAndCacheEstimates([]);
    expect(result).toEqual({ nutrition: [], prices: [] });

    const fake = currentFakePb();
    expect(fake.fetchCalls(NUTRITION)).toHaveLength(0);
    expect(fake.fetchCalls(PRICES)).toHaveLength(0);
  });

  it("un fetch OR par collection, refs dédoublonnées, puis lecture ordonnée", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [
      nutritionRow("tomate"),
      nutritionRow("oignon"),
      nutritionRow("basilic"),
    ]);
    fake.seed(PRICES, [
      priceRow("tomate", "conventional"),
      priceRow("tomate", "organic"),
      priceRow("oignon", "conventional"),
      priceRow("basilic", "conventional"),
    ]);

    const result = await fetchAndCacheEstimates([
      "tomate",
      "oignon",
      "tomate",
      "",
    ]);

    expect(result.nutrition?.map((row) => row.ref)).toEqual([
      "tomate",
      "oignon",
    ]);
    expect(result.prices?.map((row) => `${row.ref}/${row.quality}`)).toEqual([
      "tomate/conventional",
      "tomate/organic",
      "oignon/conventional",
    ]);

    const nutritionCalls = fake.fetchCalls(NUTRITION);
    const priceCalls = fake.fetchCalls(PRICES);
    expect(nutritionCalls).toHaveLength(1);
    expect(priceCalls).toHaveLength(1);
    expect(nutritionCalls[0].filter).toBe("ref = 'tomate' || ref = 'oignon'");
    expect(priceCalls[0].filter).toBe("ref = 'tomate' || ref = 'oignon'");

    // La lecture suit l'ordre demandé et ignore les refs non demandées.
    const cached = await readCachedEstimates(["oignon", "tomate"]);
    expect(cached.nutrition.map((row) => row.ref)).toEqual([
      "oignon",
      "tomate",
    ]);
    expect(cached.prices.map((row) => `${row.ref}/${row.quality}`)).toEqual([
      "oignon/conventional",
      "tomate/conventional",
      "tomate/organic",
    ]);
  });
});

// ===========================================================================
//  PROJECTION STRICTE
// ===========================================================================

describe("projection stricte des champs", () => {
  it("demande exactement les champs utiles au transport", async () => {
    const fake = currentFakePb();
    const calls = captureFetchOptions(fake);
    fake.seed(NUTRITION, [nutritionRow("tomate")]);
    fake.seed(PRICES, [priceRow("tomate", "conventional")]);

    await fetchAndCacheEstimates(["tomate"]);

    const nutrition = calls.find((c) => c.collection === NUTRITION);
    const prices = calls.find((c) => c.collection === PRICES);
    expect(nutrition?.options?.fields).toBe(
      "id,ref,values,source,confidence,updated",
    );
    expect(prices?.options?.fields).toBe(
      "id,ref,country,currency,quality,pricePer,median,p10,p90,confidence,snapshotDate,updated",
    );
    expect(prices?.options?.fields).not.toContain("sampleCount");
    expect(prices?.options?.fields).not.toContain("productCount");
    expect(prices?.options?.fields).not.toContain("storeCount");
  });

  it("ne laisse jamais les compteurs du transport entrer dans Dexie", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [
      nutritionRow("tomate", {
        sampleCount: 9,
        productCount: 4,
        storeCount: 2,
      }),
    ]);
    fake.seed(PRICES, [
      priceRow("tomate", "conventional", {
        sampleCount: 7,
        productCount: 3,
        storeCount: 1,
      }),
    ]);

    await fetchAndCacheEstimates(["tomate"]);

    const [nutrition] = await db.ingredientNutrition.toArray();
    const [price] = await db.ingredientPrices.toArray();

    expect(Object.keys(nutrition).sort()).toEqual(
      ["confidence", "id", "ref", "source", "updated", "values"].sort(),
    );
    expect(Object.keys(price).sort()).toEqual(
      [
        "confidence",
        "country",
        "currency",
        "id",
        "median",
        "p10",
        "p90",
        "pricePer",
        "quality",
        "ref",
        "snapshotDate",
        "updated",
      ].sort(),
    );
    for (const counter of ["sampleCount", "productCount", "storeCount"]) {
      expect(nutrition).not.toHaveProperty(counter);
      expect(price).not.toHaveProperty(counter);
    }
  });
});

// ===========================================================================
//  ÉCHEC PARTIEL
// ===========================================================================

describe("isolation des deux fetchs", () => {
  it("prix en échec : nutrition cachée, prix null, cache prix intact", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [nutritionRow("tomate")]);
    fake.seed(PRICES, [priceRow("tomate", "conventional")]);
    await db.ingredientPrices.bulkPut([
      cachedPrice("tomate", "conventional", { median: 99 }),
    ]);
    fake.failNextFetch(PRICES, new Error("transport down"));

    const result = await fetchAndCacheEstimates(["tomate"]);

    expect(result.nutrition?.map((row) => row.ref)).toEqual(["tomate"]);
    expect(result.prices).toBeNull();

    const cached = await readCachedEstimates(["tomate"]);
    expect(cached.nutrition).toHaveLength(1);
    expect(cached.prices).toHaveLength(1);
    expect(cached.prices[0].median).toBe(99);
  });

  it("nutrition en échec : prix cachés, nutrition null, cache nutrition intact", async () => {
    const fake = currentFakePb();
    fake.seed(NUTRITION, [nutritionRow("tomate")]);
    fake.seed(PRICES, [priceRow("tomate", "conventional", { median: 6 })]);
    await db.ingredientNutrition.bulkPut([
      cachedNutrition("tomate", { confidence: "C" }),
    ]);
    fake.failNextFetch(NUTRITION, new Error("transport down"));

    const result = await fetchAndCacheEstimates(["tomate"]);

    expect(result.nutrition).toBeNull();
    expect(result.prices?.map((row) => row.median)).toEqual([6]);

    const cached = await readCachedEstimates(["tomate"]);
    expect(cached.nutrition).toHaveLength(1);
    expect(cached.nutrition[0].confidence).toBe("C");
    expect(cached.prices).toHaveLength(1);
  });
});

// ===========================================================================
//  RÉCONCILIATION
// ===========================================================================

describe("réconciliation bornée", () => {
  it("supprime les lignes des refs demandées absentes de la réponse", async () => {
    const fake = currentFakePb();
    await db.ingredientNutrition.bulkPut([
      cachedNutrition("tomate", { confidence: "C" }),
      cachedNutrition("basilic", { confidence: "C" }),
    ]);
    await db.ingredientPrices.bulkPut([
      cachedPrice("tomate", "conventional", { median: 9 }),
      cachedPrice("tomate", "organic", { median: 9 }),
      cachedPrice("basilic", "conventional", { median: 9 }),
    ]);
    fake.seed(NUTRITION, [nutritionRow("tomate", { confidence: "B" })]);
    fake.seed(PRICES, [priceRow("tomate", "conventional", { median: 7 })]);

    await fetchAndCacheEstimates(["tomate"]);

    const cached = await readCachedEstimates([
      "tomate",
      "basilic",
      "aubergine",
    ]);
    expect(
      cached.nutrition.map((row) => `${row.ref}/${row.confidence}`),
    ).toEqual(["tomate/B", "basilic/C"]);
    expect(cached.prices.map((row) => `${row.ref}/${row.quality}`)).toEqual([
      "tomate/conventional",
      "basilic/conventional",
    ]);
    expect(cached.nutrition).toHaveLength(2);
    expect(cached.prices).toHaveLength(2);
    expect(cached.prices[0].median).toBe(7);
  });

  it("ne réconcilie pas la moitié dont le fetch a échoué", async () => {
    const fake = currentFakePb();
    await db.ingredientPrices.bulkPut([
      cachedPrice("tomate", "conventional", { median: 9 }),
      cachedPrice("tomate", "organic", { median: 9 }),
    ]);
    await db.ingredientNutrition.bulkPut([
      cachedNutrition("tomate"),
      cachedNutrition("basilic"),
    ]);
    fake.seed(NUTRITION, [nutritionRow("tomate")]);
    fake.failNextFetch(PRICES, new Error("transport down"));

    const result = await fetchAndCacheEstimates(["tomate"]);

    expect(result.prices).toBeNull();
    expect(await db.ingredientPrices.count()).toBe(2);
    // Nutrition : basilic est hors refs demandées, il survit ; rien d'autre.
    expect(
      (await db.ingredientNutrition.orderBy("ref").toArray()).map(
        (row) => row.ref,
      ),
    ).toEqual(["basilic", "tomate"]);
  });
});

// ===========================================================================
//  CYCLE DE VIE
// ===========================================================================

describe("survie à la purge d'identité", () => {
  it("purge les participants déclarés, jamais les tables d'estimations", async () => {
    await db.catalog.put({ key: "probe", data: { value: 1 } });
    await db.ingredientNutrition.bulkPut([cachedNutrition("tomate")]);
    await db.ingredientPrices.bulkPut([
      cachedPrice("tomate", "conventional"),
      cachedPrice("tomate", "organic"),
    ]);

    // Sonde : prouve que la purge a bien itéré les participant·es capables.
    syncRegistry.register({
      id: "test-purge-probe",
      scope: "auth-scoped",
      purgeLocal: async () => {
        await db.catalog.clear();
      },
    });

    const orchestrator = new SessionOrchestrator(
      {
        onStatus: () => {},
        ensureRealtimeSignals: async () => {},
        isAuthenticated: () => true,
        isAuthExpired: () => false,
        refreshAuthToken: async () => {},
        onAuthError: () => {},
      },
      syncRegistry,
    );

    await orchestrator.purgeIdentity();

    expect(await db.catalog.count()).toBe(0);
    expect(await db.ingredientNutrition.count()).toBe(1);
    expect(await db.ingredientPrices.count()).toBe(2);
  });
});
