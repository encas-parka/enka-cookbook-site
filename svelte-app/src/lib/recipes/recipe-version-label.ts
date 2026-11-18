/**
 * Libellé d'une version dupliquée — convention `v{n} - {utilisateur}`,
 * unicité titre + libellé.
 *
 * Deux versions peuvent partager un titre ; en revanche un couple
 * (titre, libellé) identique est refusé par la validation du formulaire.
 * Ce helper suffixe automatiquement le libellé (`-2`, `-3`…) plutôt que de
 * laisser l'utilisateur buter sur une erreur en fin de saisie.
 *
 * La convention `v{n} - {utilisateur}` est remplacée par la dérivation
 * (`recipe-version-derive.ts`) ; le suffixage de collision reste la source
 * unique de l'unicité (ADR 0017).
 */

export interface DuplicateVersionCandidate {
  title: string;
  versionLabel?: string | null;
}

export interface BuildDuplicateVersionLabelInput {
  title: string;
  /** Rang de la nouvelle version dans le groupe de la racine. */
  rank: number;
  /** Nom d'affichage de l'utilisateur qui duplique. */
  userName: string;
  /** Index courant des recettes (seuls titre + libellé sont lus). */
  existing: readonly DuplicateVersionCandidate[];
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Rend `base` unique pour ce titre : `-2`, `-3`… quand le couple
 * (titre, libellé) est déjà pris, comparaison insensible à la casse et aux
 * espaces de bord. Source unique du suffixage, partagée par la convention
 * `v{n} - {utilisateur}` et la dérivation du label.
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

export function buildDuplicateVersionLabel(
  input: BuildDuplicateVersionLabelInput,
): string {
  const userName = input.userName.trim() || "utilisateur";
  return uniquifyVersionLabel(
    `v${input.rank} - ${userName}`,
    input.title,
    input.existing,
  );
}
