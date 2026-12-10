/**
 * Calcul pur « nutrition et coût » d'une recette.
 *
 * La recette ne copie aucune valeur : les lignes de cache sont jointes par
 * `ref` (nutrition : une par ref ; prix : une par ref × qualité d'estimation).
 * Le module ne fait que produire les agrégats affichés par la fiche :
 *
 * - Nutrition : `Σ(grammes × valeur / 100) / couverts`, les `null` propagés
 *   (jamais remplacés par zéro), la couverture et les motifs de non-calcul.
 * - Prix : pour chaque qualité indépendamment, `Σ(quantité × prix) / couverts`,
 *   la médiane et la fourchette estimée (p10–p90), la couverture et le niveau
 *   de confiance agrégé.
 *
 * Invariants :
 * - `plate` ≤ 0 ou non fini → 1 (jamais de division par zéro) ;
 * - les lignes « au goût » sont non chiffrables par nature : hors dénominateur
 *   de couverture et listées à part (`unquantified`) ;
 * - les consommables non-alimentaires (`type === "non-alimentaire"`) n'ont
 *   aucune donnée nutritionnelle à manquer : hors dénominateur et hors
 *   listes en nutrition. En prix, aucune exception : valorisés quand une
 *   ligne de prix existe, manquants génériques sinon.
 * - une ligne sans donnée, sans conversion ou de quantité nulle n'est jamais
 *   zéro : elle est `missing`, avec son motif, et reste dans le dénominateur ;
 * - les totaux p10/p90 sont `null` dès qu'une ligne incluse n'a pas de borne
 *   finie : on ne comble pas un trou par la médiane.
 *
 * Purement fonctionnel : aucune dépendance Dexie, PocketBase, Svelte ou DOM.
 */

import type { RecipeIngredient } from "$lib/types/recipes.types";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
  EstimateConfidence,
  MissingIngredient,
  MissingReason,
  NutrientEstimate,
  NutritionEstimate,
  NutritionValues,
  PriceEstimate,
  PriceLine,
  PriceLineValue,
  PriceQuality,
  PriceQualityEstimate,
} from "$lib/types/ingredient-estimates";
import {
  isUnquantifiedUnit,
  toGrams,
  toPriceQuantity,
} from "./ingredient-quantities";

// =============================================================================
// INVARIANTS COMMUNS
// =============================================================================

