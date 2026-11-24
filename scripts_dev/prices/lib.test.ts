import { describe, expect, test } from "bun:test";
import {
  aggregate,
  capRecords,
  computeConfidence,
  dedupeRecords,
  isOrganicTags,
  isStable,
  median,
  minPublishSampleOf,
  oneMedianPerGroup,
  parseEggCount,
  parseMassOrVolume,
  parsePack,
  periodWindow,
  PROTOCOL_VERSION,
  quantile,
  validateCuration,
  validateSeed,
  type Curation,
  type DumpPrice,
  type DumpProduct,
  type PriceRecord,
  type PricedItem,
  type SeedRow,
} from "./lib.ts";

function product(
  overrides: Partial<DumpProduct> & Pick<DumpProduct, "id">,
): DumpProduct {
  return {
    code: String(overrides.id),
    product_name: null,
    product_quantity: 0,
    product_quantity_unit: null,
    quantity: null,
    labels_tags: [],
    categories_tags: [],
    ...overrides,
  };
}

let nextPriceId = 1;

function price(
  overrides: Partial<DumpPrice> &
    Pick<DumpPrice, "type" | "location" | "price" | "date">,
): DumpPrice {
  return {
    id: nextPriceId++,
    product: null,
    category_tag: null,
    labels_tags: null,
    price_per: null,
    price_is_discounted: false,
    currency: "EUR",
    duplicate_of: null,
    ...overrides,
  };
}

function record(
  id: number,
  value: number,
  date: string,
  productKey: string | null,
  locationId: number,
): PriceRecord {
  return { id, value, date, productKey, locationId };
}

describe("periodWindow", () => {
  test("24 mois glissants depuis le snapshot", () => {
    expect(periodWindow("2026-11-23", 24)).toEqual({
      from: "2024-11-23",
      to: "2026-11-23",
    });
  });

  test("fin de mois recalée sur le dernier jour du mois cible", () => {
    expect(periodWindow("2026-08-31", 1)).toEqual({
      from: "2026-07-31",
      to: "2026-08-31",
    });
    expect(periodWindow("2024-03-31", 1)).toEqual({
      from: "2024-02-29",
      to: "2024-03-31",
    });
  });
});

describe("parseMassOrVolume", () => {
  test("product_quantity prime sur quantity", () => {
    expect(
      parseMassOrVolume(
        product({ id: 1, product_quantity: 500, product_quantity_unit: "g" }),
      ),
    ).toEqual({ amount: 0.5, unit: "kg" });
    expect(
      parseMassOrVolume(
        product({
          id: 2,
          product_quantity: 1,
          product_quantity_unit: "kg",
          quantity: "500 g",
        }),
      ),
    ).toEqual({ amount: 1, unit: "kg" });
  });

  test("quantity textuel : simple et multipack", () => {
    expect(parseMassOrVolume(product({ id: 3, quantity: "320 g" }))).toEqual({
      amount: 0.32,
      unit: "kg",
    });
    expect(parseMassOrVolume(product({ id: 4, quantity: "1,5 l" }))).toEqual({
      amount: 1.5,
      unit: "l",
    });
    expect(parseMassOrVolume(product({ id: 5, quantity: "50 cl" }))).toEqual({
      amount: 0.5,
      unit: "l",
    });
    expect(
      parseMassOrVolume(product({ id: 6, quantity: "2 x 500 g" })),
    ).toEqual({
      amount: 1,
      unit: "kg",
    });
    expect(parseMassOrVolume(product({ id: 7, quantity: "6 x 60 g" }))).toEqual(
      {
        amount: 0.36,
        unit: "kg",
      },
    );
  });

  test("quantité absente ou illisible", () => {
    expect(parseMassOrVolume(product({ id: 8 }))).toBeNull();
    expect(parseMassOrVolume(product({ id: 9, quantity: "grand" }))).toBeNull();
  });
});

