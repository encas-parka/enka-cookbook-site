/**
 * Normalisation de recherche partagée : minuscules, décomposition NFD et
 * retrait des diacritiques (`Été à Noël` → `ete a noel`).
 */
export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}
