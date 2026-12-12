/**
 * Fusions de produits (liste de courses) projetées en lecture seule vers la
 * page recettes : map `ingredientRef` source → nom du produit cible.
 *
 * Le merge produit ne réécrit jamais les recettes ni `meals` : la carte
 * recette lit cette map pour signaler qu'un ingrédient est acheté remplacé
 * par un autre. Source des lignes : les records bruts `db.products` de
 * l'event (cache local, synchronisé par le scope produits) — sur un cache
 * froid jamais synchronisé, la map est simplement vide et aucune mention
 * ne s'affiche.
 *
 * Règles :
 * - seule une ligne avec `mergedInto` et un `ingredientRef` non vide est
 *   une source de fusion (les produits manuels, sans ref d'ingrédient,
 *   ne peuvent pas désigner une ligne de recette) ;
 * - le nom de la cible est résolu par l'id `mergedInto` dans le même lot ;
 *   cible absente ou nom vide → pas d'entrée ;
 * - au plus un merge par produit source (`mergedInto` unique), et la
 *   cible n'est jamais elle-même fusionnée (garde de `mergeProducts`) :
 *   la map est toujours en un seul saut.
 */

export interface ProductMergeRow {
  id: string;
  ingredientRef?: string | null;
  mergedInto?: string | null;
  productName?: string | null;
}

export function buildMergedTargetsByRef(
  rows: readonly ProductMergeRow[],
): Map<string, string> {
  const nameById = new Map<string, string>();
  for (const row of rows) {
    const name = row.productName?.trim() ?? "";
    if (name) nameById.set(row.id, name);
  }

  const targets = new Map<string, string>();
  for (const row of rows) {
    const targetId = row.mergedInto?.trim() ?? "";
    const sourceRef = row.ingredientRef?.trim() ?? "";
    if (!targetId || !sourceRef) continue;
    const targetName = nameById.get(targetId);
    if (!targetName || targets.has(sourceRef)) continue;
    targets.set(sourceRef, targetName);
  }
  return targets;
}