describe("parseEggCount", () => {
  test("compte dans quantity, product_name ou code xN", () => {
    expect(parseEggCount(product({ id: 1, quantity: "12 pcs" }))).toBe(12);
    expect(
      parseEggCount(product({ id: 2, product_name: "10 Œufs frais" })),
    ).toBe(10);
    expect(parseEggCount(product({ id: 3, quantity: "6 x 60 g" }))).toBe(6);
    expect(parseEggCount(product({ id: 4, quantity: "x6" }))).toBe(6);
  });

  test("repli poids (55 g par œuf) quand product_quantity est en grammes", () => {
    expect(
      parseEggCount(
        product({ id: 5, product_quantity: 330, product_quantity_unit: "g" }),
      ),
    ).toBe(6);
  });

  test("product_quantity à 0 ne fabrique pas de compte", () => {
    expect(parseEggCount(product({ id: 6, product_quantity: 0 }))).toBeNull();
  });
});

describe("parsePack", () => {
  const flour: PricedItem = {
    ref: "flour",
    name: "Farine",
    type: "sec",
    regime: "PRODUCT",
    categoryTag: "en:test-flours",
    unit: "kg",
    sanity: [0.1, 100],
    minQuantity: 0.5,
  };

  test("filtre de format minimal", () => {
    expect(parsePack(product({ id: 1, quantity: "320 g" }), flour)).toBeNull();
    expect(parsePack(product({ id: 2, quantity: "1 kg" }), flour)).toEqual({
      amount: 1,
      unit: "kg",
    });
  });

  test("unité incompatible", () => {
    const oil: PricedItem = { ...flour, ref: "oil", unit: "l" };
    expect(parsePack(product({ id: 3, quantity: "1 kg" }), oil)).toBeNull();
  });

  test("œufs : bornes de conditionnement", () => {
    const eggs: PricedItem = {
      ref: "eggs",
      name: "Œufs",
      type: "lof",
      regime: "PRODUCT",
      categoryTag: "en:chicken-eggs",
      unit: "unit",
      eggPack: true,
      minUnitCount: 4,
      maxUnitCount: 30,
    };
    expect(parsePack(product({ id: 4, quantity: "12 pcs" }), eggs)).toEqual({
      amount: 12,
      unit: "unit",
    });
    expect(parsePack(product({ id: 5, quantity: "3 pcs" }), eggs)).toBeNull();
    expect(parsePack(product({ id: 6, quantity: "40 pcs" }), eggs)).toBeNull();
    expect(
      parsePack(product({ id: 7, quantity: "12 pcs" }), {
        ...eggs,
        eggPack: false,
      }),
    ).toBeNull();
  });
});

describe("labels bio", () => {
  test("labellisation prix et produit", () => {
    expect(isOrganicTags(["en:organic"])).toBe(true);
    expect(isOrganicTags(["en:eu-organic"])).toBe(true);
    expect(isOrganicTags(["en:organic-eggs"])).toBe(true);
    expect(isOrganicTags(["fr:ab-agriculture-biologique"])).toBe(true);
    expect(isOrganicTags(["en:vegan"])).toBe(false);
    expect(isOrganicTags(null)).toBe(false);
  });
});

describe("quantiles", () => {
  test("interpolation linéaire", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.1)).toBe(1.4);
    expect(quantile([1, 2, 3, 4, 5], 0.9)).toBe(4.6);
    expect(quantile([7], 0.5)).toBe(7);
    expect(quantile([], 0.5)).toBeNaN();
  });

  test("médiane", () => {
    expect(median([3, 1, 2])).toBe(2);
  });
});

