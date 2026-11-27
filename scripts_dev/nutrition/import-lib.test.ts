import { describe, expect, test } from "bun:test";
import {
  bodyOf,
  canonical,
  planImport,
  sameRow,
  type ExistingNutritionRow,
} from "./import-lib.ts";
import type { SeedRow } from "./lib.ts";

const values = {
  energyKcal: 52,
  proteinG: 0.3,
  carbohydrateG: 14,
  sugarsG: 10,
  fatG: 0.2,
  saturatedFatG: 0,
  fiberG: 2.4,
  saltG: 0,
};

const catalogue = new Set(["aaaaaa", "bbbbbb", "canon1"]);

const seedRow = (ref: string, overrides: Partial<SeedRow> = {}): SeedRow => ({
  ref,
  values,
  source: "ciqual",
  confidence: "A",
  ...overrides,
});

const existingRow = (
  ref: string,
  overrides: Partial<ExistingNutritionRow> = {},
): ExistingNutritionRow => ({
  id: `id-${ref}`,
  ref,
  values,
  source: "ciqual",
  confidence: "A",
  ...overrides,
});

describe("canonical", () => {
  test("ignore l'ordre des clés", () => {
    const a = { proteinG: 1, energyKcal: 2 };
    const b = { energyKcal: 2, proteinG: 1 };
    expect(canonical(a)).toBe(canonical(b));
  });

  test("distingue null d'une valeur mesurée", () => {
    expect(canonical({ energyKcal: null })).not.toBe(
      canonical({ energyKcal: 0 }),
    );
  });
});

describe("sameRow", () => {
  test("vrai quand les champs métier sont identiques, ordre des clés compris", () => {
    const reordered = Object.fromEntries(
      Object.entries(values).reverse(),
    ) as unknown as ExistingNutritionRow["values"];
    expect(
      sameRow(seedRow("aaaaaa"), {
        ...existingRow("aaaaaa"),
        values: reordered,
      }),
    ).toBe(true);
  });

  test("faux quand une valeur ou la source diffère", () => {
    expect(
      sameRow(seedRow("aaaaaa"), {
        ...existingRow("aaaaaa"),
        values: { ...values, energyKcal: 53 },
      }),
    ).toBe(false);
    expect(
      sameRow(seedRow("aaaaaa"), {
        ...existingRow("aaaaaa"),
        source: "off",
      }),
    ).toBe(false);
  });
});

describe("planImport", () => {
  test("base vide : tout est création", () => {
    const plan = planImport(
      [seedRow("aaaaaa"), seedRow("bbbbbb")],
      [],
      catalogue,
      true,
    );
    expect(plan.creates.map((r) => r.ref)).toEqual(["aaaaaa", "bbbbbb"]);
    expect(plan.updates).toEqual([]);
    expect(plan.unchanged).toBe(0);
    expect(plan.stale).toEqual([]);
    expect(plan.outOfSeed).toEqual([]);
    expect(plan.expected).toBe(2);
  });

  test("identiques : aucune écriture", () => {
    const plan = planImport(
      [seedRow("aaaaaa")],
      [existingRow("aaaaaa")],
      catalogue,
      true,
    );
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.unchanged).toBe(1);
    expect(plan.stale).toEqual([]);
    expect(plan.expected).toBe(1);
  });

  test("valeurs différentes : mise à jour par id existant", () => {
    const plan = planImport(
      [seedRow("aaaaaa", { confidence: "B" })],
      [existingRow("aaaaaa")],
      catalogue,
      true,
    );
    expect(plan.updates).toEqual([
      { row: seedRow("aaaaaa", { confidence: "B" }), id: "id-aaaaaa" },
    ]);
    expect(plan.expected).toBe(1);
  });

  test("ligne en base dont la ref a disparu du catalogue : morte, purgée", () => {
    const plan = planImport(
      [seedRow("aaaaaa")],
      [existingRow("aaaaaa"), existingRow("ghost1")],
      catalogue,
      true,
    );
    expect(plan.stale.map((r) => r.ref)).toEqual(["ghost1"]);
    expect(plan.expected).toBe(1);
  });

  test("ligne valide au catalogue mais hors seed : conservée (transfert de fusion)", () => {
    const plan = planImport(
      [seedRow("aaaaaa")],
      [existingRow("aaaaaa"), existingRow("canon1")],
      catalogue,
      true,
    );
    expect(plan.stale).toEqual([]);
    expect(plan.outOfSeed.map((r) => r.ref)).toEqual(["canon1"]);
    expect(plan.expected).toBe(2);
  });

  test("sans prune : les lignes mortes sont conservées et comptées", () => {
    const plan = planImport(
      [seedRow("aaaaaa")],
      [existingRow("ghost1")],
      catalogue,
      false,
    );
    expect(plan.stale.map((r) => r.ref)).toEqual(["ghost1"]);
    expect(plan.expected).toBe(2);
  });

  test("seed filtré en amont : les refs écartées ne sont ni créées ni mises à jour", () => {
    const filtered = [seedRow("aaaaaa")];
    const plan = planImport(filtered, [existingRow("ghost1")], catalogue, true);
    expect(plan.creates.map((r) => r.ref)).toEqual(["aaaaaa"]);
    expect(plan.stale.map((r) => r.ref)).toEqual(["ghost1"]);
    expect(plan.expected).toBe(1);
  });
});

describe("bodyOf", () => {
  test("ne publie que les champs métier", () => {
    expect(bodyOf(seedRow("aaaaaa"))).toEqual({
      ref: "aaaaaa",
      values,
      source: "ciqual",
      confidence: "A",
    });
  });
});
