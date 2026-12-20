/**
 * recipe-reference.ts — Données de référence quasi-statiques pour les recettes
 *
 * Ces listes sont stables et rarement modifiées. Elles sont définies en
 * constantes TS plutôt qu'en collection PB pour éviter la complexité du
 * pb-sync (delta sync, SSE) pour des données qui changent une fois par an.
 *
 * Les ajouts utilisateur sont persistés dans db.catalog (local).
 *
 * @module data/recipe-reference
 */

// =============================================================================
// RÉGIMES ALIMENTAIRES (4 items)
// =============================================================================

/**
 * Liste de référence des régimes alimentaires.
 * Les ajouts utilisateur sont stockés dans `db.catalog` (clé: "custom-regimes").
 */
export const DEFAULT_REGIMES: readonly string[] = [
  "vegan",
  "vegetarien",
  "sans-gluten",
  "sans-lactose",
] as const;

// =============================================================================
// UTILITAIRES DE FUSION
// =============================================================================

/**
 * Fusionne la liste par défaut avec les ajouts utilisateur depuis db.catalog.
 */
export function mergeWithCustom(
  defaults: readonly string[],
  custom: string[] | undefined,
): string[] {
  if (!custom || custom.length === 0) {
    return [...defaults];
  }
  const seen = new Set(defaults);
  const result = [...defaults];
  for (const item of custom) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result.sort((a, b) => a.localeCompare(b, "fr"));
}
