/**
 * Limite de longueur du contenu d'un document (`teamdocs.content`).
 *
 * Source unique de la contrainte côté client : PocketBase valide ce champ en
 * points de code (runes), jamais en octets ni en unités UTF-16. La migration
 * serveur pose la même valeur ; la changer ici sans la migration (ou
 * inversement) rouvre le 400 que ce module existe pour éviter.
 */
export const TEAMDOC_CONTENT_MAX_LENGTH = 10000;

const countFormatter = new Intl.NumberFormat("fr-FR");

/**
 * Nombre de points de code d'un texte — `value.length` compte les unités
 * UTF-16 (un emoji vaut 2), ce que PocketBase ne fait pas.
 */
export function teamdocContentLength(value: string): number {
  return Array.from(value).length;
}

/** Formatage fr-FR des compteurs de caractères (`1 234`). */
export function formatTeamdocCount(n: number): string {
  return countFormatter.format(n);
}

/** `null` sous la limite, message d'erreur français au-delà. */
export function teamdocContentError(value: string): string | null {
  const length = teamdocContentLength(value);
  if (length <= TEAMDOC_CONTENT_MAX_LENGTH) return null;
  return `Le document dépasse la limite de ${formatTeamdocCount(
    TEAMDOC_CONTENT_MAX_LENGTH,
  )} caractères (${formatTeamdocCount(length)}).`;
}
