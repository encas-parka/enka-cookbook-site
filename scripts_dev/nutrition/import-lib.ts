/**
 * nutrition/import-lib.ts — logique pure de l'import du seed nutrition.
 *
 * Séparée du script [import.ts](import.ts) pour être testable sans PocketBase
 * et sans exécuter le `main` au chargement. Le seed est indexé par `ref`
 * (unique) ; la collection `ingredient_nutrition` est possédée par le seed,
 * avec une nuance issue des fusions d'ingrédients :
 *
 * - une ligne de seed dont la ref n'est pas au catalogue est morte → purgée ;
 * - une ligne en base dont la ref est au catalogue mais absente du seed est
 *   **conservée** : une fusion a pu transférer la valeur de la ref absorbée
 *   vers la canonique, et le seed — construit avant la fusion — ne connaît pas
 *   encore cette canonique. La supprimer perdrait la valeur transférée.
 *
 * `values` est un JSON : PocketBase n'en garantit pas l'ordre des clés, la
 * comparaison passe donc par une sérialisation canonique triée.
 */

import type { SeedRow } from "./lib.ts";

export const BUSINESS_FIELDS = [
  "ref",
  "values",
  "source",
  "confidence",
] as const;

export interface ExistingNutritionRow {
  id: string;
  ref: string;
  values: unknown;
  source: string;
  confidence: string;
}

export interface ImportPlan {
  creates: SeedRow[];
  updates: Array<{ row: SeedRow; id: string }>;
  unchanged: number;
  /** Lignes en base dont la ref n'existe plus au catalogue — à purger. */
  stale: ExistingNutritionRow[];
  /** Lignes en base valides au catalogue mais hors seed — conservées. */
  outOfSeed: ExistingNutritionRow[];
  /** Nombre de lignes attendues en base après import (prune inclus). */
  expected: number;
}

/** Sérialisation stable : l'ordre des clés du JSON PocketBase n'est pas garanti. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonical(val)}`).join(",")}}`;
}

export function bodyOf(row: SeedRow): Record<string, unknown> {
  return {
    ref: row.ref,
    values: row.values,
    source: row.source,
    confidence: row.confidence,
  };
}

export function sameRow(
  row: SeedRow,
  existing: Record<string, unknown>,
): boolean {
  return BUSINESS_FIELDS.every(
    (field) =>
      canonical((row as unknown as Record<string, unknown>)[field]) ===
      canonical(existing[field]),
  );
}

/**
 * Diff seed ↔ base. `seed` doit déjà être filtré sur le catalogue.
 * `prune` décide du sort des lignes mortes (`stale`) ; `outOfSeed` est toujours
 * conservé et `expected` intègre les deux politiques.
 */
export function planImport(
  seed: readonly SeedRow[],
  existing: readonly ExistingNutritionRow[],
  catalogueRefs: ReadonlySet<string>,
  prune: boolean,
): ImportPlan {
  const existingByRef = new Map<string, ExistingNutritionRow>();
  for (const row of existing) existingByRef.set(row.ref, row);

  const seedRefs = new Set(seed.map((row) => row.ref));
  const creates: SeedRow[] = [];
  const updates: Array<{ row: SeedRow; id: string }> = [];
  let unchanged = 0;

  for (const row of seed) {
    const current = existingByRef.get(row.ref);
    if (!current) {
      creates.push(row);
    } else if (!sameRow(row, current as unknown as Record<string, unknown>)) {
      updates.push({ row, id: current.id });
    } else {
      unchanged++;
    }
  }

  const stale = existing.filter((row) => !catalogueRefs.has(row.ref));
  const outOfSeed = existing.filter(
    (row) => catalogueRefs.has(row.ref) && !seedRefs.has(row.ref),
  );

  const expected = seed.length + outOfSeed.length + (prune ? 0 : stale.length);

  return { creates, updates, unchanged, stale, outOfSeed, expected };
}
