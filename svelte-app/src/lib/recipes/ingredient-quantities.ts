/**
 * Conversions d'une quantité de recette vers une mesure exploitable —
 * socle pur du calcul « nutrition et coût » (`recipe-estimates.ts`).
 *
 * Une quantité de recette n'est jamais une mesure physique directe : elle peut
 * être exprimée en masse (`gr.`, `kg`), en volume (`ml`, `l.`), en pièces
 * (`unité`, `gousse·s`, `tête·s`), en cuillères ou en bottes. Ce module la
 * ramène à l'une des trois mesures dont le calcul a besoin :
 *
 * - `mass` (grammes) pour la nutrition et un prix au kg ;
 * - `volume` (millilitres) pour un prix au litre ;
 * - `count` (unités) pour un prix à l'unité.
 *
 * Règles, dans l'ordre d'application :
 *
 * 1. `gr.`/`g` direct, `kg` × 1000. `ml` direct, `cl` × 10, `l.` × 1000.
 * 2. `café`/`soupe`/`pincée`/`gousse·s`/`tête·s`/`unité` → `UnitConverter`,
 *    seule table de poids pièce du projet (les règles y sont testées).
 *    Une pièce inconnue reste non convertible : jamais de poids inventé.
 * 3. `ml`/`l.` → grammes via la densité du nom d'ingrédient (table
 *    `DENSITY_RULES`, défaut 1,0 pour les autres liquides).
 * 4. `bottes` → poids de botte par nom (table `BUNCH_WEIGHTS`), défaut non
 *    convertible : une botte n'a pas de poids générique.
 *
 * Symétrie masse ↔ volume pour un prix : le sens volume → masse est toujours
 * permis (un ingrédient mesuré au millilitre est un liquide, le défaut 1,0 est
 * l'hypothèse documentée). Le sens masse → volume n'est permis que si le nom
 * porte une densité connue : convertir « 200 gr. de farine » en litres au
 * titre d'un défaut 1,0 inventerait une donnée.
 *
 * Purement fonctionnel : aucune dépendance store, réseau, Svelte ou DOM.
 */

import { UnitConverter } from "$lib/utils/UnitConverter";
import type { RecipeIngredient } from "$lib/types/recipes.types";
import type { MissingReason, PricePer } from "$lib/types/ingredient-estimates";

// =============================================================================
// TYPES
// =============================================================================

/** Mesure physique d'une quantité de recette, dans son unité de base. */
export type Measure =
  | { kind: "mass"; grams: number }
  | { kind: "volume"; millilitres: number }
  | { kind: "count"; units: number };

export type MeasureOutcome =
  { ok: true; measure: Measure } | { ok: false; reason: MissingReason };

export type GramsOutcome =
  { ok: true; grams: number } | { ok: false; reason: MissingReason };

export type PriceQuantityOutcome =
  { ok: true; quantity: number } | { ok: false; reason: MissingReason };

// =============================================================================
// DENSITÉS DES LIQUIDES (g/ml)
// =============================================================================

/**
 * Ordre significatif : la première règle qui matche le nom gagne. Les noms sont
 * comparés sans accent ni casse (« Crème fraîche » → « creme fraiche »).
 */
interface DensityRule {
  matches: string;
  density: number;
}

const DENSITY_RULES: readonly DensityRule[] = [
  { matches: "huile", density: 0.92 },
  { matches: "miel", density: 1.42 },
  { matches: "sirop", density: 1.33 },
  { matches: "sauce soja", density: 1.2 },
  { matches: "tamari", density: 1.2 },
  { matches: "vinaigre", density: 1.01 },
  { matches: "jus", density: 1.04 },
  { matches: "lait", density: 1.03 },
  { matches: "creme", density: 1.0 },
];

/** Densité retenue pour un liquide sans règle explicite. */
export const DEFAULT_LIQUID_DENSITY = 1;

function normaliseText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\u00a0/g, " ")
    .trim();
}

function findDensityRule(name: string): DensityRule | null {
  const haystack = normaliseText(name);
  if (!haystack) return null;
  return DENSITY_RULES.find((rule) => haystack.includes(rule.matches)) ?? null;
}

