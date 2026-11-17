/**
 * Verdict d'une initialisation de périmètre événement (ADR 0009 — init d'une page event).
 *
 * - `ready` : cache affiché et réseau à jour ;
 * - `stale` : cache affiché, réseau en échec — la page reste utilisable ;
 * - `failed` : ni cache ni réseau — la page propose « Réessayer ».
 *
 * Contrat des pages : le périmètre n'est marqué initialisé que pour `ready`
 * et `stale` ; `failed` ne marque rien et laisse `retry()` relancer la passe.
 */
export type InitVerdict = "ready" | "stale" | "failed";
