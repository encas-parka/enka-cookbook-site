import { describe, expect, test } from "bun:test";
import { filterSeedByCatalogue } from "./seed-filter.ts";

const row = (ref: string) => ({ ref, value: `v-${ref}` });

describe("filterSeedByCatalogue", () => {
  test("conserve les refs du catalogue et écarte les autres", () => {
    const seed = [row("aaaaaa"), row("bbbbbb"), row("cccccc")];
    const result = filterSeedByCatalogue(seed, new Set(["aaaaaa", "cccccc"]));

    expect(result.kept.map((r) => r.ref)).toEqual(["aaaaaa", "cccccc"]);
    expect(result.skipped.map((r) => r.ref)).toEqual(["bbbbbb"]);
  });

  test("catalogue vide : tout est écarté", () => {
    const seed = [row("aaaaaa"), row("bbbbbb")];
    const result = filterSeedByCatalogue(seed, new Set());

    expect(result.kept).toEqual([]);
    expect(result.skipped).toHaveLength(2);
  });

  test("aucune ref écartée quand le catalogue couvre le seed", () => {
    const seed = [row("aaaaaa")];
    const result = filterSeedByCatalogue(seed, new Set(["aaaaaa", "bbbbbb"]));

    expect(result.kept).toHaveLength(1);
    expect(result.skipped).toEqual([]);
  });

  test("préserve les lignes telles quelles, sans copie partielle", () => {
    const seed = [
      { ref: "aaaaaa", values: { energyKcal: null }, source: "ciqual" },
    ];
    const [kept] = filterSeedByCatalogue(seed, new Set(["aaaaaa"])).kept;

    expect(kept).toBe(seed[0]);
  });
});
