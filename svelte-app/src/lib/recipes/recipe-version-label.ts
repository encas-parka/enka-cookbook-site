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
