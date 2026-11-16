/**
 * Cible de navigation runtime — séparation pathname / query.
 *
 * `navigate()` de sv-router reçoit un pathname et porte la query dans
 * `options.search`. Une chaîne `/recipe/abc?event=e1` serait matchée entière
 * et le `?event=…` atterrirait dans le paramètre de route (`params.uuid`).
 * Les liens `<a href>` échappent au problème (le routeur parse
 * `new URL(anchor.href)`), pas les redirections programmatiques.
 */

export interface RuntimeTarget {
  pathname: string;
  /** Query brute (avec `?`), absente si le chemin n'en porte pas. */
  search?: string;
}

/** Sépare une cible runtime en pathname et query brute. */
export function splitRuntimeTarget(path: string): RuntimeTarget {
  const index = path.indexOf("?");
  if (index === -1) return { pathname: path };
  return { pathname: path.slice(0, index), search: path.slice(index) };
}
