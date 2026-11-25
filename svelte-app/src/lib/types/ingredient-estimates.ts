/**
 * Types partagés du cache et des calculs « nutrition et coût » d'une recette.
 *
 * Le cache ne conserve que les champs utiles à l'UI : les compteurs
 * d'échantillon (`sampleCount`, `productCount`, `storeCount`) ne sont ni
 * fetchés, ni stockés, ni affichés. `confidence` reste présent : il sert à
 * calculer le niveau de confiance agrégé, jamais à afficher une lettre.
 *
 * Les types générés PocketBase restent la source des champs de collection ;
 * ce module ne fait que les restreindre et nommer les formes de calcul.
 */

import type {
  IngredientNutritionRecord,
  IngredientNutritionSourceOptions,
  IngredientNutritionConfidenceOptions,
  IngredientPricesRecord,
  IngredientPricesQualityOptions,
  IngredientPricesPricePerOptions,
  IngredientPricesConfidenceOptions,
} from "./pb-generated";

// =============================================================================
// VALEURS NUTRITIONNELLES (base 100 g, null = non mesuré)
// =============================================================================

/** Les 8 nutriments du contrat `ingredient_nutrition.values`, pour 100 g. */
export interface NutritionValues {
  energyKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  sugarsG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  fiberG: number | null;
  saltG: number | null;
}

export type NutritionSource = IngredientNutritionSourceOptions;
export type NutritionConfidence = IngredientNutritionConfidenceOptions;
export type PriceQuality = IngredientPricesQualityOptions;
export type PricePer = IngredientPricesPricePerOptions;
export type PriceConfidence = IngredientPricesConfidenceOptions;

/** Niveau agrégé affiché dans le volet prix. Jamais la lettre de grade. */
export type EstimateConfidence = "haute" | "moyenne" | "basse";

// =============================================================================
// LIGNES DE CACHE
// =============================================================================

/** Sous-ensemble fetché de `ingredient_nutrition`, clé métier `ref`. */
export type CachedIngredientNutrition = Pick<
  IngredientNutritionRecord<NutritionValues>,
  "id" | "ref" | "values" | "source" | "confidence" | "updated"
>;

/**
 * Sous-ensemble fetché de `ingredient_prices`, clé métier `ref × quality`.
 * Aucun compteur d'échantillon, aucun compte de produits ou de magasins.
 */
export type CachedIngredientPrice = Pick<
  IngredientPricesRecord,
  | "id"
  | "ref"
  | "country"
  | "currency"
  | "quality"
  | "pricePer"
  | "median"
  | "p10"
  | "p90"
  | "confidence"
  | "snapshotDate"
  | "updated"
>;

// =============================================================================
// RÉSULTATS DE CALCUL
// =============================================================================

export type MissingReason =
  | "no-data"
  | "unit-incompatible"
  | "no-conversion"
  | "unquantified"
  | "zero-quantity";

export interface MissingIngredient {
  ref: string;
  name: string;
  reason: MissingReason;
}

export interface NutrientEstimate {
  /** Valeur par couvert, ou null si aucun ingrédient inclus n'a la donnée. */
  perCover: number | null;
  /** Au moins un ingrédient inclus a `null` pour ce nutriment : total partiel. */
  partial: boolean;
}

export interface NutritionEstimate {
  values: Record<keyof NutritionValues, NutrientEstimate>;
  /** Ingrédients avec une ligne nutrition et une quantité convertible en g. */
  includedCount: number;
  /** Ingrédients chiffrables (hors « au goût »). */
  countableCount: number;
  /** Ingrédients chiffrables non inclus, avec leur motif. */
  missing: MissingIngredient[];
  /** Ingrédients « au goût » : non chiffrables par nature, hors dénominateur. */
  unquantified: MissingIngredient[];
}

export interface PriceLineValue {
  pricePer: PricePer;
  /** Prix unitaire médian tel que stocké (€/kg, €/l ou €/unité). */
  unitPrice: number;
  /** Coût de la quantité utilisée, dans la devise de la ligne. */
  cost: number;
}

export interface PriceLine {
  ref: string;
  name: string;
  /** Quantité normalisée de la recette (grammes, millilitres ou unités). */
  quantity: number;
  /** Unité normalisée de la recette. */
  unit: string;
  byQuality: Record<PriceQuality, PriceLineValue | null>;
  missingReason: Partial<Record<PriceQuality, MissingReason>>;
}

export interface PriceQualityEstimate {
  quality: PriceQuality;
  medianTotal: number | null;
  p10Total: number | null;
  p90Total: number | null;
  medianPerCover: number | null;
  p10PerCover: number | null;
  p90PerCover: number | null;
  includedCount: number;
  countableCount: number;
  missing: MissingIngredient[];
  unquantified: MissingIngredient[];
  confidence: EstimateConfidence | null;
}

/** Médiane et bornes d'un coût, pour un nombre de couverts donné. */
export interface CostTotals {
  median: number | null;
  p10: number | null;
  p90: number | null;
}

/** Coûts par qualité d'estimation — les deux qualités sont toujours exposées. */
export type CostTotalsByQuality = Record<PriceQuality, CostTotals>;

export interface PriceEstimate {
  byQuality: Record<PriceQuality, PriceQualityEstimate>;
  /** Détail par ingrédient, les deux qualités toujours présentes. */
  lines: PriceLine[];
  country: string;
  currency: string;
  /** Snapshot le plus récent des lignes utilisées, format PocketBase. */
  snapshotDate: string | null;
}