/**
 * Densité d'un ingrédient mesuré en volume, avec le défaut liquide.
 * Utilisée pour la nutrition, où toute quantité en ml est un liquide.
 */
export function liquidDensity(name: string | null | undefined): number {
  return findDensityRule(name ?? "")?.density ?? DEFAULT_LIQUID_DENSITY;
}

/**
 * Densité connue, ou `null`. Utilisée pour le sens masse → volume d'un prix :
 * sans règle explicite, on ne suppose pas qu'un ingrédient pesé est liquide.
 */
export function knownLiquidDensity(
  name: string | null | undefined,
): number | null {
  return findDensityRule(name ?? "")?.density ?? null;
}

// =============================================================================
// POIDS DES BOTTES (g)
// =============================================================================

interface BunchRule {
  matches: string;
  grams: number;
}

const BUNCH_WEIGHTS: readonly BunchRule[] = [
  { matches: "persil", grams: 30 },
  { matches: "coriandre", grams: 30 },
  { matches: "menthe", grams: 20 },
  { matches: "basilic", grams: 20 },
  { matches: "ciboulette", grams: 20 },
  { matches: "aneth", grams: 20 },
  { matches: "thym", grams: 10 },
  { matches: "romarin", grams: 10 },
];

/**
 * Poids d'une botte pour un nom d'herbe connu, `null` sinon.
 * Aucun poids générique : une botte d'épinards n'est pas une botte de thym.
 */
export function bunchWeight(name: string | null | undefined): number | null {
  const haystack = normaliseText(name ?? "");
  if (!haystack) return null;
  return (
    BUNCH_WEIGHTS.find((rule) => haystack.includes(rule.matches))?.grams ?? null
  );
}

// =============================================================================
// UNITÉS
// =============================================================================

/** « au goût » : non chiffrable par nature, hors dénominateur de couverture. */
export function isUnquantifiedUnit(unit: string | null | undefined): boolean {
  return normaliseText(unit ?? "") === "au gout";
}

/** Unités prises en charge directement, sans passer par `UnitConverter`. */
function directMeasure(key: string, quantity: number): Measure | null {
  switch (key) {
    case "gr.":
    case "gr":
    case "g":
    case "gramme":
    case "grammes":
      return { kind: "mass", grams: quantity };
    case "kg":
    case "kilo":
    case "kilos":
    case "kilogramme":
    case "kilogrammes":
      return { kind: "mass", grams: quantity * 1000 };
    case "ml":
    case "millilitre":
    case "millilitres":
      return { kind: "volume", millilitres: quantity };
    case "cl":
    case "centilitre":
    case "centilitres":
      return { kind: "volume", millilitres: quantity * 10 };
    case "l.":
    case "l":
    case "litre":
    case "litres":
      return { kind: "volume", millilitres: quantity * 1000 };
    case "unite":
    case "unites":
    case "piece":
    case "pieces":
      return { kind: "count", units: quantity };
    default:
      return null;
  }
}

/** Familles d'unités que `UnitConverter` sait ramener en `gr.` ou `ml`. */
const DELEGATED_UNIT = /caf|soupe|pinc|gousse|tete/;

// =============================================================================
// CONVERSIONS
// =============================================================================

/**
 * Ramène la quantité normalisée d'un ingrédient à une mesure exploitable.
 *
 * `au goût` → motif `unquantified` ; quantité absente, non finie ou ≤ 0 →
 * `zero-quantity` ; unité hors table → `no-conversion`. Aucune valeur inventée.
 */