describe("déduplication et cap", () => {
  test("déduplique (produit, magasin, date) en gardant l'id le plus faible", () => {
    const records = [
      record(5, 4, "2026-01-01", "111", 10),
      record(2, 9, "2026-01-01", "111", 10),
      record(7, 3, "2026-01-02", "111", 10),
      record(8, 5, "2026-01-01", "111", 11),
    ];
    const deduped = dedupeRecords(records);
    expect(deduped).toHaveLength(3);
    expect(
      deduped.find((r) => r.date === "2026-01-01" && r.locationId === 10)?.id,
    ).toBe(2);
  });

  test("cap : groupes sous le plafond conservés, au-delà échantillonnés régulièrement", () => {
    const records = Array.from({ length: 7 }, (_, index) =>
      record(index + 1, 4, `2026-01-0${index + 1}`, "111", 10),
    );
    records.push(record(20, 2, "2026-01-05", "222", 11));

    const capped = capRecords(records, 5, "product");
    expect(capped).toHaveLength(6);
    const p1 = capped
      .filter((r) => r.productKey === "111")
      .map((r) => r.id)
      .sort((a, b) => a - b);
    expect(p1).toEqual([1, 3, 4, 6, 7]);
  });

  test("cap déterministe quel que soit l'ordre d'entrée", () => {
    const records = Array.from({ length: 9 }, (_, index) =>
      record(index + 1, 4, `2026-01-0${index + 1}`, "111", 10),
    );
    const forward = capRecords(records, 5, "product")
      .map((r) => r.id)
      .sort((a, b) => a - b);
    const backward = capRecords([...records].reverse(), 5, "product")
      .map((r) => r.id)
      .sort((a, b) => a - b);
    expect(backward).toEqual(forward);
  });

  test("une observation par groupe, puis médiane", () => {
    const records = [
      record(1, 1, "2026-01-01", "A", 10),
      record(2, 3, "2026-01-02", "A", 10),
      record(3, 10, "2026-01-03", "B", 10),
    ];
    expect(oneMedianPerGroup(records, "product")).toBe(6);
  });
});

