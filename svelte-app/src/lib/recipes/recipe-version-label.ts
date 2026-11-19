/**
 * Label de version — identité, comparaison et unicité, sources uniques.
 *
 * Deux versions peuvent partager un titre ; en revanche un couple
 * (titre, libellé) identique est refusé par la validation du formulaire. Le
 * dériveur (`recipe-version-derive.ts`) suffixe automatiquement le libellé
 * (`-2`, `-3`…) plutôt que de laisser l'utilisateur buter sur une erreur en
 * fin de saisie.
 *
 * `isRecipeVersion` répond à « cette recette est-elle une version ? » pour
 * deux lecteurs qui doivent rester d'accord : la visibilité du champ
 * d'édition et l'obligation du libellé. `normalizeVersionKey` porte la
 * comparaison (casse et espaces de bord ignorés) partagée par le suffixage et
 * la validation d'unicité.
 *
 * `recipeDisplayName` porte la convention d'affichage de l'identité visible
 * (titre puis libellé) ; les surfaces couvertes par la convention consomment
 * la fonction et ne recomposent pas le nom elles-mêmes (seule exception
 * préexistante, hors convention : la liste des variantes de ForkReasonModal).
 */

export interface DuplicateVersionCandidate {
  title: string;
  versionLabel?: string | null;
}

/**
 * Clé de comparaison d'un titre ou d'un libellé : casse et espaces de bord
 * ignorés. Source unique du suffixage et de la validation d'unicité.
 */
export function normalizeVersionKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Champs lus par le prédicat d'identité de version. */
export interface RecipeVersionIdentity {
  id?: string | null;
  rootRecipeId?: string | null;
  versionLabel?: string | null;
}

/**
 * La recette porte-t-elle une identité de version ?
 *
 * Vrai dès qu'un libellé existe (y compris les labels historiques `v2 - …`)
 * ou que la recette est rattachée à un groupe sans en être la racine. Source
 * unique du prédicat : le champ d'édition et l'obligation du libellé doivent
 * répondre la même chose, sinon vider le libellé démonte le champ qui permet
 * de le re-saisir.
 */
export function isRecipeVersion(recipe: RecipeVersionIdentity): boolean {
  if ((recipe.versionLabel ?? "").trim() !== "") return true;
  const root = recipe.rootRecipeId ?? "";
  return root !== "" && root !== (recipe.id ?? "");
}

/**
 * Rend `base` unique pour ce titre : `-2`, `-3`… quand le couple
 * (titre, libellé) est déjà pris, comparaison insensible à la casse et aux
 * espaces de bord. Source unique du suffixage, consommée par le dériveur.
 */
export function uniquifyVersionLabel(
  base: string,
  title: string,
  existing: readonly DuplicateVersionCandidate[],
): string {
  const normalizedTitle = normalizeVersionKey(title);
  const taken = new Set(
    existing
      .filter((recipe) => normalizeVersionKey(recipe.title) === normalizedTitle)
      .map((recipe) => normalizeVersionKey(recipe.versionLabel)),
  );

  if (!taken.has(normalizeVersionKey(base))) return base;

  let suffix = 2;
  while (taken.has(normalizeVersionKey(`${base}-${suffix}`))) suffix++;
  return `${base}-${suffix}`;
}

/** Champs lus par la composition du nom d'affichage. */
export interface RecipeDisplayNameSource {
  title: string;
  versionLabel?: string | null;
}

/**
 * Séparateur canonique du nom d'affichage : tiret cadratin espacé.
 *
 * Les libellés historiques contiennent déjà ` - ` (`v2 - Camille`) : un tiret
 * simple rendrait la composition ambiguë.
 */
export const RECIPE_DISPLAY_NAME_SEPARATOR = " — ";

/**
 * Libellé de version prêt à l'affichage, ou `null` quand il n'y en a pas.
 *
 * `null`, `undefined`, la chaîne vide et les espaces seuls valent « pas de
 * libellé ». Le libellé est rendu tel quel, nettoyé de ses espaces de bord :
 * les libellés historiques (`v2 - Camille`) restent lisibles, sans
 * réinterprétation ni recomposition du rang. Seul `versionLabel` est lu —
 * `isRecipeVersion` répond à une autre question et n'est pas un prédicat
 * d'affichage.
 */
export function recipeVersionLabel(
  recipe: RecipeDisplayNameSource,
): string | null {
  const label = (recipe.versionLabel ?? "").trim();
  return label === "" ? null : label;
}

/**
 * Identité visible d'une recette : `titre — libellé`, ou le titre seul.
 *
 * Source unique de la composition : l'ordre est titre puis libellé, séparés
 * par `RECIPE_DISPLAY_NAME_SEPARATOR`, et les surfaces de la convention ne
 * recomposent jamais `titre + séparateur + libellé` (exception préexistante,
 * hors convention : la liste des variantes de ForkReasonModal). Le libellé n'est jamais déduit de
 * `rootRecipeId` ni de `forkReason` : une version sans libellé s'affiche comme
 * sa racine (titre seul).
 *
 * Le poster imprimé fait exception et reste au titre seul (surface stylisée,
 * nom éditable). Côté produits, le nom est composé à l'enrichissement
 * (`utils/productEnrichment.ts`) et persisté dans `RecipeOccurrence.r`, pas au
 * rendu.
 */
export function recipeDisplayName(recipe: RecipeDisplayNameSource): string {
  const label = recipeVersionLabel(recipe);
  return label === null
    ? recipe.title
    : `${recipe.title}${RECIPE_DISPLAY_NAME_SEPARATOR}${label}`;
}
