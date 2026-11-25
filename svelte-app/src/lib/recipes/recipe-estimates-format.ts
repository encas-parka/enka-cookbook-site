/**
 * Formatage français des estimations « nutrition et coût » d'une recette.
 *
 * Module de présentation pur : aucune dépendance store, service, Dexie ou
 * réseau. Les règles viennent de la spec (`.scratch/tracker/
 * 26-11-25_nutrition-cout-recette/spec.md`) :
 *
 * - **Énergie** : arrondie au multiple de 5 kcal. Un total partiel (un
 *   ingrédient inclus a `null`) est un plancher : on arrondit alors vers le
 *   bas, sinon `≥ 53,4` deviendrait `≥ 55` et surestimerait le minimum.
 *   Préfixe `≈` (valeur approchée) ou `≥` (minimum).
 * - **Grammes** : une décimale sous 10 g, à l'unité au-dessus. L'arrondi est
 *   fait avant le choix de la précision, pour ne pas afficher « 10,0 ».
 * - **Coût par couvert** : deux décimales.
 * - **Coût total** (et coût de ligne) : deux décimales sous 10 €, à l'euro
 *   au-dessus.
 * - **Prix unitaire** : deux décimales + unité de référence (`3,49 €/kg`).
 * - **Date de snapshot** : `JJ/MM/AAAA`, lue depuis le format PocketBase
 *   (`YYYY-MM-DD HH:mm:ss.sssZ`).
 *
 * Tous les espaces produits par `Intl` (fines insécables de groupement et de
 * devise) sont normalisés en espace simple : le texte reste stable pour les
 * tests et les lecteurs d'écran. Un `null` s'affiche toujours « — », jamais
 * zéro : une donnée absente n'est pas une absence de nutriment ni un prix nul.
 */

import type {
  EstimateConfidence,
  MissingReason,
  PricePer,
  PriceQuality,
} from "$lib/types/ingredient-estimates";

const integerFormat = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 0,
});

const oneDecimalFormat = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const twoDecimalsFormat = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const quantityFormat = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 2,
});

/** Espace simple partout : le texte rendu ne dépend pas de l'ICU du runtime. */
function plain(text: string): string {
  return text.replace(/[\u00a0\u202f]/g, " ");
}

/** `approx` : arrondi au plus proche. `at-least` : plancher (total partiel). */
export type KcalRounding = "approx" | "at-least";

/**
 * Arrondit au multiple de 5 kcal le plus proche, ou inférieur pour un
 * plancher (`at-least`).
 */
export function roundKcal(
  value: number,
  rounding: KcalRounding = "approx",
): number {
  return rounding === "at-least"
    ? Math.floor(value / 5) * 5
    : Math.round(value / 5) * 5;
}

/**
 * Énergie par couvert : `≈ 55` ou `≥ 50`. `null` → `—` (jamais `≈ 0`).
 */
export function formatKcal(
  value: number | null,
  rounding: KcalRounding = "approx",
): string {
  if (value === null) return "—";
  const prefix = rounding === "at-least" ? "≥" : "≈";
  return `${prefix} ${plain(integerFormat.format(roundKcal(value, rounding)))}`;
}

/**
 * Masse en grammes : une décimale sous 10 g, à l'unité au-dessus. `null` → `—`.
 */
export function formatGrams(value: number | null): string {
  if (value === null) return "—";
  const rounded = Math.round(value * 10) / 10;
  return Math.abs(rounded) < 10
    ? plain(oneDecimalFormat.format(rounded))
    : plain(integerFormat.format(rounded));
}

/** Coût par couvert, deux décimales : `0,37 €`. */
export function formatCostPerCover(value: number | null): string {
  if (value === null) return "—";
  return `${plain(twoDecimalsFormat.format(value))} €`;
}

/** Coût total (ou de ligne) : deux décimales sous 10 €, à l'euro au-dessus. */
export function formatCostTotal(value: number | null): string {
  if (value === null) return "—";
  const rounded = Math.round(value * 100) / 100;
  const text =
    Math.abs(rounded) < 10
      ? twoDecimalsFormat.format(rounded)
      : integerFormat.format(rounded);
  return `${plain(text)} €`;
}

const PRICE_PER_LABEL: Record<PricePer, string> = {
  kg: "kg",
  l: "l",
  unit: "unité",
};

/** Prix unitaire médian tel que stocké : `3,49 €/kg`, `0,32 €/unité`. */
export function formatUnitPrice(
  value: number | null,
  pricePer: PricePer,
): string {
  if (value === null) return "—";
  return `${plain(twoDecimalsFormat.format(value))} €/${PRICE_PER_LABEL[pricePer]}`;
}

/** Quantité d'ingrédient dans le détail : deux décimales au plus. */
export function formatQuantity(value: number): string {
  return plain(quantityFormat.format(value));
}

/**
 * Date de snapshot PocketBase → `JJ/MM/AAAA`. `null` ou valeur illisible →
 * `null` : l'appelant omet alors la mention plutôt que d'inventer une date.
 */
export function formatSnapshotDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

const CONFIDENCE_LABEL: Record<EstimateConfidence, string> = {
  haute: "haute",
  moyenne: "moyenne",
  basse: "basse",
};

/** Niveau de confiance agrégé, jamais la lettre de grade. */
export function confidenceLabel(
  value: EstimateConfidence | null,
): string | null {
  return value === null ? null : CONFIDENCE_LABEL[value];
}

const MISSING_REASON_LABEL: Record<MissingReason, string> = {
  "no-data": "donnée absente",
  "unit-incompatible": "unité incompatible",
  "no-conversion": "conversion absente",
  "zero-quantity": "quantité nulle",
  unquantified: "non chiffré",
};

/** Motif court d'une ligne non comptée ou non valorisée. */
export function missingReasonLabel(reason: MissingReason): string {
  return MISSING_REASON_LABEL[reason];
}

const PRICE_QUALITY_LABEL: Record<PriceQuality, string> = {
  conventional: "Conventionnel",
  organic: "Bio",
};

/** Libellé de la qualité d'estimation — jamais celui de la confiance. */
export function priceQualityLabel(quality: PriceQuality): string {
  return PRICE_QUALITY_LABEL[quality];
}

/** « 1 ingrédient », « 5 ingrédients », « 0 ingrédient ». */
export function ingredientWord(count: number): string {
  return count > 1 ? "ingrédients" : "ingrédient";
}
