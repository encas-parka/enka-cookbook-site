/**
 * Diff d'ingrédients entre deux recettes d'un même groupe de variantes.
 *
 * Contrat de comparaison (diff « pour non-tech ») :
 * - Les quantités comparées sont les quantités **normalisées** (métrique) de
 *   chaque recette, ramenées à une base commune : les couverts (`plate`) de la
 *   fiche en cours. Le verdict est l'égalité des valeurs arrondies selon les
 *   règles d'affichage standard (`QuantityFormatter`) — si les deux fiches
 *   afficheraient le même chiffre, l'ingrédient est « identique ». Les
 *   verdicts sont donc indépendants du nombre de couverts affiché ailleurs.
 * - L'appariement des ingrédients se fait par `ref`, avec repli sur le nom
 *   normalisé (trim + lowercase) quand la ref est absente.
 * - Les doublons d'un même ingrédient dans une recette sont sommés par unité
 *   normalisée (la première unité rencontrée fait foi).
 * - Unités de familles différentes à même ingrédient (ex. `gr.` vs `c.à.s`) :
 *   pas d'écart soustrait, rendu en flèche `courante → variante`. Quand les
 *   familles correspondent (gr./kg, ml/l.), l'écart est exprimé dans l'unité
 *   d'affichage de la variante (ex. « 1.1 kg (+0.2 kg) »).
 * - « au goût » des deux côtés : présence seule, jamais un ajustement.
 *
 * Purement fonctionnel : aucune dépendance store, réseau ou réactivité.
 */

import {
  applyStandardRounding,
  scaleAndFormatIngredient,
} from "$lib/utils/QuantityFormatter";
import type { RecipeIngredient } from "$lib/types/recipes.types";

// =============================================================================
// TYPES
// =============================================================================

/** Un côté de la comparaison : les ingrédients d'une recette et ses couverts. */
export interface DiffSide {
  ingredients: RecipeIngredient[];
  /** Couverts de base de la recette source (Recettes.plate, ≤ 0 → 1). */
  plate: number;
}

export type IngredientDiffKind = "changed" | "added" | "removed";

/** Quantité ramenée à la base commune (espace normalisé, arrondie). */
export interface DiffQuantity {
  value: number;
  unit: string;
}

export interface IngredientDiff {
  ref: string;
  name: string;
  kind: IngredientDiffKind;
  /** Quantité côté fiche en cours (présent sur `changed` et `removed`). */
  current?: DiffQuantity;
  /** Quantité côté variante (présent sur `changed` et `added`). */
  variant?: DiffQuantity;
  /** Écart signé variante − courante, en espace normalisé arrondi. Absent si unités de nature différente. */
  delta?: number;
  /** Unités de nature différente à même ingrédient : pas de delta, rendu en flèche. */
  unitMismatch?: boolean;
}

export interface RecipeDiff {
  /** Quantités ajustées, dans l'ordre de la fiche en cours. */
  changed: IngredientDiff[];
  /** Présents dans la variante seulement, dans l'ordre de la variante. */
  added: IngredientDiff[];
  /** Absents de la variante, dans l'ordre de la fiche en cours. */
  removed: IngredientDiff[];
  /** Ingrédients présents des deux côtés à quantité égale (à l'affichage). */
  identicalCount: number;
  totalChanges: number;
}

// =============================================================================
// DIFF
// =============================================================================

const TASTE_UNIT = "au goût";

function normalizePlate(plate: number): number {
  return plate > 0 ? plate : 1;
}

/**
 * Identité d'un ingrédient pour l'appariement : `ref` canonique, repli sur le
 * nom normalisé. Partagée par le diff de variantes et la comparaison
 * d'historique — une seule définition pour les deux lecteurs.
 */
export function ingredientIdentityKey(
  ingredient: Pick<RecipeIngredient, "ref" | "name">,
): string {
  const ref = ingredient.ref?.trim();
  if (ref) return `ref:${ref}`;
  return `name:${ingredient.name.trim().toLowerCase()}`;
}

interface SideEntry {
  ref: string;
  name: string;
  unit: string;
  quantity: number;
}

/** Somme les doublons d'un même ingrédient, par unité normalisée. */
function aggregateSide(side: DiffSide): Map<string, SideEntry> {
  const entries = new Map<string, SideEntry>();
  for (const ingredient of side.ingredients) {
    const key = ingredientIdentityKey(ingredient);
    const quantity = Number.isFinite(ingredient.normalizedQuantity)
      ? ingredient.normalizedQuantity
      : 0;
    const existing = entries.get(key);
    if (!existing) {
      entries.set(key, {
        ref: ingredient.ref ?? "",
        name: ingredient.name,
        unit: ingredient.normalizedUnit,
        quantity,
      });
    } else if (existing.unit === ingredient.normalizedUnit) {
      existing.quantity += quantity;
    }
    // Unité différente pour un même ingrédient : la première unité fait foi
    // (configuration pathologique, non sommable sans conversion).
  }
  return entries;
}

function scaleToBasis(quantity: number, factor: number, unit: string): number {
  return applyStandardRounding(quantity * factor, unit);
}

/**
 * Compare une recette de référence (la fiche en cours) à une variante.
 * Les deux côtés sont ramenés aux couverts de la fiche en cours.
 */
