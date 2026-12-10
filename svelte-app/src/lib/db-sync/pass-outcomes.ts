/**
 * db-sync — Issue locale d'une passe.
 *
 * Une passe — lecture de sync, livraison, confirmation, purge de tombstone —
 * remonte UNE issue au câblage via l'option additive `onPassOutcome` des
 * fabriques de collection. Le vocabulaire est figé : trois issues locales
 * (`failed`, `abandoned`, `skipped`) et une issue de succès (`complete`). Un
 * abandon ou un skip n'écrivent aucun verdict réseau et n'avancent ni
 * `lastSyncAt` ni `lastSync` : la traduction se fait à la frontière de
 * l'orchestrateur, pas ici.
 *
 * Aucune dépendance : le module est extractible avec la lib.
 *
 * @module db-sync/pass-outcomes
 */

/** Vocabulaire complet et fermé des issues de passe. */
export type PassOutcome = "complete" | "failed" | "abandoned" | "skipped";

export const PASS_OUTCOMES: readonly PassOutcome[] = Object.freeze([
  "complete",
  "failed",
  "abandoned",
  "skipped",
]);

/** Verdict d'affichage issu d'une passe : succès, échec, ou aucun des deux. */
export type PassVerdict = "success" | "failure" | null;

/**
 * Unique traduction d'une issue en verdict. `abandoned`, `skipped` et l'absence
 * d'issue n'écrivent ni succès ni échec : aucun store ne recopie cette règle.
 */
export function passVerdict(outcome: PassOutcome | null): PassVerdict {
  if (outcome === "complete") return "success";
  if (outcome === "failed") return "failure";
  return null;
}

/** Une issue a-t-elle alimenté un verdict ? Un abandon ou un skip ne le fait pas. */
export function hasPassVerdict(outcome: PassOutcome | null): boolean {
  return passVerdict(outcome) !== null;
}

/** Observateur d'issue — même forme que `onSubscriptionChange`. */
export type PassOutcomeObserver = (outcome: PassOutcome) => void;
