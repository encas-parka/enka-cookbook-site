/**
 * Suffixage d'unicité du `versionLabel` — source unique du mécanisme.
 *
 * Deux versions peuvent partager un titre ; en revanche un couple
 * (titre, libellé) identique est refusé par la validation du formulaire. Le
 * dériveur (`recipe-version-derive.ts`) suffixe automatiquement le libellé
 * (`-2`, `-3`…) plutôt que de laisser l'utilisateur buter sur une erreur en
 * fin de saisie.
 */

export interface DuplicateVersionCandidate {
  title: string;
  versionLabel?: string | null;
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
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
  const normalizedTitle = normalize(title);
  const taken = new Set(
    existing
      .filter((recipe) => normalize(recipe.title) === normalizedTitle)
      .map((recipe) => normalize(recipe.versionLabel)),
  );

  if (!taken.has(normalize(base))) return base;

  let suffix = 2;
  while (taken.has(normalize(`${base}-${suffix}`))) suffix++;
  return `${base}-${suffix}`;
}
