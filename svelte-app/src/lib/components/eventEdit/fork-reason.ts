/**
 * Modale de raison de version — vocabulaire et types partagés.
 *
 * Le même formulaire sert au fork d'event et à la duplication classique : la
 * surface d'action décide quoi faire de l'intention émise, le composant ne
 * connaît ni store ni réseau.
 *
 * Deux raisons au vocabulaire unique entre la modale et l'affichage : « Créer
 * une variante » (orientations, régimes, saisons) et « Corriger une erreur »
 * (motifs). Les libellés de fragments du `versionLabel` ne vivent pas ici :
 * `recipe-version-derive.ts` en est la source unique.
 */
import type { RecipesForkSubReasonsOptions } from "$lib/types/pb";
import type { RecettesForkReason } from "$lib/types/recipes.types";

export interface ExistingForkSummary {
  id: string;
  title: string;
  versionLabel: string | null;
}

/** Autre version du groupe de la source, proposée à la réutilisation. */
export interface ExistingVariantSummary {
  id: string;
  title: string;
  versionLabel: string | null;
  /** Fiche de la variante — href calculé par la surface (contexte event inclus). */
  href: string;
}

/** Choix de raison pour une nouvelle version. */
export interface ForkReasonSelection {
  reason: RecettesForkReason;
  /**
   * Sous-raisons cochées : orientations pour `adapter`, motifs pour
   * `corriger`. Les deux familles ne coexistent jamais.
   */
  subReasons: RecipesForkSubReasonsOptions[];
  /** Pré-remplissage du fork ; `null` hors raison `adapter`. */
  regime: string[] | null;
  /** Pré-remplissage du fork ; `null` hors raison `adapter`. */
  saison: string[] | null;
}

/**
 * Intention émise par la modale :
 * - `create` : le formulaire a été rempli ;
 * - `reuse` : une version existe déjà pour cet event et doit être proposée.
 */
export type ForkReasonIntent =
  | { mode: "create"; selection: ForkReasonSelection }
  | { mode: "reuse"; forkId: string };

/** Micro-ligne des panneaux désactivés tant que leur raison n'est pas choisie. */
export const DISABLED_PANEL_HINT =
  "Choisissez cette raison pour activer ces options";

export const REASON_OPTIONS = [
  {
    value: "adapter",
    label: "Créer une variante",
    hint: "Je souhaite créer une variante pour répondre à un besoin ou une préférence spécifique (régime, goût personnel, produit de saison…)",
  },
  {
    value: "corriger",
    label: "Corriger une erreur",
    hint: "Selon moi, quelque chose ne va pas dans l'originale : quantité, temps de cuisson, étape, ingrédient…",
  },
] as const satisfies ReadonlyArray<{
  value: RecettesForkReason;
  label: string;
  hint: string;
}>;

/** Libellé court de la raison d'une version alternative (US 33). */
export const FORK_REASON_LABELS: Record<RecettesForkReason, string> = {
  corriger: "Correction",
  adapter: "Adaptation",
};

/**
 * Régimes pilotés par la modale — sous-ensemble de `DEFAULT_REGIMES`
 * (`data/recipe-reference.ts`) : les trois régimes qui changent ce que le plat
 * peut être servi à. Les autres valeurs de la source (`sans-lactose`, régimes
 * personnalisés) ne sont **pas pilotées** : la modale ne les affiche pas et ne
 * les efface pas, elles restent attachées à la version telle quelles.
 */
export const ADAPTATION_REGIME_OPTIONS = [
  { value: "vegetarien", label: "Version végétarienne" },
  { value: "vegan", label: "Version végane" },
  { value: "sans-gluten", label: "Version sans gluten" },
] as const;

export const ADAPTATION_SAISON_OPTIONS = [
  { value: "printemps", label: "Printemps" },
  { value: "ete", label: "Été" },
  { value: "automne", label: "Automne" },
  { value: "hiver", label: "Hiver" },
] as const;

/** Objectifs d'une variante — stockés dans `forkSubReasons`, raison `adapter`. */
export const ORIENTATION_OPTIONS = [
  { value: "economique", label: "+ économique" },
  { value: "simple", label: "+ simple" },
  { value: "gourmande", label: "+ gourmande" },
] as const satisfies ReadonlyArray<{
  value: RecipesForkSubReasonsOptions;
  label: string;
}>;

/** Motifs d'une correction — stockés dans `forkSubReasons`, raison `corriger`. */
export const CORRECTION_MOTIF_OPTIONS = [
  { value: "quantites", label: "Quantités ou proportions" },
  { value: "temps", label: "Temps ou température" },
  { value: "etape", label: "Étape manquante ou peu claire" },
  { value: "autre", label: "Autre" },
] as const satisfies ReadonlyArray<{
  value: RecipesForkSubReasonsOptions;
  label: string;
}>;

/**
 * Valeurs pilotées par les cases d'adaptation. Les autres valeurs présentes
 * dans la source (`sans-lactose`, régimes personnalisés) sont conservées telles
 * quelles : la modale ne les affiche pas et ne les efface pas.
 */
export const MANAGED_REGIME_VALUES: ReadonlySet<string> = new Set(
  ADAPTATION_REGIME_OPTIONS.map((option) => option.value),
);

export const MANAGED_SAISON_VALUES: ReadonlySet<string> = new Set(
  ADAPTATION_SAISON_OPTIONS.map((option) => option.value),
);

/** Égalité d'ensembles, pour l'état `dirty` de la modale. */
export function sameValueSet(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((value) => set.has(value));
}