describe("stabilité et confiance", () => {
  test("seuil de 20 %", () => {
    expect(isStable(4, 3)).toBe(false);
    expect(isStable(4, 3.4)).toBe(true);
    expect(isStable(4, 0)).toBe(false);
  });

  test("paliers A/B/C et rétrogradation", () => {
    expect(
      computeConfidence({
        regime: "PRODUCT",
        sampleCount: 60,
        productCount: 12,
        storeCount: 12,
        stable: true,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("A");
    expect(
      computeConfidence({
        regime: "PRODUCT",
        sampleCount: 60,
        productCount: 12,
        storeCount: 12,
        stable: false,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("B");
    expect(
      computeConfidence({
        regime: "PRODUCT",
        sampleCount: 25,
        productCount: 6,
        storeCount: 6,
        stable: true,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("B");
    expect(
      computeConfidence({
        regime: "PRODUCT",
        sampleCount: 25,
        productCount: 6,
        storeCount: 6,
        stable: false,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("C");
    expect(
      computeConfidence({
        regime: "PRODUCT",
        sampleCount: 9,
        productCount: 9,
        storeCount: 9,
        stable: true,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("D");
  });

  test("CATEGORY : la confiance ne dépend pas des produits", () => {
    expect(
      computeConfidence({
        regime: "CATEGORY",
        sampleCount: 60,
        productCount: null,
        storeCount: 12,
        stable: true,
        minSample: 10,
        minPublishSample: 2,
      }),
    ).toBe("A");
  });
});

describe("barème de qualité", () => {
  const base = {
    regime: "PRODUCT" as const,
    productCount: 1,
    storeCount: 1,
    stable: true,
    minSample: 10,
    minPublishSample: 2,
  };

  test("plancher de publication par défaut = 2", () => {
    expect(minPublishSampleOf({ minSample: 10 })).toBe(2);
    expect(minPublishSampleOf({ minPublishSample: 3 })).toBe(3);
  });

  test("null sous le plancher, D sous le seuil, C au-dessus", () => {
    expect(computeConfidence({ ...base, sampleCount: 1 })).toBeNull();
    expect(computeConfidence({ ...base, sampleCount: 2 })).toBe("D");
    expect(computeConfidence({ ...base, sampleCount: 9 })).toBe("D");
    expect(computeConfidence({ ...base, sampleCount: 10 })).toBe("C");
  });
});

describe("aggregate", () => {
  const curation: Curation = {
    protocolVersion: "1.0.0",
    country: "FR",
    currency: "EUR",
    periodMonths: 24,
    minSample: 2,
    capPerProduct: 5,
    items: [
      {
        ref: "flour",
        name: "Farine test",
        type: "sec",
        regime: "PRODUCT",
        categoryTag: "en:test-flours",
        excludeTags: ["en:test-special"],
        unit: "kg",
        sanity: [0.1, 100],
        minQuantity: 0.1,
      },
      {
        ref: "apple",
        name: "Pomme test",
        type: "legumes",
        pF: true,
        regime: "CATEGORY",
        categoryTag: "en:test-apples",
        unit: "kg",
        sanity: [0.1, 100],
      },
      {
        ref: "skip",
        name: "Ingrédient non prisé",
        type: "autres",
        regime: "unpriced",
        reason: "composite",
      },
    ],
  };

  const products = new Map<number, DumpProduct>([
    [
      1,
      product({
        id: 1,
        code: "111",
        product_quantity: 500,
        product_quantity_unit: "g",
        categories_tags: ["en:test-flours"],
      }),
    ],
    [
      2,
      product({
        id: 2,
        code: "222",
        product_quantity: 1,
        product_quantity_unit: "kg",
        categories_tags: ["en:test-flours"],
        labels_tags: ["en:organic"],
      }),
    ],
    [
      3,
      product({
        id: 3,
        code: "333",
        product_quantity: 250,
        product_quantity_unit: "g",
        categories_tags: ["en:test-flours"],
      }),
    ],
    [4, product({ id: 4, code: "444", categories_tags: ["en:test-flours"] })],
    [
      5,
      product({
        id: 5,
        code: "555",
        product_quantity: 1,
        product_quantity_unit: "kg",
        categories_tags: ["en:test-flours", "en:test-special"],
      }),
    ],
    [
      6,
      product({
        id: 6,
        code: "666",
        product_quantity: 1,
        product_quantity_unit: "kg",
        categories_tags: ["en:other"],
      }),
    ],
  ]);

  const prices: DumpPrice[] = [];
  // 7 dates pour le produit 500 g (4 €/kg), plus un doublon même magasin/date.
  for (let day = 1; day <= 7; day++) {
    prices.push(
      price({
        type: "PRODUCT",
        product: 1,
        location: 10,
        price: 2,
        date: `2026-01-0${day}`,
      }),
    );
  }
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 10,
      price: 3,
      date: "2026-01-01",
    }),
  );
  // Bio : 3 prix (8 €/kg).
  for (let day = 1; day <= 3; day++) {
    prices.push(
      price({
        type: "PRODUCT",
        product: 2,
        location: 11,
        price: 8,
        date: `2026-02-0${day}`,
      }),
    );
  }
  // Produit 250 g (2 €/kg).
  prices.push(
    price({
      type: "PRODUCT",
      product: 3,
      location: 12,
      price: 0.5,
      date: "2026-02-01",
    }),
  );
  // Quantité absente, tag exclu, plausibilité.
  prices.push(
    price({
      type: "PRODUCT",
      product: 4,
      location: 10,
      price: 1,
      date: "2026-02-01",
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 5,
      location: 10,
      price: 1,
      date: "2026-02-01",
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 10,
      price: 0.001,
      date: "2026-01-08",
    }),
  );
  // Hors fenêtre, soldé, doublon de dump, produit absent.
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 10,
      price: 2,
      date: "2025-01-01",
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 10,
      price: 2,
      date: "2026-01-02",
      price_is_discounted: true,
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 10,
      price: 2,
      date: "2026-01-02",
      duplicate_of: 123,
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 404,
      location: 10,
      price: 2,
      date: "2026-01-02",
    }),
  );
  // Catégorie non curée.
  prices.push(
    price({
      type: "PRODUCT",
      product: 6,
      location: 10,
      price: 2,
      date: "2026-01-02",
    }),
  );
  // CATEGORY : 3 magasins × 2 prix (4,5 €/kg de médiane).
  const categoryPrices = [
    [20, "2026-02-01", 2],
    [20, "2026-02-02", 3],
    [21, "2026-02-03", 4],
    [21, "2026-02-04", 5],
    [22, "2026-02-05", 6],
    [22, "2026-02-06", 7],
  ] as const;
  for (const [location, date, value] of categoryPrices) {
    prices.push(
      price({
        type: "CATEGORY",
        category_tag: "en:test-apples",
        price_per: "KILOGRAM",
        location,
        price: value,
        date,
      }),
    );
  }
  prices.push(
    price({
      type: "CATEGORY",
      category_tag: "en:test-apples",
      price_per: "KILOGRAM",
      labels_tags: ["en:organic"],
      location: 23,
      price: 9,
      date: "2026-02-07",
    }),
  );
  prices.push(
    price({
      type: "CATEGORY",
      category_tag: "en:test-apples",
      price_per: "UNIT",
      location: 20,
      price: 3,
      date: "2026-02-08",
    }),
  );
  prices.push(
    price({
      type: "CATEGORY",
      category_tag: "en:unknown",
      price_per: "KILOGRAM",
      location: 20,
      price: 3,
      date: "2026-02-08",
    }),
  );
  // Hors France et type inconnu.
  prices.push(
    price({
      type: "CATEGORY",
      category_tag: "en:test-apples",
      price_per: "KILOGRAM",
      location: 99,
      price: 3,
      date: "2026-02-08",
    }),
  );
  prices.push(
    price({
      type: "PRODUCT",
      product: 1,
      location: 99,
      price: 2,
      date: "2026-01-02",
    }),
  );
  prices.push(
    price({
      type: "OTHER",
      location: 10,
      price: 2,
      date: "2026-01-02",
    }),
  );

  test("compteurs de lecture, produits et catégories", async () => {
    const result = await aggregate({
      prices,
      products,
      frLocations: new Set([10, 11, 12, 20, 21, 22, 23]),
      curation,
      window: { from: "2026-01-01", to: "2026-12-31" },
    });

    expect(result.read).toEqual({
      total: prices.length,
      fr: 29,
      currency: 29,
      window: 26,
      matched: 23,
    });
    expect(result.refs).toHaveLength(2);
  });

  test("PRODUCT : cap, dédup, bio et diagnostics", async () => {
    const result = await aggregate({
      prices,
      products,
      frLocations: new Set([10, 11, 12, 20, 21, 22, 23]),
      curation,
      window: { from: "2026-01-01", to: "2026-12-31" },
    });
    const flour = result.refs.find((ref) => ref.item.ref === "flour")!;

    expect(flour.diagnostics).toMatchObject({
      matched: 15,
      excludedTag: 1,
      excludedQuantity: 1,
      excludedSanity: 1,
      excludedUnit: 0,
      conventional: 9,
      organic: 3,
    });

    const conventional = flour.qualities.find(
      (quality) => quality.quality === "conventional",
    )!;
    expect(conventional).toMatchObject({
      sampleCount: 6,
      allCount: 8,
      allMedian: 4,
      productCount: 2,
      storeCount: 2,
      median: 4,
      oneMedian: 3,
      stable: false,
      confidence: "C",
    });

    const organic = flour.qualities.find(
      (quality) => quality.quality === "organic",
    )!;
    expect(organic).toMatchObject({
      sampleCount: 3,
      productCount: 1,
      storeCount: 1,
      median: 8,
      stable: true,
      confidence: "C",
    });
  });

  test("CATEGORY : price_per, unité, bio sous le seuil", async () => {
    const result = await aggregate({
      prices,
      products,
      frLocations: new Set([10, 11, 12, 20, 21, 22, 23]),
      curation,
      window: { from: "2026-01-01", to: "2026-12-31" },
    });
    const apple = result.refs.find((ref) => ref.item.ref === "apple")!;

    expect(apple.diagnostics.matched).toBe(8);
    expect(apple.diagnostics.excludedUnit).toBe(1);
    expect(apple.qualities).toHaveLength(1);
    expect(apple.qualities[0]).toMatchObject({
      quality: "conventional",
      sampleCount: 6,
      productCount: null,
      storeCount: 3,
      median: 4.5,
      oneMedian: 4.5,
      stable: true,
      confidence: "C",
    });
  });

  test("barème D : les deux qualités sous minSample sont publiées", async () => {
    const result = await aggregate({
      prices,
      products,
      frLocations: new Set([10, 11, 12, 20, 21, 22, 23]),
      curation: { ...curation, minSample: 9 },
      window: { from: "2026-01-01", to: "2026-12-31" },
    });
    const flour = result.refs.find((ref) => ref.item.ref === "flour")!;
    expect(
      flour.qualities.map((quality) => [
        quality.quality,
        quality.sampleCount,
        quality.confidence,
      ]),
    ).toEqual([
      ["conventional", 6, "D"],
      ["organic", 3, "D"],
    ]);
  });
});

describe("validateurs", () => {
  const curation: Curation = {
    protocolVersion: PROTOCOL_VERSION,
    country: "FR",
    currency: "EUR",
    periodMonths: 24,
    minSample: 10,
    capPerProduct: 5,
    items: [
      {
        ref: "flour",
        name: "Farine",
        type: "sec",
        regime: "PRODUCT",
        categoryTag: "en:test-flours",
        unit: "kg",
        sanity: [0.1, 100],
        minQuantity: 0.5,
      },
    ],
  };
  const catalogueRefs = new Set(["flour"]);

  test("curation : ref inconnue et doublon", () => {
    const broken: Curation = {
      ...curation,
      items: [
        ...curation.items,
        { ...curation.items[0] },
        {
          ref: "unknown",
          name: "Inconnu",
          type: "autres",
          regime: "unpriced",
          reason: "composite",
        },
      ],
    };
    const issues = validateCuration(broken, catalogueRefs, "error");
    const errors = issues
      .filter((issue) => issue.level === "error")
      .map((issue) => issue.message);
    expect(errors.some((message) => message.includes("ref en double"))).toBe(
      true,
    );
    expect(
      errors.some((message) => message.includes("ref absente du catalogue")),
    ).toBe(true);
  });

  test("seed : p10 <= median <= p90 et seuils de confiance", () => {
    const row: SeedRow = {
      ref: "flour",
      country: "FR",
      currency: "EUR",
      quality: "conventional",
      pricePer: "kg",
      median: 1.2,
      p10: 0.8,
      p90: 2,
      sampleCount: 12,
      productCount: 2,
      storeCount: 2,
      periodFrom: "2025-01-01",
      periodTo: "2026-01-01",
      confidence: "C",
      source: "open-prices",
      sourceRef:
        "https://prices.openfoodfacts.org/data/prices.jsonl.gz@2026-11-23",
      snapshotDate: "2026-11-23",
      computedAt: "2026-11-24T00:00:00.000Z",
      protocolVersion: PROTOCOL_VERSION,
    };
    expect(validateSeed([row], { curation, catalogueRefs })).toHaveLength(0);

    const broken: SeedRow = { ...row, p10: 9, confidence: "A" };
    const errors = validateSeed([broken], { curation, catalogueRefs })
      .filter((issue) => issue.level === "error")
      .map((issue) => issue.message);
    expect(errors.some((message) => message.includes("p10 <= median"))).toBe(
      true,
    );
    expect(errors.some((message) => message.includes("A exige n >= 50"))).toBe(
      true,
    );
  });
});
