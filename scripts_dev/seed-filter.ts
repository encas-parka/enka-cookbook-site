/**
 * seed-filter.ts — filtre commun aux imports de seeds adossés au catalogue.
 *
 * Les seeds `ingredient_prices` et `ingredient_nutrition` sont indexés par
 * `ref`, la clé de jointure du catalogue `ingredients`. Un seed est construit
 * contre un état donné du catalogue ; après une fusion d'ingrédients, il peut
 * encore porter des refs que le catalogue ne contient plus.
 *
 * Importer ces refs recréerait des lignes dérivées sans ingrédient (données
 * mortes, jamais lues par l'app mais visibles dans les comptages et audits).
 * Ce filtre les écarte : seules les refs présentes dans le catalogue sont
 * importées.
 *
 * Pur : aucune dépendance PocketBase. Testé dans `seed-filter.test.ts`.
 */

export interface RefRow {
  ref: string;
}

export interface SeedFilterResult<T extends RefRow> {
  kept: T[];
  skipped: T[];
}

export function filterSeedByCatalogue<T extends RefRow>(
  seed: readonly T[],
  catalogueRefs: ReadonlySet<string>,
): SeedFilterResult<T> {
  const kept: T[] = [];
  const skipped: T[] = [];
  for (const row of seed) {
    if (catalogueRefs.has(row.ref)) kept.push(row);
    else skipped.push(row);
  }
  return { kept, skipped };
}