/** Nombre de couverts servant de diviseur : `plate > 0` sinon 1. */
function coverDivisor(plate: number): number {
  return Number.isFinite(plate) && plate > 0 ? plate : 1;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// =============================================================================
// NUTRITION
// =============================================================================

/** Les 8 nutriments du contrat, dans l'ordre de `NutritionValues`. */
const NUTRIENT_KEYS: readonly (keyof NutritionValues)[] = [
  "energyKcal",
  "proteinG",
  "carbohydrateG",
  "sugarsG",
  "fatG",
  "saturatedFatG",
  "fiberG",
  "saltG",
];

/**
 * Estimation nutritionnelle par couvert.
 *
 * `partial` signale qu'au moins un ingrédient inclus n'a pas la valeur : le
 * total est alors un minimum (`≥`), jamais un total complet. Si aucun
 * ingrédient inclus n'a la valeur, `perCover` reste `null` (« non renseigné »).
 */
export function computeNutritionEstimate(
  ingredients: RecipeIngredient[],
  plate: number,
  rows: CachedIngredientNutrition[],
): NutritionEstimate {
  const divisor = coverDivisor(plate);

  // Une ligne par ref (index unique) ; une ref vide ne joint rien.
  const rowByRef = new Map<string, CachedIngredientNutrition>();
  for (const row of rows) {
    if (row.ref) rowByRef.set(row.ref, row);
  }

  const sums = new Map<keyof NutritionValues, number>();
  const measured = new Map<keyof NutritionValues, boolean>();
  const hasNull = new Map<keyof NutritionValues, boolean>();
  for (const key of NUTRIENT_KEYS) {
    sums.set(key, 0);
    measured.set(key, false);
    hasNull.set(key, false);
  }

  const missing: MissingIngredient[] = [];
  const unquantified: MissingIngredient[] = [];
  let countableCount = 0;
  let includedCount = 0;

  for (const ingredient of ingredients) {
    const ref = ingredient.ref ?? "";
    const name = ingredient.name ?? "";

    // Consommable non-alimentaire (papier aluminium, brochette…) : hors
    // dénominateur et hors listes — il n'y a aucune donnée à manquer.
    if (ingredient.type === "non-alimentaire") continue;

    if (isUnquantifiedUnit(ingredient.normalizedUnit)) {
      unquantified.push({ ref, name, reason: "unquantified" });
      continue;
    }
    countableCount += 1;

    const grams = toGrams(ingredient);
    if (!grams.ok) {
      missing.push({ ref, name, reason: grams.reason });
      continue;
    }

    const values = ref ? rowByRef.get(ref)?.values : undefined;
    if (!values) {
      missing.push({ ref, name, reason: "no-data" });
      continue;
    }

    includedCount += 1;
    for (const key of NUTRIENT_KEYS) {
      const value = values[key];
      if (!isFiniteNumber(value)) {
        hasNull.set(key, true);
        continue;
      }
      sums.set(key, (sums.get(key) ?? 0) + (grams.grams * value) / 100);
      measured.set(key, true);
    }
  }

  const values = {} as Record<keyof NutritionValues, NutrientEstimate>;
  for (const key of NUTRIENT_KEYS) {
    values[key] = {
      perCover: measured.get(key) ? (sums.get(key) ?? 0) / divisor : null,
      partial: hasNull.get(key) ?? false,
    };
  }

  return {
    values,
    includedCount,
    countableCount,
    missing,
    unquantified,
  };
}

// =============================================================================
// PRIX
// =============================================================================

/** Les deux qualités d'estimation, toujours présentes dans le résultat. */
const PRICE_QUALITIES: readonly PriceQuality[] = ["conventional", "organic"];

interface QualityAccumulator {
  includedCount: number;
  medianTotal: number;
  p10Total: number;
  p90Total: number;
  /** Faux dès qu'une ligne incluse n'a pas de borne finie. */
  p10Complete: boolean;
  p90Complete: boolean;
  /** Au moins une ligne incluse de grade D : la confiance tombe à « basse ». */
  hasGradeD: boolean;
  missing: MissingIngredient[];
  unquantified: MissingIngredient[];
}

function emptyAccumulator(): QualityAccumulator {
  return {
    includedCount: 0,
    medianTotal: 0,
    p10Total: 0,
    p90Total: 0,
    p10Complete: true,
    p90Complete: true,
    hasGradeD: false,
    missing: [],
    unquantified: [],
  };
}

/**
 * Confiance agrégée d'une qualité : `null` sans ligne incluse, sinon le barème
 * `haute` (aucune ligne D, couverture ≥ 0,9), `moyenne` (aucune D, ≥ 0,7),
 * `basse` (au moins une D ou couverture insuffisante). Jamais de lettre.
 */
function confidenceFor(
  includedCount: number,
  countableCount: number,
  hasGradeD: boolean,
): EstimateConfidence | null {
  if (includedCount === 0) return null;
  const coverage = countableCount > 0 ? includedCount / countableCount : null;
  if (!hasGradeD && coverage !== null && coverage >= 0.9) return "haute";
  if (!hasGradeD && coverage !== null && coverage >= 0.7) return "moyenne";
  return "basse";
}

/**
 * Estimation du coût de la recette, qualité par qualité.
 *
 * `lines` détaille **toutes** les lignes de la recette dans l'ordre, les deux
 * qualités toujours présentes ; une qualité absente vaut `null` et porte son
 * motif. Les totaux sont des sommes de médianes (resp. p10, p90) par ligne : ce
 * ne sont pas des médianes statistiques, d'où le vocabulaire « fourchette
 * estimée » côté UI.
 */
export function computePriceEstimate(
  ingredients: RecipeIngredient[],
  plate: number,
  rows: CachedIngredientPrice[],
): PriceEstimate {
  const divisor = coverDivisor(plate);

  const rowByRefQuality = new Map<string, CachedIngredientPrice>();
  for (const row of rows) {
    if (row.ref) rowByRefQuality.set(`${row.ref}\u0000${row.quality}`, row);
  }

  const accumulators = new Map<PriceQuality, QualityAccumulator>();
  for (const quality of PRICE_QUALITIES) {
    accumulators.set(quality, emptyAccumulator());
  }

  const lines: PriceLine[] = [];
  const includedRows: CachedIngredientPrice[] = [];
  let countableCount = 0;

  for (const ingredient of ingredients) {
    const ref = ingredient.ref ?? "";
    const name = ingredient.name ?? "";
    const quantity = ingredient.normalizedQuantity;
    const unit = ingredient.normalizedUnit ?? "";
    const byQuality: Record<PriceQuality, PriceLineValue | null> = {
      conventional: null,
      organic: null,
    };
    const missingReason: Partial<Record<PriceQuality, MissingReason>> = {};

    if (isUnquantifiedUnit(unit)) {
      for (const quality of PRICE_QUALITIES) {
        accumulators
          .get(quality)
          ?.unquantified.push({ ref, name, reason: "unquantified" });
        missingReason[quality] = "unquantified";
      }
      lines.push({ ref, name, quantity, unit, byQuality, missingReason });
      continue;
    }

    countableCount += 1;

    for (const quality of PRICE_QUALITIES) {
      const accumulator = accumulators.get(quality);
      if (!accumulator) continue;

      const row = ref
        ? rowByRefQuality.get(`${ref}\u0000${quality}`)
        : undefined;
      if (!row) {
        missingReason[quality] = "no-data";
        accumulator.missing.push({ ref, name, reason: "no-data" });
        continue;
      }

      if (!isFiniteNumber(row.median)) {
        missingReason[quality] = "no-data";
        accumulator.missing.push({ ref, name, reason: "no-data" });
        continue;
      }

      const priced = toPriceQuantity(ingredient, row.pricePer);
      if (!priced.ok) {
        missingReason[quality] = priced.reason;
        accumulator.missing.push({ ref, name, reason: priced.reason });
        continue;
      }

      byQuality[quality] = {
        pricePer: row.pricePer,
        unitPrice: row.median,
        cost: priced.quantity * row.median,
      };

      accumulator.includedCount += 1;
      accumulator.medianTotal += priced.quantity * row.median;
      if (isFiniteNumber(row.p10)) {
        accumulator.p10Total += priced.quantity * row.p10;
      } else {
        accumulator.p10Complete = false;
      }
      if (isFiniteNumber(row.p90)) {
        accumulator.p90Total += priced.quantity * row.p90;
      } else {
        accumulator.p90Complete = false;
      }
      if (row.confidence === "D") accumulator.hasGradeD = true;
      includedRows.push(row);
    }

    lines.push({ ref, name, quantity, unit, byQuality, missingReason });
  }

  const byQuality = {} as Record<PriceQuality, PriceQualityEstimate>;
  for (const quality of PRICE_QUALITIES) {
    const accumulator = accumulators.get(quality) ?? emptyAccumulator();
    const included = accumulator.includedCount > 0;
    byQuality[quality] = {
      quality,
      medianTotal: included ? accumulator.medianTotal : null,
      p10Total:
        included && accumulator.p10Complete ? accumulator.p10Total : null,
      p90Total:
        included && accumulator.p90Complete ? accumulator.p90Total : null,
      medianPerCover: included ? accumulator.medianTotal / divisor : null,
      p10PerCover:
        included && accumulator.p10Complete
          ? accumulator.p10Total / divisor
          : null,
      p90PerCover:
        included && accumulator.p90Complete
          ? accumulator.p90Total / divisor
          : null,
      includedCount: accumulator.includedCount,
      countableCount,
      missing: accumulator.missing,
      unquantified: accumulator.unquantified,
      confidence: confidenceFor(
        accumulator.includedCount,
        countableCount,
        accumulator.hasGradeD,
      ),
    };
  }

  let snapshotDate: string | null = null;
  for (const row of includedRows) {
    if (
      typeof row.snapshotDate === "string" &&
      row.snapshotDate > (snapshotDate ?? "")
    ) {
      snapshotDate = row.snapshotDate;
    }
  }

  const firstRow = rows[0];

  return {
    byQuality,
    lines,
    country: firstRow?.country || "FR",
    currency: firstRow?.currency || "EUR",
    snapshotDate,
  };
}

// =============================================================================
// SCALING DES COUVERTS
// =============================================================================

/**
 * Coût pour `servings` couverts à partir d'un total établi pour `plate`.
 *
 * Le coût par couvert est invariant : scaling et division s'annulent. `null`
 * se propage ; un nombre de couverts non fini ou ≤ 0 reste non calculable, et
 * `plate` ≤ 0 retombe sur 1 (même garde que les agrégats).
 */
export function totalForServings(
  perRecipeTotal: number | null,
  plate: number,
  servings: number,
): number | null {
  if (perRecipeTotal === null || !Number.isFinite(perRecipeTotal)) return null;
  if (!Number.isFinite(servings) || servings <= 0) return null;
  return (perRecipeTotal * servings) / coverDivisor(plate);
}
