/**
 * Libellé d'une version dupliquée — convention `v{n} - {utilisateur}`,
 * unicité titre + libellé.
 *
 * Deux versions peuvent partager un titre ; en revanche un couple
 * (titre, libellé) identique est refusé par la validation du formulaire.
 * Ce helper suffixe automatiquement le libellé (`-2`, `-3`…) plutôt que de
 * laisser l'utilisateur buter sur une erreur en fin de saisie.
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

export function buildDuplicateVersionLabel(
  input: BuildDuplicateVersionLabelInput,
): string {
  const userName = input.userName.trim() || "utilisateur";
  const base = `v${input.rank} - ${userName}`;
  const title = normalize(input.title);
  const taken = new Set(
    input.existing
      .filter((recipe) => normalize(recipe.title) === title)
      .map((recipe) => normalize(recipe.versionLabel)),
  );

  if (!taken.has(normalize(base))) return base;

  let suffix = 2;
  while (taken.has(normalize(`${base}-${suffix}`))) suffix++;
  return `${base}-${suffix}`;
}