export function diffRecipes(current: DiffSide, variant: DiffSide): RecipeDiff {
  const variantFactor =
    normalizePlate(current.plate) / normalizePlate(variant.plate);
  const currentEntries = aggregateSide(current);
  const variantEntries = aggregateSide(variant);

  const changed: IngredientDiff[] = [];
  const added: IngredientDiff[] = [];
  const removed: IngredientDiff[] = [];
  let identicalCount = 0;

  for (const [key, cur] of currentEntries) {
    const varEntry = variantEntries.get(key);

    if (!varEntry) {
      removed.push({
        ref: cur.ref,
        name: cur.name,
        kind: "removed",
        current: {
          value: scaleToBasis(cur.quantity, 1, cur.unit),
          unit: cur.unit,
        },
      });
      continue;
    }

    if (cur.unit === varEntry.unit && cur.unit === TASTE_UNIT) {
      identicalCount += 1;
      continue;
    }

    if (cur.unit !== varEntry.unit) {
      changed.push({
        ref: cur.ref,
        name: cur.name,
        kind: "changed",
        unitMismatch: true,
        current: {
          value: scaleToBasis(cur.quantity, 1, cur.unit),
          unit: cur.unit,
        },
        variant: {
          value: scaleToBasis(varEntry.quantity, variantFactor, varEntry.unit),
          unit: varEntry.unit,
        },
      });
      continue;
    }

    const currentValue = scaleToBasis(cur.quantity, 1, cur.unit);
    const variantValue = scaleToBasis(
      varEntry.quantity,
      variantFactor,
      cur.unit,
    );
    if (currentValue === variantValue) {
      identicalCount += 1;
    } else {
      changed.push({
        ref: cur.ref,
        name: cur.name,
        kind: "changed",
        current: { value: currentValue, unit: cur.unit },
        variant: { value: variantValue, unit: cur.unit },
        delta: variantValue - currentValue,
      });
    }
  }

  for (const [key, varEntry] of variantEntries) {
    if (currentEntries.has(key)) continue;
    added.push({
      ref: varEntry.ref,
      name: varEntry.name,
      kind: "added",
      variant: {
        value: scaleToBasis(varEntry.quantity, variantFactor, varEntry.unit),
        unit: varEntry.unit,
      },
    });
  }

  return {
    changed,
    added,
    removed,
    identicalCount,
    totalChanges: changed.length + added.length + removed.length,
  };
}

// =============================================================================
// FORMATAGE POUR AFFICHAGE
// =============================================================================

interface ChangedRendering {
  /** `delta` : valeur variante + écart signé ; `arrow` : courante → variante. */
  mode: "delta" | "arrow";
  variantText: string;
  currentText?: string;
  deltaText?: string;
}

function formatNumber(value: number, unit: string): string {
  if (unit === "kg" || unit === "l.") {
    return value.toFixed(2).replace(/\.?0+$/, "");
  }
  return `${value}`;
}

function displayQuantity(q: DiffQuantity): { q: number; u: string } {
  const scaled = scaleAndFormatIngredient(q.value, q.unit, 1);
  return { q: scaled.quantity, u: scaled.unit };
}

/** Facteur vers l'unité de base de la famille métrique (gr. / ml). */
function factorToBase(unit: string): number {
  return unit === "kg" || unit === "l." ? 1000 : 1;
}

function familyBase(unit: string): string {
  if (unit === "kg" || unit === "gr.") return "gr.";
  if (unit === "l." || unit === "ml") return "ml";
  return unit;
}

/**
 * Rendu d'un ingrédient ajusté : « 800 gr. (+300 gr.) » quand les deux côtés
 * relèvent d'une même famille d'unités, sinon « 50 gr. → 3 c.à.s ».
 */
export function renderChanged(item: IngredientDiff): ChangedRendering | null {
  if (item.kind !== "changed" || !item.current || !item.variant) return null;

  const current = displayQuantity(item.current);
  const variant = displayQuantity(item.variant);
  const variantText = `${formatNumber(variant.q, variant.u)} ${variant.u}`;

  if (item.unitMismatch || familyBase(current.u) !== familyBase(variant.u)) {
    return {
      mode: "arrow",
      variantText,
      currentText: `${formatNumber(current.q, current.u)} ${current.u}`,
    };
  }

  const deltaInVariantUnit =
    (variant.q * factorToBase(variant.u) -
      current.q * factorToBase(current.u)) /
    factorToBase(variant.u);
  const delta = applyStandardRounding(deltaInVariantUnit, variant.u);
  if (delta === 0) {
    return {
      mode: "arrow",
      variantText,
      currentText: `${formatNumber(current.q, current.u)} ${current.u}`,
    };
  }

  return {
    mode: "delta",
    variantText,
    deltaText: `${delta > 0 ? "+" : "-"}${formatNumber(Math.abs(delta), variant.u)} ${variant.u}`,
  };
}

/** « Tofu (200 gr.) » — ingrédient ajouté (côté variante) ou retiré (côté fiche en cours). */
export function formatPresenceItem(item: IngredientDiff): string {
  const quantity = item.kind === "added" ? item.variant : item.current;
  if (!quantity) return item.name;
  const { q, u } = displayQuantity(quantity);
  return `${item.name} (${formatNumber(q, u)} ${u})`;
}

/** « Beurre : 80 gr. (+30 gr.) » ou « Beurre : 50 gr. → 3 c.à.s ». */
export function formatChangedItem(item: IngredientDiff): string {
  const rendering = renderChanged(item);
  if (!rendering) return item.name;
  if (rendering.mode === "arrow") {
    return `${item.name} : ${rendering.currentText} → ${rendering.variantText}`;
  }
  return `${item.name} : ${rendering.variantText} (${rendering.deltaText})`;
}
