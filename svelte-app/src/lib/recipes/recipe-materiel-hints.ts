/**
 * Détection du matériel probablement nécessaire à une recette — module pur.
 *
 * Heuristique non bloquante : scanne `preparation` et `preparation24h` (texte
 * Markdown, foldé phrase par phrase) avec le dictionnaire
 * `materiel-text-hints.ts`, complète avec les catégories quand
 * `recipe.cuisson === true`, retire les groupes dont au moins une cible est
 * déjà couverte par `recipe.materiel`, et retourne les cibles proposables
 * (`{ ref, name }[]`, slugs de mains ou de besoins génériques).
 *
 * La couverture passe par le graphe catalogue (`recipe-materiel.ts`) : main ↔
 * variante, générique ↔ catalogue, saisie libre résolue par nom/alias exact.
 * Aucune négation n'est traitée et rien n'est mémorisé : la modale est le
 * filet humain, les cases sont décochées par défaut.
 */
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
import {
  MATERIEL_CATEGORY_HINTS,
  MATERIEL_TEXT_HINTS,
  type MaterielCategoryHint,
  type MaterielTextHint,
} from "$lib/constants/materiel-text-hints";
import { foldIngredientText } from "$lib/utils/ingredient-search";
import { recipeMaterielCoversTarget } from "$lib/utils/recipe-materiel";
import type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";

export interface MaterielHintInput {
  preparation?: string | null;
  preparation24h?: string | null;
  /** Matériel stocké brut (`recipes.materiel`). */
  materiel?: unknown;
  categories?: readonly (string | null | undefined)[] | null;
  cuisson?: boolean | "" | null;
}

interface CompiledTextHint {
  targets: string[];
  patterns: RegExp[];
  excludePatterns: RegExp[];
  coverageTargets: string[];
}

function compilePattern(source: string): RegExp {
  return new RegExp(source);
}

const TEXT_HINTS: CompiledTextHint[] = MATERIEL_TEXT_HINTS.map(
  (hint: MaterielTextHint) => ({
    targets: hint.targets,
    patterns: hint.patterns.map(compilePattern),
    excludePatterns: (hint.excludePatterns ?? []).map(compilePattern),
    coverageTargets: hint.coverageTargets ?? hint.targets,
  }),
);

const CATEGORY_HINTS: Array<{
  targets: string[];
  categories: Set<string>;
}> = MATERIEL_CATEGORY_HINTS.map((hint: MaterielCategoryHint) => ({
  targets: hint.targets,
  categories: new Set(
    hint.categories.map((label) => foldIngredientText(label)),
  ),
}));

const TARGET_NAMES = new Map<string, string>();
for (const item of MATERIEL_CATALOG) {
  if (item.slug && !TARGET_NAMES.has(item.slug)) {
    TARGET_NAMES.set(item.slug, item.name);
  }
}
for (const need of MATERIEL_GENERIC_NEEDS) {
  TARGET_NAMES.set(need.slug, need.name);
}

/** Découpe en phrases/lignes avant fold : `.{0,40}` ne traverse pas deux phrases. */
function foldedSentences(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/[.!?;]+|\r?\n+/)
    .map((part) => foldIngredientText(part))
    .filter(Boolean);
}

export function detectMissingMaterielHints(
  input: MaterielHintInput,
): RecipeMaterielRef[] {
  const sentences = [
    ...foldedSentences(input.preparation),
    ...foldedSentences(input.preparation24h),
  ];
  const categories = new Set(
    (input.categories ?? [])
      .map((category) =>
        typeof category === "string" ? foldIngredientText(category) : "",
      )
      .filter(Boolean),
  );

  const orderedTargets: string[] = [];
  const seen = new Set<string>();

  const proposeGroup = (targets: string[], coverageTargets: string[]) => {
    // Groupe d'alternatives : une cible déjà couverte satisfait le besoin
    // (ex. « mixer » avec un mixer plongeant déclaré ne repropose rien).
    if (
      coverageTargets.some((target) =>
        recipeMaterielCoversTarget(input.materiel, target),
      )
    ) {
      return;
    }
    for (const target of targets) {
      if (seen.has(target)) continue;
      seen.add(target);
      orderedTargets.push(target);
    }
  };

  for (const hint of TEXT_HINTS) {
    const matched = sentences.some(
      (sentence) =>
        hint.patterns.some((pattern) => pattern.test(sentence)) &&
        !hint.excludePatterns.some((pattern) => pattern.test(sentence)),
    );
    if (!matched) continue;
    proposeGroup(hint.targets, hint.coverageTargets);
  }

  if (input.cuisson === true) {
    for (const hint of CATEGORY_HINTS) {
      const matched = [...categories].some((category) =>
        hint.categories.has(category),
      );
      if (!matched) continue;
      proposeGroup(hint.targets, hint.targets);
    }
  }

  return orderedTargets.flatMap((slug) => {
    const name = TARGET_NAMES.get(slug);
    return name ? [{ ref: slug, name }] : [];
  });
}
