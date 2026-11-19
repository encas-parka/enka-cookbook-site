/**
 * Modale de raison de version — vocabulaire et types partagés.
 *
 * Le même formulaire sert au fork d'event et à la duplication classique : la
 * surface d'action décide quoi faire de l'intention émise, le composant ne
 * connaît ni store ni réseau.
 *
 * Deux raisons au vocabulaire unique entre la modale et l'affichage : « Créer
 * une variante » (orientations) et « Corriger une erreur » (motifs). Régime et
 * saison ne se saisissent pas ici : le régime est dérivé des ingrédients par la
 * validation, la saison s'édite dans la fiche (arbitrage du 18-11). Les libellés
 * de fragments du `versionLabel` ne vivent pas ici :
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

/** Orientations d'une variante — stockées dans `forkSubReasons`, raison `adapter`. */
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
