/**
 * Dérivation du `versionLabel` d'une nouvelle version de recette.
 *
 * Fonction pure : les cases cochées (delta) et l'index du groupe en entrée, un
 * label unique en sortie. Le dictionnaire valeur → fragment vit dans ce module
 * et nulle part ailleurs ; les tables d'options de la modale ne portent que
 * leur propre libellé de case.
 *
 * Règle opérante : `docs/pocketbase-flux-metier.md` § Version de recette —
 * dérivation du versionLabel. Arbitrage : ADR 0017.
 */

import type { RecipesForkSubReasonsOptions } from "$lib/types/pb";
import type { RecettesForkReason } from "$lib/types/recipes.types";
import {
  uniquifyVersionLabel,
  type DuplicateVersionCandidate,
} from "./recipe-version-label";

/**
 * Régimes pilotés → fragment de label. L'ordre fait foi en cas de plusieurs
 * cases cochées (le premier régime de cette table gagne), pour un label
 * indépendant de l'ordre des clics.
 */
export const REGIME_VERSION_LABELS: Readonly<Record<string, string>> = {
  vegetarien: "végétarienne",
  vegan: "végane",
  "sans-gluten": "sans gluten",
};

/** Orientations (`forkSubReasons`, raison `adapter`) → fragment de label. */
export const ORIENTATION_VERSION_LABELS: Readonly<Record<string, string>> = {
  economique: "économique",
  simple: "simple",
  gourmande: "gourmande",
};

/** Saisons cochées → fragment de label. */
export const SAISON_VERSION_LABELS: Readonly<Record<string, string>> = {
  printemps: "de printemps",
  ete: "d'été",
  automne: "d'automne",
  hiver: "d'hiver",
};

/** Label d'une correction : les motifs ne le composent pas. */
export const CORRECTION_VERSION_LABEL = "corrigée";

/** Label d'une variante sans adaptation cochée. */
export const FALLBACK_VERSION_LABEL = "variante";

/** Badge d'orientation d'une version — libellé issu du dictionnaire ci-dessus. */
export interface OrientationBadge {
  value: RecipesForkSubReasonsOptions;
  label: string;
}

/**
 * Badges d'orientation d'une version — source unique du rendu.
 *
 * Seules les orientations portent un badge : une correction n'a jamais de badge
 * de raison (le label « corrigée » porte l'info), et régime/saison n'en ont pas
 * (ils se lisent dans le label ou dans les badges standard de la fiche). Une
 * orientation déjà portée par le `versionLabel` n'est pas répétée.
 */
export function deriveOrientationBadges(input: {
  versionLabel?: string | null;
  forkSubReasons?: readonly RecipesForkSubReasonsOptions[] | null;
}): OrientationBadge[] {
  const present = new Set(input.forkSubReasons ?? []);
  const label = (input.versionLabel ?? "").trim().toLowerCase();

  return Object.entries(ORIENTATION_VERSION_LABELS)
    .filter(
      ([value, fragment]) =>
        present.has(value as RecipesForkSubReasonsOptions) &&
        fragment !== label,
    )
    .map(([value, fragment]) => ({
      value: value as RecipesForkSubReasonsOptions,
      label: fragment,
    }));
}

export interface DeriveVersionLabelInput {
  /** Titre de la version — clé d'unicité du couple (titre, label). */
  title: string;
  reason: RecettesForkReason;
  /**
   * Sous-raisons cochées : orientations pour `adapter`, motifs pour
   * `corriger`. Les motifs n'entrent jamais dans le label.
   */
  subReasons?: readonly RecipesForkSubReasonsOptions[] | null;
  /** Régimes pilotés **cochés** (delta), jamais le régime de la source. */
  regime?: readonly string[] | null;
  /** Saisons **cochées** (delta), jamais la saison de la source. */
  saison?: readonly string[] | null;
  /** Index du groupe (seuls titre et label sont lus) — suffixage de collision. */
  existing: readonly DuplicateVersionCandidate[];
}

/** Premier fragment connu de la table présent dans les cases cochées. */
function pickFragment(
  labels: Readonly<Record<string, string>>,
  checked: readonly string[] | null | undefined,
): string | null {
  if (!checked?.length) return null;
  const values = new Set(checked);
  for (const [value, label] of Object.entries(labels)) {
    if (values.has(value)) return label;
  }
  return null;
}

function baseVersionLabel(input: DeriveVersionLabelInput): string {
  if (input.reason === "corriger") return CORRECTION_VERSION_LABEL;
  return (
    pickFragment(REGIME_VERSION_LABELS, input.regime) ??
    pickFragment(ORIENTATION_VERSION_LABELS, input.subReasons) ??
    pickFragment(SAISON_VERSION_LABELS, input.saison) ??
    FALLBACK_VERSION_LABEL
  );
}

/**
 * Valeurs cochées qui ne viennent pas de la source : le delta que le label
 * dérive. Une case héritée (pré-cochée) n'étiquette rien.
 *
 * Source unique du calcul de delta pour les deux parcours de fork.
 */
export function deltaValues(
  checked: readonly string[] | null | undefined,
  inherited: readonly string[] | null | undefined,
): string[] {
  const inheritedSet = new Set(inherited ?? []);
  return (checked ?? []).filter((value) => !inheritedSet.has(value));
}

/**
 * Label de la nouvelle version, unique dans son groupe de titre.
 * Accents conservés : aucune URL ni slug ne dérive du label.
 */
export function deriveVersionLabel(input: DeriveVersionLabelInput): string {
  return uniquifyVersionLabel(
    baseVersionLabel(input),
    input.title,
    input.existing,
  );
}
