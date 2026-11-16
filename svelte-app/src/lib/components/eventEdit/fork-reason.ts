/**
 * Modale de raison de version — vocabulaire et types partagés.
 *
 * Le même formulaire sert au fork d'event (ticket 04) et à la duplication
 * classique (ticket 05) : la surface d'action décide quoi faire de l'intention
 * émise, le composant ne connaît ni store ni réseau.
 */
import type { RecettesForkReason } from "$lib/types/recipes.types";

export interface ExistingForkSummary {
  id: string;
  title: string;
  versionLabel: string | null;
}

/** Choix de raison pour une nouvelle version. */
export interface ForkReasonSelection {
  reason: RecettesForkReason;
  /** Description libre, trimée ; `null` si vide. */
  note: string | null;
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

export const REASON_OPTIONS = [
  {
    value: "corriger",
    label: "Corriger la recette",
    hint: "Erreur, proportion, préparation à rectifier.",
  },
  {
    value: "adapter",
    label: "L'adapter à cet événement",
    hint: "Régime, saison ou ingrédients disponibles.",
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
 * Options d'adaptation de la modale — volontairement un sous-ensemble de
 * `DEFAULT_REGIMES` (`data/recipe-reference.ts`) : la modale ne pré-remplit
 * que les deux régimes à conséquence sur le plat, les autres valeurs de la
 * source (`sans-gluten`, `sans-lactose`, régimes personnalisés) sont
 * conservées telles quelles. Réutiliser la liste complète changerait la
 * sémantique des cases (elles deviendraient des filtres exhaustifs).
 */
export const ADAPTATION_REGIME_OPTIONS = [
  { value: "vegetarien", label: "Version végétarienne" },
  { value: "vegan", label: "Version végane" },
] as const;

export const ADAPTATION_SAISON_OPTIONS = [
  { value: "printemps", label: "Printemps" },
  { value: "ete", label: "Été" },
  { value: "automne", label: "Automne" },
  { value: "hiver", label: "Hiver" },
] as const;

/**
 * Valeurs pilotées par les cases d'adaptation. Les autres valeurs présentes
 * dans la source (`sans-gluten`, `sans-lactose`, régimes personnalisés) sont
 * conservées telles quelles : la modale ne les affiche pas et ne les efface pas.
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
