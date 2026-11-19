/**
 * Groupe de variantes d'une recette — domaine pur, calculé depuis l'index.
 *
 * Source unique de la topologie d'un groupe : remontée à la racine via
 * `rootRecipeId` puis collecte des enfants, profondeur limitée, garde anti-
 * cycle. Consommateurs : `RecipesStore.getVariantGroup` (API async historique)
 * et le résumé du footer des cartes (`summarizeVariantGroup`).
 *
 * La visibilité est une préoccupation de consommateur, jamais de la topologie :
 * `filterGroupForViewer` l'applique aux points d'entrée (store, résumé) via le
 * prédicat partagé `isVisibleToViewer`. La racine d'un groupe n'est jamais
 * filtrée — elle est l'ancrage du groupe, pas une entrée proposée.
 */

import type { RecipeIndexEntry } from "$lib/types/recipes.types";
import { isVisibleToViewer } from "$lib/utils/recipeUtils";

export interface VariantGroup {
  root: RecipeIndexEntry | null;
  /** Entrées du groupe, racine incluse. */
  variants: RecipeIndexEntry[];
  isRoot: boolean;
}

/**
 * Groupe complet de la recette, racine incluse. Port fidèle du parcours
 * historique du store : la racine est le plus proche ancêtre sans parent,
 * la collecte descend au plus `maxDepth` niveaux d'ancêtres intermédiaires.
 */
export function collectVariantGroup(
  index: ReadonlyMap<string, RecipeIndexEntry>,
  recipeId: string,
  maxDepth = 2,
): VariantGroup {
  const initial = index.get(recipeId);
  if (!initial) {
    return { root: null, variants: [], isRoot: false };
  }

  const allVariants = new Map<string, RecipeIndexEntry>();
  const visitedRoots = new Set<string>();

  let current = initial;
  while (current.rootRecipeId && !visitedRoots.has(current.rootRecipeId)) {
    visitedRoots.add(current.id);
    const parent = index.get(current.rootRecipeId);
    if (!parent) break;
    current = parent;
  }

  const root = current;
  allVariants.set(root.id, root);

  collectChildren(root.id, allVariants, new Set([root.id]), 0, maxDepth, index);

  return {
    root,
    variants: Array.from(allVariants.values()),
    isRoot: !initial.rootRecipeId || initial.rootRecipeId === initial.id,
  };
}

function collectChildren(
  rootId: string,
  collected: Map<string, RecipeIndexEntry>,
  visitedRoots: Set<string>,
  depth: number,
  maxDepth: number,
  index: ReadonlyMap<string, RecipeIndexEntry>,
): void {
  if (depth > maxDepth) return;

  for (const [uuid, recipe] of index) {
    if (collected.has(uuid)) continue;

    if (recipe.rootRecipeId === rootId) {
      collected.set(uuid, recipe);

      if (
        recipe.rootRecipeId &&
        recipe.rootRecipeId !== rootId &&
        !visitedRoots.has(recipe.rootRecipeId)
      ) {
        visitedRoots.add(recipe.rootRecipeId);
        collectChildren(
          recipe.rootRecipeId,
          collected,
          visitedRoots,
          depth + 1,
          maxDepth,
          index,
        );
      }
    }
  }
}

/** Groupe débarrassé des brouillons pour un visiteur (racine conservée). */
export function filterGroupForViewer(
  group: VariantGroup,
  isAuthenticated: boolean,
): VariantGroup {
  if (isAuthenticated) return group;
  const rootId = group.root?.id;
  return {
    ...group,
    variants: group.variants.filter(
      (entry) =>
        entry.id === rootId || isVisibleToViewer(entry, isAuthenticated),
    ),
  };
}

/** Résumé du groupe pour une carte : les autres versions visibles du groupe. */
export interface VariantSummary {
  root: RecipeIndexEntry | null;
  /** Autres versions visibles (courante exclue, brouillons filtrés pour un visiteur), triées par titre. */
  variants: RecipeIndexEntry[];
  count: number;
}

/**
 * Résumé synchrone pour le footer d'une carte — le même calcul que
 * `getVariantGroup`, sans promesse ni état, sur un instantané de l'index.
 */
export function summarizeVariantGroup(
  indexEntries: readonly RecipeIndexEntry[],
  recipeId: string,
  options: { isAuthenticated: boolean; maxDepth?: number },
): VariantSummary {
  const index = new Map(indexEntries.map((entry) => [entry.id, entry]));
  const group = filterGroupForViewer(
    collectVariantGroup(index, recipeId, options.maxDepth ?? 2),
    options.isAuthenticated,
  );

  const variants = group.variants
    .filter((entry) => entry.id !== recipeId)
    .sort((a, b) => a.title.localeCompare(b.title, "fr-FR"));

  return { root: group.root, variants, count: variants.length };
}