export function toMeasure(ingredient: RecipeIngredient): MeasureOutcome {
  const unit = ingredient.normalizedUnit ?? "";
  const name = ingredient.name ?? "";
  const quantity = ingredient.normalizedQuantity;

  if (isUnquantifiedUnit(unit)) return { ok: false, reason: "unquantified" };
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: "zero-quantity" };
  }

  const key = normaliseText(unit);
  const direct = directMeasure(key, quantity);
  if (direct) return { ok: true, measure: direct };

  if (key === "botte" || key === "bottes") {
    const grams = bunchWeight(name);
    if (grams === null) return { ok: false, reason: "no-conversion" };
    return { ok: true, measure: { kind: "mass", grams: quantity * grams } };
  }

  if (DELEGATED_UNIT.test(key)) {
    const converted = UnitConverter.normalize(quantity, unit, name);
    if (converted.hasConversion) {
      if (converted.unit === "gr.") {
        return {
          ok: true,
          measure: { kind: "mass", grams: converted.quantity },
        };
      }
      if (converted.unit === "ml") {
        return {
          ok: true,
          measure: { kind: "volume", millilitres: converted.quantity },
        };
      }
    }
    return { ok: false, reason: "no-conversion" };
  }

  return { ok: false, reason: "no-conversion" };
}

/**
 * Masse d'une pièce via `UnitConverter`, ou `null` si le poids pièce est
 * inconnu. Seule source de vérité pour « unité → grammes ».
 */
function pieceGrams(units: number, unit: string, name: string): number | null {
  const piece = UnitConverter.normalize(units, unit, name);
  if (!piece.hasConversion) return null;
  if (piece.unit === "gr.") return piece.quantity;
  if (piece.unit === "ml") return piece.quantity * liquidDensity(name);
  return null;
}

/**
 * Masse en grammes d'un ingrédient, seule mesure de la nutrition.
 *
 * Les volumes passent par la densité (défaut liquide 1,0). Les pièces passent
 * par `UnitConverter` : une pièce sans poids connu reste non convertible.
 */
export function toGrams(ingredient: RecipeIngredient): GramsOutcome {
  const outcome = toMeasure(ingredient);
  if (!outcome.ok) return outcome;

  const { measure } = outcome;
  const name = ingredient.name ?? "";

  if (measure.kind === "mass") return { ok: true, grams: measure.grams };
  if (measure.kind === "volume") {
    return {
      ok: true,
      grams: measure.millilitres * liquidDensity(name),
    };
  }

  const grams = pieceGrams(
    measure.units,
    ingredient.normalizedUnit ?? "",
    name,
  );
  return grams === null
    ? { ok: false, reason: "no-conversion" }
    : { ok: true, grams };
}

/**
 * Quantité à multiplier par un prix unitaire (`€/kg`, `€/l` ou `€/unité`).
 *
 * Une botte n'est jamais valorisée à l'unité : le prix `unit` désigne le
 * produit vendu à la pièce, pas la botte de la recette. Une pièce au prix au kg
 * passe par son poids pièce, comme la nutrition ; sans poids connu elle reste
 * `no-conversion`. Une incompatibilité de dimension rend `unit-incompatible` —
 * jamais un coût approximé.
 */
export function toPriceQuantity(
  ingredient: RecipeIngredient,
  pricePer: PricePer,
): PriceQuantityOutcome {
  const outcome = toMeasure(ingredient);
  if (!outcome.ok) return outcome;

  const { measure } = outcome;
  const name = ingredient.name ?? "";

  switch (pricePer) {
    case "kg": {
      if (measure.kind === "mass") {
        return { ok: true, quantity: measure.grams / 1000 };
      }
      if (measure.kind === "volume") {
        const grams = measure.millilitres * liquidDensity(name);
        return { ok: true, quantity: grams / 1000 };
      }
      const grams = pieceGrams(
        measure.units,
        ingredient.normalizedUnit ?? "",
        name,
      );
      if (grams === null) return { ok: false, reason: "no-conversion" };
      return { ok: true, quantity: grams / 1000 };
    }
    case "l": {
      if (measure.kind === "volume") {
        return { ok: true, quantity: measure.millilitres / 1000 };
      }
      if (measure.kind === "mass") {
        const density = knownLiquidDensity(name);
        if (density === null) return { ok: false, reason: "unit-incompatible" };
        return { ok: true, quantity: measure.grams / density / 1000 };
      }
      return { ok: false, reason: "unit-incompatible" };
    }
    case "unit": {
      if (measure.kind === "count") {
        return { ok: true, quantity: measure.units };
      }
      return { ok: false, reason: "unit-incompatible" };
    }
  }
}
