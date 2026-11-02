/**
 * Fixtures de non-régression du détecteur de cycles.
 *
 * Elles existent parce que le script s'est déjà trompé deux fois en cours
 * d'écriture : un faux négatif (clés relatives contre arêtes absolues, « 0
 * cycle ») et un faux positif (imports dynamiques comptés, SCC fantôme de 135
 * fichiers). Un « aucun cycle » n'a de valeur que si un cas rouge est prouvé
 * rouge à côté.
 */

import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { analyze, gate, signature, type Baseline } from "./check-cycles";

const FIXTURES = join(import.meta.dir, "__fixtures__");
const NO_ALIASES = new Map<string, string>();

const analyzeFixture = (name: string) =>
  analyze(join(FIXTURES, name), NO_ALIASES);
const EMPTY_BASELINE: Baseline = { tolerated: [] };

describe("analyze — détection", () => {
  it("détecte un cycle runtime entre deux modules TS", () => {
    const report = analyzeFixture("runtime-cycle");
    expect(report.sccs).toHaveLength(1);
    expect(report.sccs[0].kind).toBe("runtime");
    expect(report.sccs[0].members).toEqual(["a.ts", "b.ts"]);
  });

  it("ne signale rien sur un DAG", () => {
    const report = analyzeFixture("dag");
    expect(report.fileCount).toBe(2);
    expect(report.sccs).toHaveLength(0);
  });

  it("lit les imports à l'intérieur des .svelte", () => {
    const report = analyzeFixture("svelte-cycle");
    expect(report.sccs).toHaveLength(1);
    const members = report.sccs[0].members;
    expect(members).toContain("Comp.svelte");
    expect(members).toContain("helper.ts");
  });
});

describe("analyze — classification type-only", () => {
  it("classe un cycle d'imports `import type` en type-only", () => {
    const report = analyzeFixture("type-only");
    expect(report.sccs).toHaveLength(1);
    expect(report.sccs[0].kind).toBe("type-only");
  });
});

describe("gate — baseline", () => {
  it("signale un cycle runtime absent de la baseline", () => {
    const report = analyzeFixture("runtime-cycle");
    const result = gate(report, EMPTY_BASELINE);
    expect(result.newCycles).toHaveLength(1);
    expect(result.toleratedCount).toBe(0);
  });

  it("tolère un cycle présent dans la baseline", () => {
    const report = analyzeFixture("runtime-cycle");
    const baseline: Baseline = {
      tolerated: [{ cycle: report.sccs[0].members, reason: "fixture" }],
    };
    const result = gate(report, baseline);
    expect(result.newCycles).toHaveLength(0);
    expect(result.toleratedCount).toBe(1);
    expect(result.staleEntries).toHaveLength(0);
  });

  it("signale une entrée de baseline devenue inutile", () => {
    const baseline: Baseline = {
      tolerated: [{ cycle: ["x.ts", "y.ts"], reason: "cycle cassé" }],
    };
    const result = gate(analyzeFixture("dag"), baseline);
    expect(result.newCycles).toHaveLength(0);
    expect(result.staleEntries).toHaveLength(1);
  });

  it("ne gate jamais un cycle type-only", () => {
    const result = gate(analyzeFixture("type-only"), EMPTY_BASELINE);
    expect(result.newCycles).toHaveLength(0);
    expect(result.typeOnly).toHaveLength(1);
  });
});

describe("signature", () => {
  it("est insensible à l'ordre des membres", () => {
    expect(signature(["b.ts", "a.ts"])).toBe(signature(["a.ts", "b.ts"]));
  });
});
